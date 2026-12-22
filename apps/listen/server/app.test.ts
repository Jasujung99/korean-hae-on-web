import { describe, expect, it } from "vitest";
import { countChars, SAMPLE_TEXT } from "../shared/text.ts";
import { DEFAULT_RECIPE, type Recipe } from "../shared/voices.ts";
import { createListenApp } from "./app.ts";
import { createMemoryAudioStore } from "./audio-store.ts";
import { createMemoryListenRepo } from "./repo.ts";
import { sessionCookieName, tokenHash } from "./session.ts";
import { createFakeTtsCaller, createMemorySampleStore, type TtsCaller } from "./tts.ts";
import { buildInteractionBody, voiceFor } from "./voice-style.ts";

const SESSION_COOKIE = sessionCookieName(true);
const ORIGIN = "https://listen.example.test";
const TOKEN = "A".repeat(43);

function setup(options: { monthly?: number; tts?: TtsCaller; daily?: number; total?: { dailyRequests: number; monthlyChars: number } } = {}) {
  const repo = createMemoryListenRepo(options.total);
  const invite = repo.addInvite({ label: "민지", tokenHash: tokenHash(TOKEN), monthlyChars: options.monthly ?? 12_000, dailyRequests: options.daily ?? 50 });
  const audio = createMemoryAudioStore();
  let calls = 0;
  const fake = options.tts ?? createFakeTtsCaller({ delayMs: 0 });
  const tts: TtsCaller = async (...args) => {
    calls += 1;
    return fake(...args);
  };
  const app = createListenApp({
    origins: [ORIGIN],
    repo,
    sessionSecret: "s".repeat(40),
    tts,
    samples: createMemorySampleStore(),
    audio,
    secureCookies: true,
    now: () => new Date("2026-12-17T03:00:00Z"),
  });
  let cookie = "";
  const send = async (path: string, body?: unknown, extra: Record<string, string> = {}, signal?: AbortSignal) => {
    const response = await app.request(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined ? {} : { origin: ORIGIN, "content-type": "application/json" }),
        ...(cookie ? { cookie } : {}),
        ...extra,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    const set = response.headers.get("set-cookie");
    if (set?.startsWith(`${SESSION_COOKIE}=`)) cookie = set.split(";")[0]!;
    return response;
  };
  return { app, repo, audio, invite, send, calls: () => calls, setCookie: (value: string) => (cookie = value) };
}

describe("token hash", () => {
  it("matches the value the sound app stores", () => {
    // 소리 앱 apps/learn/server/listen-invites.test.ts에도 같은 값이 있다.
    expect(tokenHash(TOKEN)).toBe("24738ab819d452df8747bebb1bb5b8461a44b879d386b9d3752686491015ab78");
  });
});

