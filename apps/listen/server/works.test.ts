import { describe, expect, it } from "vitest";
import { wavToMp3 } from "../src/player/mp3.ts";
import { pcmToWav } from "../shared/audio.ts";
import { isPartMp3, mp3Seconds, readFrame } from "../shared/mp3.ts";
import { countChars } from "../shared/text.ts";
import { DEFAULT_RECIPE } from "../shared/voices.ts";
import { fileName, workTitle, type WorkDetail, type WorkSummary } from "../shared/works.ts";
import { createListenApp } from "./app.ts";
import { createMemoryAudioStore, partKey } from "./audio-store.ts";
import { createR2AudioStore, type SampleBucket } from "./cloud/worker.ts";
import { createMemoryListenRepo } from "./repo.ts";
import { tokenHash } from "./session.ts";
import { createFakeTtsCaller, createMemorySampleStore } from "./tts.ts";

const ORIGIN = "https://listen.example.test";
const TOKENS = ["A".repeat(43), "B".repeat(43)];
const TEXT = `첫 장면이에요.\n\n⁂\n\n둘째 장면이에요. "따옴표"도 있어요.`;
const DAY = 24 * 60 * 60_000;

function tone(seconds: number): Uint8Array {
  const pcm = new Int16Array(Math.floor(24000 * seconds)).map((_, index) => Math.round(Math.sin(index / 20) * 8000));
  return pcmToWav(new Uint8Array(pcm.buffer), 24000);
}
const mp3Of = (seconds: number) => wavToMp3(tone(seconds), async () => {});

async function setup() {
  const repo = createMemoryListenRepo();
  const audio = createMemoryAudioStore();
  const invites = TOKENS.map((token, index) => repo.addInvite({ label: `사람 ${index}`, tokenHash: tokenHash(token) }));
  let time = new Date("2026-12-21T03:00:00Z").getTime();
  const app = createListenApp({
    origins: [ORIGIN],
    repo,
    audio,
    sessionSecret: "s".repeat(40),
    tts: createFakeTtsCaller({ delayMs: 0 }),
    samples: createMemorySampleStore(),
    secureCookies: true,
    now: () => new Date(time),
  });
  const connect = async (token: string) => {
    let cookie = "";
    const send = (path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const raw = body instanceof Uint8Array;
      return app.request(path, {
        method: body === undefined ? "GET" : "POST",
        headers: { cookie, ...(body === undefined ? {} : { origin: ORIGIN, "content-type": raw ? "audio/mpeg" : "application/json" }), ...headers },
        body: body === undefined ? undefined : raw ? (body as Uint8Array<ArrayBuffer>) : JSON.stringify(body),
      });
    };
    cookie = (await send("/api/claim", { token })).headers.get("set-cookie")!.split(";")[0]!;
    return send;
  };
  const [mine, other] = [await connect(TOKENS[0]!), await connect(TOKENS[1]!)];
  const { work } = (await (await mine("/api/works", { text: TEXT, recipe: DEFAULT_RECIPE })).json()) as { work: { id: string } };
  const at = `/api/works/${work.id}`;
  const speak = async (index: number) => {
    const response = await mine("/api/speak", { work: work.id, index, recipe: DEFAULT_RECIPE });
    await response.arrayBuffer();
    return response;
  };
  const keep = async (index: number, seconds = 1) => {
    const ticket = (await speak(index)).headers.get("x-listen-ticket")!;
    const mp3 = await mp3Of(seconds);
    expect((await mine(`${at}/parts/${index}`, mp3, { "x-listen-ticket": ticket })).status).toBe(201);
    return mp3;
  };
  return { repo, audio, invites, mine, other, work, at, speak, keep, connect, later: (ms: number) => (time += ms) };
}

describe("mp3 parts", () => {
  it("makes constant bitrate mono frames that can simply be joined", async () => {
    const [one, two] = [await mp3Of(1.3), await mp3Of(0.7)];
    const joined = new Uint8Array([...one, ...two]);
    let offset = 0;
    while (offset < joined.length) {
      const frame = readFrame(joined, offset);
      expect(frame).toMatchObject({ kbps: 64, mono: true, sampleRate: 24000, info: false });
      offset += frame!.length;
    }
    expect(offset).toBe(joined.length);
    expect(Math.abs(mp3Seconds(one.length) - 1.3)).toBeLessThan(0.1);
    expect(isPartMp3(tone(1))).toBe(false);
  });
});