describe("claim and session", () => {
  it("connects with a valid link and keeps the device with an httpOnly cookie", async () => {
    const { send } = setup();
    const claim = await send("/api/claim", { token: TOKEN });
    expect(claim.status).toBe(200);
    expect(claim.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(claim.headers.get("set-cookie")).toMatch(/Secure/i);
    const me = (await (await send("/api/me")).json()) as { label: string; remaining: number; remainingToday: number; dailyLimit: number; paused: boolean; resetsOn: string };
    expect(me).toMatchObject({ dailyLimit: 50, remainingToday: 50, paused: false });
    expect(me.label).toBe("민지");
    expect(me.remaining).toBe(12_000);
    expect(me.resetsOn).toBe("2027-01-01");
  });

  it("refuses unknown, malformed and revoked links the same way", async () => {
    const { send, repo, invite } = setup();
    expect((await send("/api/claim", { token: "B".repeat(43) })).status).toBe(410);
    expect((await send("/api/claim", { token: "short" })).status).toBe(410);
    repo.setStatus(invite.id, "revoked");
    expect((await send("/api/claim", { token: TOKEN })).status).toBe(410);
  });

  it("drops devices of an old link after the teacher makes a new one", async () => {
    const { send, repo, invite } = setup();
    await send("/api/claim", { token: TOKEN });
    expect((await send("/api/me")).status).toBe(200);
    repo.bumpEpoch(invite.id, tokenHash("C".repeat(43)));
    expect((await send("/api/me")).status).toBe(401);
  });

  it("rejects tampered cookies", async () => {
    const { send, setCookie } = setup();
    await send("/api/claim", { token: TOKEN });
    setCookie(`${SESSION_COOKIE}=00000000-0000-4000-8000-000000000000.1.1797000000.abc`);
    expect((await send("/api/me")).status).toBe(401);
  });

  it("refuses writes from another origin or without JSON", async () => {
    const { app } = setup();
    const foreign = await app.request("/api/claim", {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: JSON.stringify({ token: TOKEN }),
    });
    expect(foreign.status).toBe(403);
    const form = await app.request("/api/claim", {
      method: "POST",
      headers: { origin: ORIGIN, "content-type": "text/plain" },
      body: JSON.stringify({ token: TOKEN }),
    });
    expect(form.status).toBe(415);
  });
});

describe("speak", () => {
  it("charges the characters, passes the audio through and reports what is left", async () => {
    const { send, calls } = setup();
    await send("/api/claim", { token: TOKEN });
    const text = "첫 문장이에요. 둘째 문장이에요.";
    const response = await send("/api/speak", { recipe: DEFAULT_RECIPE, text });
    expect(response.status).toBe(200);
    expect(response.headers.get("x-listen-remaining")).toBe(String(12_000 - countChars(text)));
    expect(response.headers.get("x-listen-remaining-today")).toBe("49");
    const body = (await response.json()) as { steps: unknown[] };
    expect(body.steps.length).toBe(1);
    expect(calls()).toBe(1);
  });

  it("stops at the monthly limit without calling TTS", async () => {
    const { send, calls } = setup({ monthly: 10 });
    await send("/api/claim", { token: TOKEN });
    const response = await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "열한 글자가 넘는 문장이에요." });
    expect(response.status).toBe(402);
    expect(((await response.json()) as { remaining: number }).remaining).toBe(10);
    expect(calls()).toBe(0);
  });

  it("gives the characters back when TTS fails", async () => {
    const failing: TtsCaller = async () => ({ ok: false, error: "busy", status: 429 });
    const { send } = setup({ tts: failing });
    await send("/api/claim", { token: TOKEN });
    const failed = await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "만들지 못하는 글." });
    expect(failed.status).toBe(429);
    // 글자는 되돌리고 횟수는 쓴 것으로 남는다. 화면이 바로 맞도록 실패 답에도 싣는다.
    expect(await failed.json()).toEqual({ error: "busy", remaining: 12_000, remainingToday: 49 });
    expect(await (await send("/api/sample", { recipe: DEFAULT_RECIPE })).json()).toEqual({ error: "busy", remaining: 12_000, remainingToday: 48 });
    const me = (await (await send("/api/me")).json()) as { used: number };
    expect(me.used).toBe(0);
  });

  it("does not give characters back when the listener cancelled", async () => {
    const controller = new AbortController();
    const cancelling: TtsCaller = async () => {
      controller.abort();
      return { ok: false, error: "failed", status: 502 };
    };
    const second = setup({ tts: cancelling });
    await second.send("/api/claim", { token: TOKEN });
    const response = await second.send("/api/speak", { recipe: DEFAULT_RECIPE, text: "듣다가 거둔 글." }, {}, controller.signal);
    expect(response.status).toBe(502);
    const me = (await (await second.send("/api/me")).json()) as { used: number };
    expect(me.used).toBe(countChars("듣다가 거둔 글."));
  });

  it("gives characters back when the reply carries no audio", async () => {
    const empty: TtsCaller = async () => ({ ok: true, response: Response.json({ status: "completed", steps: [] }) });
    const { send } = setup({ tts: empty });
    await send("/api/claim", { token: TOKEN });
    const response = await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "소리가 없는 응답." });
    expect(response.status).toBe(200);
    await response.text();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const me = (await (await send("/api/me")).json()) as { used: number };
    expect(me.used).toBe(0);
  });

  it("stops at this link's own daily share", async () => {
    const { send, calls } = setup({ daily: 2 });
    await send("/api/claim", { token: TOKEN });
    expect((await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "첫째." })).status).toBe(200);
    expect((await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "둘째." })).status).toBe(200);
    const third = await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "셋째." });
    expect(third.status).toBe(503);
    expect(await third.json()).toEqual({ error: "daily_limit", remaining: 12_000 - countChars("첫째.둘째."), remainingToday: 0 });
    expect(calls()).toBe(2);
    const me = (await (await send("/api/me")).json()) as { used: number };
    expect(me.used).toBe(countChars("첫째.둘째."));
  });

  it("pauses new audio when either share is zero", async () => {
    for (const share of [{ daily: 0 }, { monthly: 0 }]) {
      const { send, calls } = setup(share);
      expect(((await (await send("/api/claim", { token: TOKEN })).json()) as { paused: boolean }).paused).toBe(true);
      const response = await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "글." });
      expect(response.status).toBe(409);
      expect(((await response.json()) as { error: string }).error).toBe("paused");
      expect(calls()).toBe(0);
    }
  });

  it("stops at the totals shared by all links even when this link has share left", async () => {
    const day = setup({ total: { dailyRequests: 1, monthlyChars: 100 } });
    await day.send("/api/claim", { token: TOKEN });
    const other = day.repo.addInvite({ label: "보리스", tokenHash: tokenHash("B".repeat(43)) });
    expect((await day.repo.hold(other.id, 1, "2026-12", "2026-12-16", 5)).ok).toBe(true);
    const full = await day.send("/api/speak", { recipe: DEFAULT_RECIPE, text: "글." });
    expect(full.status).toBe(503);
    expect(await full.json()).toMatchObject({ error: "daily_total", remainingToday: 50 });

    const month = setup({ total: { dailyRequests: 9, monthlyChars: 5 } });
    await month.send("/api/claim", { token: TOKEN });
    const over = await month.send("/api/speak", { recipe: DEFAULT_RECIPE, text: "여섯 글자예요." });
    expect(((await over.json()) as { error: string }).error).toBe("monthly_total");
    expect(month.calls()).toBe(0);
  });

  it("counts decomposed Hangul as whole syllables", async () => {
    const { send } = setup();
    await send("/api/claim", { token: TOKEN });
    await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "한글".normalize("NFD") });
    const me = (await (await send("/api/me")).json()) as { used: number };
    expect(me.used).toBe(2);
  });

  it("refuses broken recipes and overlong parts", async () => {
    const { send } = setup();
    await send("/api/claim", { token: TOKEN });
    expect((await send("/api/speak", { recipe: { ...DEFAULT_RECIPE, adj: [3, 0, 0, 0] }, text: "글" })).status).toBe(400);
    expect((await send("/api/speak", { recipe: { g: 0, a: 1, s: 9, adj: [0, 0, 0, 0] }, text: "글" })).status).toBe(400);
    expect((await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "가".repeat(1700) })).status).toBe(413);
    expect((await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "   " })).status).toBe(400);
  });

  it("needs a connected device", async () => {
    const { send } = setup();
    expect((await send("/api/speak", { recipe: DEFAULT_RECIPE, text: "글" })).status).toBe(401);
  });
});

describe("sample", () => {
  it("makes a sample once, then serves it from the cache without charging", async () => {
    const { send, calls } = setup();
    await send("/api/claim", { token: TOKEN });
    const recipe: Recipe = { g: 1, a: 2, s: 0, adj: [-1, 0, 1, 0] };
    const first = await send("/api/sample", { recipe });
    expect(first.status).toBe(200);
    expect(first.headers.get("content-type")).toBe("audio/wav");
    const second = await send("/api/sample", { recipe });
    expect(second.headers.get("x-listen-cached")).toBe("1");
    expect(calls()).toBe(1);
    const me = (await (await send("/api/me")).json()) as { used: number };
    expect(me.used).toBe(countChars(SAMPLE_TEXT));
  });

  it("only looks for a stored sample when asked to, without making or charging", async () => {
    const { send, calls } = setup();
    await send("/api/claim", { token: TOKEN });
    const ask = () => send("/api/sample", { recipe: DEFAULT_RECIPE, stored: true });
    expect((await ask()).status).toBe(204);
    expect((await send("/api/sample", { recipe: DEFAULT_RECIPE, text: "내 글.", stored: true })).status).toBe(204);
    expect(calls()).toBe(0);
    expect(((await (await send("/api/me")).json()) as { used: number }).used).toBe(0);
    await send("/api/sample", { recipe: DEFAULT_RECIPE });
    expect((await ask()).headers.get("x-listen-cached")).toBe("1");
    expect(calls()).toBe(1);
  });

  it("never caches samples made from the listener's own text", async () => {
    const { send, calls } = setup();
    await send("/api/claim", { token: TOKEN });
    await send("/api/sample", { recipe: DEFAULT_RECIPE, text: "내가 넣은 첫 문장." });
    await send("/api/sample", { recipe: DEFAULT_RECIPE, text: "내가 넣은 첫 문장." });
    expect(calls()).toBe(2);
    expect((await send("/api/sample", { recipe: DEFAULT_RECIPE, text: "가".repeat(400) })).status).toBe(413);
  });
});