describe("work history", () => {
  it("keeps the text and sound, and gives them back as one file", async () => {
    const { mine, at, keep, work } = await setup();
    const first = await keep(0, 1);
    let list = ((await (await mine("/api/works")).json()) as { works: WorkSummary[] }).works;
    expect(list).toMatchObject([{ id: work.id, title: "첫 장면이에요.", partCount: 2, madeCount: 1, madeChars: 7, bytes: first.length }]);
    const second = await keep(1, 2);
    list = ((await (await mine("/api/works")).json()) as { works: WorkSummary[] }).works;
    expect(list[0]).toMatchObject({ madeCount: 2, madeChars: list[0]!.chars });

    const detail = ((await (await mine(at)).json()) as { work: WorkDetail }).work;
    expect(detail.made.map((part) => part.index)).toEqual([0, 1]);
    expect(detail.parts[1]).toMatchObject({ sceneStart: true });
    expect(new Uint8Array(await (await mine(`${at}/parts/1`)).arrayBuffer())).toEqual(second);

    const sound = await mine(`${at}/sound`);
    expect(sound.headers.get("content-length")).toBe(String(first.length + second.length));
    expect(sound.headers.get("content-disposition")).toContain(encodeURIComponent("첫 장면이에요.mp3"));
    expect(new Uint8Array(await sound.arrayBuffer())).toEqual(new Uint8Array([...first, ...second]));
    const bytes = new Uint8Array(await (await mine(`${at}/text`)).arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toBe(`${TEXT.replace(/\n/g, "\r\n")}\r\n`);
  });

  it("counts making a sound once and nothing for listening or downloading again", async () => {
    const { mine, at, keep } = await setup();
    await keep(0);
    const used = async () => ((await (await mine("/api/me")).json()) as { used: number }).used;
    expect(await used()).toBe(countChars("첫 장면이에요."));
    for (const path of ["/parts/0", "/sound", "/text"]) await (await mine(at + path)).arrayBuffer();
    expect(await used()).toBe(countChars("첫 장면이에요."));
  });

  it("never shows one link's history to another link", async () => {
    const { mine, other, at, work, keep, speak } = await setup();
    await keep(0);
    expect(((await (await other("/api/works")).json()) as { works: unknown[] }).works).toEqual([]);
    for (const path of ["", "/parts/0", "/sound", "/text"]) expect((await other(at + path)).status).toBe(404);
    expect((await other(`${at}/delete`, {})).status).toBe(404);
    expect((await other("/api/speak", { work: work.id, index: 0, recipe: DEFAULT_RECIPE })).status).toBe(404);
    const ticket = (await speak(1)).headers.get("x-listen-ticket")!;
    expect((await other(`${at}/parts/1`, await mp3Of(0.5), { "x-listen-ticket": ticket })).status).toBe(403);
    expect((await mine(at)).status).toBe(200);
  });

  it("only takes sound for a part it has just let the page make", async () => {
    const { mine, at, speak, later, audio } = await setup();
    const mp3 = await mp3Of(0.5);
    expect((await mine(`${at}/parts/0`, mp3)).status).toBe(403);
    const ticket = (await speak(0)).headers.get("x-listen-ticket")!;
    expect((await mine(`${at}/parts/1`, mp3, { "x-listen-ticket": ticket })).status).toBe(403);
    expect((await mine(`${at}/parts/0`, mp3, { "x-listen-ticket": `${ticket}x` })).status).toBe(403);
    expect((await mine(`${at}/parts/0`, tone(1), { "x-listen-ticket": ticket })).status).toBe(400);
    expect((await mine(`${at}/parts/0`, new Uint8Array(4 * 1024 * 1024 + 1), { "x-listen-ticket": ticket })).status).toBe(413);
    expect((await mine(`${at}/parts/0`, { a: 1 }, { "x-listen-ticket": ticket })).status).toBe(415);
    expect((await mine("/api/works", mp3)).status).toBe(415);
    expect((await mine(`${at}/parts/0`, mp3, { "x-listen-ticket": ticket, origin: "https://evil.example" })).status).toBe(403);
    later(DAY + 1);
    expect((await mine(`${at}/parts/0`, mp3, { "x-listen-ticket": ticket })).status).toBe(403);
    expect(audio.keys()).toEqual([]);
  });

  it("removes the sound with the work, even when it is uploaded late", async () => {
    const { mine, at, keep, speak, audio, repo } = await setup();
    await keep(0);
    const ticket = (await speak(1)).headers.get("x-listen-ticket")!;
    expect((await mine(`${at}/delete`, {})).status).toBe(200);
    await expect.poll(() => audio.keys()).toEqual([]);
    expect(await repo.trash(10)).toEqual([]);
    expect((await mine(`${at}/parts/1`, await mp3Of(0.5), { "x-listen-ticket": ticket })).status).toBe(404);
    expect(audio.keys()).toEqual([]);
    expect((await mine(`${at}/sound`)).status).toBe(404);
    expect((await mine(`${at}/delete`, {})).status).toBe(404);
  });

  it("deletes the sound it put when the work disappears during the upload", async () => {
    const { mine, at, speak, audio, repo } = await setup();
    const ticket = (await speak(0)).headers.get("x-listen-ticket")!;
    repo.savePart = async () => false;
    expect((await mine(`${at}/parts/0`, await mp3Of(0.5), { "x-listen-ticket": ticket })).status).toBe(404);
    expect(audio.keys()).toEqual([]);
  });

  it("clears links that were cut more than 30 days ago, and retries sound it could not remove", async () => {
    const { invites, repo, audio, work, keep, other, later } = await setup();
    await keep(0);
    const key = partKey(invites[0]!.id, work.id, 0);
    repo.setStatus(invites[0]!.id, "revoked", new Date(Date.now() - 29 * DAY));
    later(2 * 60 * 60_000);
    await other("/api/me");
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(audio.keys()).toEqual([key]);

    repo.setStatus(invites[0]!.id, "revoked", new Date(Date.now() - 31 * DAY));
    const remove = audio.deletePrefix;
    audio.deletePrefix = async () => Promise.reject(new Error("r2 down"));
    later(2 * 60 * 60_000);
    await other("/api/me");
    await expect.poll(() => repo.trash(10)).toHaveLength(1);
    expect(await repo.works(invites[0]!.id)).toEqual([]);
    audio.deletePrefix = remove;
    later(2 * 60 * 60_000);
    await other("/api/me");
    await expect.poll(() => audio.keys()).toEqual([]);
    expect(await repo.trash(10)).toEqual([]);
  });

  it("refuses empty and overlong texts, and stops at 500 works", async () => {
    const { mine, repo, invites } = await setup();
    const add = async (text: string) => (await mine("/api/works", { text, recipe: DEFAULT_RECIPE })).status;
    expect(await add("  \n ")).toBe(400);
    expect(await add("가".repeat(10_001))).toBe(413);
    expect(await add("가".repeat(100_001))).toBe(413);
    // 반쪽 이모지와 널 문자는 DB가 받지 않으므로 뺀다.
    expect(await add("가\ud83d나\u0000다")).toBe(201);
    expect((await repo.work(invites[0]!.id, (await repo.works(invites[0]!.id))[0]!.id))!.text).toBe("가나다");
    repo.addWork = async () => null;
    expect(await add("하나 더")).toBe(409);
  });
});

describe("names", () => {
  it("uses the first sentence as the title and drops characters files cannot have", () => {
    expect(workTitle("⁂\n\n비가 왔다. 그쳤다.")).toBe("비가 왔다.");
    expect(fileName('a/b: "c"?.', "mp3")).toBe("a b c.mp3");
    expect(fileName("...", "txt")).toBe("해온 듣기.txt");
  });
});

describe("r2 store", () => {
  it("removes every page of a prefix and nothing else", async () => {
    const rows = new Set(["samples/a", ...Array.from({ length: 25 }, (_, index) => `works/x/y/${index}.mp3`)]);
    const bucket = {
      async delete(keys: string | string[]) {
        for (const key of [keys].flat()) rows.delete(key);
      },
      async list({ prefix }: { prefix: string }) {
        const found = [...rows].filter((key) => key.startsWith(prefix));
        return { objects: found.slice(0, 10).map((key) => ({ key })), truncated: found.length > 10 };
      },
    } as unknown as SampleBucket;
    await createR2AudioStore(bucket).deletePrefix("works/x/y/");
    expect([...rows]).toEqual(["samples/a"]);
  });
});