describe("saved voices", () => {
  it("saves, lists and deletes recipes for this link only", async () => {
    const { send } = setup();
    await send("/api/claim", { token: TOKEN });
    const saved = await send("/api/voices", { name: "  저녁   낭독 ", recipe: { g: 0, a: 1, s: 1, adj: [-1, 1, 0, 0] } });
    expect(saved.status).toBe(201);
    const { voice } = (await saved.json()) as { voice: { id: string; name: string } };
    expect(voice.name).toBe("저녁 낭독");
    const me = (await (await send("/api/me")).json()) as { voices: Array<{ id: string }> };
    expect(me.voices.map((row) => row.id)).toEqual([voice.id]);
    expect((await send(`/api/voices/${voice.id}/delete`, {})).status).toBe(200);
    expect((await send(`/api/voices/${voice.id}/delete`, {})).status).toBe(404);
  });

  it("refuses empty names, long names and the 21st voice", async () => {
    const { send } = setup();
    await send("/api/claim", { token: TOKEN });
    expect((await send("/api/voices", { name: " ", recipe: DEFAULT_RECIPE })).status).toBe(400);
    expect((await send("/api/voices", { name: "가".repeat(31), recipe: DEFAULT_RECIPE })).status).toBe(400);
    for (let index = 0; index < 20; index += 1) {
      expect((await send("/api/voices", { name: `목소리 ${index}`, recipe: DEFAULT_RECIPE })).status).toBe(201);
    }
    expect((await send("/api/voices", { name: "하나 더", recipe: DEFAULT_RECIPE })).status).toBe(409);
  });
});

describe("voice style", () => {
  it("builds the instruction only from fixed text, never from the client", () => {
    const body = buildInteractionBody("글", { g: 1, a: 3, s: 3, adj: [-2, 2, 0, 1] });
    const style = body.input[0]!.content[0]!.annotations[0]!.style;
    expect(style).toContain("seventies");
    expect(style).toContain("noticeably lower pitch");
    expect(style).toContain("much warmer");
    expect(style).toContain("slightly longer pauses");
    expect(body.generation_config.speech_config[0]!.voice).toBe(voiceFor({ g: 1, a: 3, s: 0, adj: [0, 0, 0, 0] }).voice);
  });
});
