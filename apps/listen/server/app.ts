// 듣기 API(Hono). Node 개발 서버(dev-plugin.ts)와 Cloudflare 워커(cloud/worker.ts)가 같은 앱을 쓴다.
//
// 흐름
// 1. 교사가 소리 앱 콘텐츠 화면에서 링크(https://listen…/#k=토큰)를 만든다. 토큰은 # 뒤라 서버 기록에 남지 않는다.
// 2. 화면이 토큰을 POST /api/claim으로 보내면, 이 기기에 서명한 쿠키를 준다. 같은 링크는 여러 기기에서 열 수 있다.
// 3. 소리를 만들 때마다 먼저 DB에서 그 링크의 몫(하루 횟수·한 달 글자)과 전체 한도를 한 번에 확인하고 센다(listen_hold).
//    모자라면 만들지 않는다. 상류가 확실히 실패했을 때만 글자 수를 되돌린다.
//    화면이 요청을 거둔 경우(연결 끊김)는 상류가 이미 소리를 만들고 있을 수 있어 되돌리지 않는다.
//
// 작업 내역
// - 화면이 글을 POST /api/works로 먼저 저장하고, 부분 번호로 /api/speak를 부른다. 답에 보관 표(x-listen-ticket)가 함께 간다.
// - 화면이 소리를 MP3로 바꿔 그 표와 함께 올린다(워커에서 바꾸면 CPU 한도에 걸린다). 받기는 부분들을 이어 파일 하나로 준다.
// - 지우면 DB에서 바로 없어지고, 소리는 trash를 거쳐 보관소에서 지운다(sweep).
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { countChars, LONE_SURROGATE, monthKey, nextMonthStart, OWN_SAMPLE_MAX, pacificDay, PART_MAX, REQUEST_MAX_CHARS, SAMPLE_TEXT } from "../shared/text.ts";
import { parseRecipe, VOICE_NAME_MAX, type SavedVoice } from "../shared/voices.ts";
import { isPartMp3, MP3_PART_MAX_BYTES } from "../shared/mp3.ts";
import { draftWork, fileName } from "../shared/works.ts";
import { isWorkPrefix, joinParts, partKey, type AudioStore } from "./audio-store.ts";
import { createWindowLimiter } from "./limiter.ts";
import type { HoldRefusal, InviteRow, ListenRepo, Usage } from "./repo.ts";
import { makeSessionValue, makeTicket, readSessionValue, readTicket, sessionCookieName, SESSION_TTL_MS, TOKEN_PATTERN, tokenHash } from "./session.ts";
import { sampleKey, wavFromResponse, type SampleStore, type TtsCaller } from "./tts.ts";

export type ListenDeps = {
  /** 쓰기 요청을 받을 Origin들 */
  origins: string[];
  repo: ListenRepo | null;
  sessionSecret: string | null;
  tts: TtsCaller;
  samples: SampleStore;
  /** 작업 내역의 소리 */
  audio: AudioStore;
  secureCookies: boolean;
  now?: () => Date;
  /** 링크 하나가 10분에 만들 수 있는 소리 수(부분·맛보기 합). */
  generationLimit?: number;
};

/** 오디오가 없는 응답(거절·오류 JSON)으로 보는 본문 크기 */
const MIN_AUDIO_BODY = 2048;

export type MeView = {
  label: string;
  limit: number;
  used: number;
  remaining: number;
  /** 하루 몫(만들 수 있는 횟수)과 오늘 남은 횟수 */
  dailyLimit: number;
  remainingToday: number;
  /** 몫이 0이라 새로 만들 수 없다 */
  paused: boolean;
  resetsOn: string;
  voices: SavedVoice[];
};

/** 몫이 모자랄 때의 HTTP 상태. gone은 기기 연결이 끊긴 것과 같다. */
const REFUSAL_STATUS = { paused: 409, monthly_limit: 402, daily_limit: 503, monthly_total: 503, daily_total: 503 } as const satisfies Record<
  Exclude<HoldRefusal, "gone">,
  number
>;

type Left = { remaining: number; remainingToday: number };

const leftOf = (invite: InviteRow, usage: Usage): Left => ({
  remaining: Math.max(0, invite.monthlyChars - usage.chars),
  remainingToday: Math.max(0, invite.dailyRequests - usage.today),
});

const leftHeaders = (left: Left) => ({
  "x-listen-remaining": String(left.remaining),
  "x-listen-remaining-today": String(left.remainingToday),
});

/** 소리를 올리는 주소. 이 주소만 JSON이 아닌 본문을 받는다. */
const PART_PATH = /^\/api\/works\/[^/]+\/parts\/\d+$/;

/** 오래 끊긴 링크의 내역과 남은 소리를 치우는 간격(isolate마다) */
const SWEEP_EVERY_MS = 60 * 60_000;

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function securityHeaders(c: { header: (name: string, value: string) => void }) {
  c.header("X-Robots-Tag", "noindex, nofollow");
  c.header("X-Frame-Options", "DENY");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "no-referrer");
}

function clientAddress(c: Context): string {
  return c.req.header("cf-connecting-ip") ?? c.req.header("x-real-ip") ?? "local";
}

async function readJson(c: Context): Promise<Record<string, unknown> | null> {
  try {
    const body = (await c.req.json()) as unknown;
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function cleanName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFC").replace(LONE_SURROGATE, "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!name || [...name].length > VOICE_NAME_MAX) return null;
  return name;
}

/** 한글 파일 이름을 싣는 Content-Disposition(RFC 6266). 모르는 브라우저에는 영어 이름을 준다. */
function attachment(name: string): string {
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="haeon-listen.${name.split(".").pop()}"; filename*=UTF-8''${encoded}`;
}

/** 응답을 보낸 뒤에도(연결이 끊겨도) 끝까지 돌게 한다. Node 개발 서버에는 실행 문맥이 없어 그냥 둔다. */
function background(c: Context, task: Promise<unknown>) {
  try {
    c.executionCtx.waitUntil(task);
  } catch {
    // 실행 문맥 없음
  }
}

/**
 * 상류 본문을 그대로 넘기되 끝나는 모양을 본다.
 * - 상류가 도중에 끊기면, 또는 다 받았는데 오디오라 하기엔 너무 작으면 settle(true)(되돌리기)
 * - 화면이 끊으면 settle(false): 상류는 이미 소리를 만들었을 수 있다.
 */
function relayBody(body: ReadableStream<Uint8Array>, settle: (refund: boolean) => void): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let bytes = 0;
  let settled = false;
  const finish = (refund: boolean) => {
    if (settled) return;
    settled = true;
    settle(refund);
  };
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let chunk: ReadableStreamReadResult<Uint8Array>;
      try {
        chunk = await reader.read();
      } catch {
        finish(true);
        controller.error(new Error("upstream ended early"));
        return;
      }
      if (chunk.done) {
        finish(bytes < MIN_AUDIO_BODY);
        controller.close();
        return;
      }
      bytes += chunk.value.byteLength;
      controller.enqueue(chunk.value);
    },
    cancel(reason) {
      finish(false);
      return reader.cancel(reason).catch(() => {});
    },
  });
}

export function createListenApp(deps: ListenDeps) {
  const now = deps.now ?? (() => new Date());
  const app = new Hono();
  const limitClaim = createWindowLimiter(30, 10 * 60_000);
  const limitGenerate = createWindowLimiter(deps.generationLimit ?? 40, 10 * 60_000);
  const limitWorks = createWindowLimiter(60, 10 * 60_000);
  const cookieName = sessionCookieName(deps.secureCookies);

  app.use("*", async (c, next) => {
    await next();
    securityHeaders(c);
  });

  app.use("/api/*", async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method)) {
      const origin = c.req.header("origin");
      if (!origin || !deps.origins.includes(origin)) return c.json({ error: "forbidden" }, 403);
      const type = c.req.header("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (type !== (PART_PATH.test(c.req.path) ? "audio/mpeg" : "application/json")) return c.json({ error: "unsupported_media_type" }, 415);
    }
    await next();
    if (!c.res.headers.has("cache-control")) c.header("Cache-Control", "no-store");
  });

  app.get("/robots.txt", (c) => c.text("User-agent: *\nDisallow: /\n"));
  app.get("/api/health", (c) => c.json({ ok: true, service: "listen", ready: Boolean(deps.repo && deps.sessionSecret) }));

  const repo = deps.repo;
  const secret = deps.sessionSecret;
  if (!repo || !secret) {
    app.all("/api/*", (c) => c.json({ error: "not_configured" }, 503));
    return app;
  }

  const cookieOptions = {
    httpOnly: true,
    secure: deps.secureCookies,
    sameSite: "Lax" as const,
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };

  async function currentInvite(c: Context): Promise<InviteRow | null> {
    const claim = readSessionValue(secret!, getCookie(c, cookieName), now());
    if (!claim) return null;
    const invite = await repo!.invite(claim.inviteId);
    if (!invite || invite.status !== "active" || invite.epoch !== claim.epoch) {
      deleteCookie(c, cookieName, { path: "/", secure: deps.secureCookies });
      return null;
    }
    return invite;
  }

  async function meView(invite: InviteRow): Promise<MeView> {
    const date = now();
    const [usage, voices] = await Promise.all([repo!.usage(invite.id, monthKey(date), pacificDay(date)), repo!.voices(invite.id)]);
    return {
      label: invite.label,
      limit: invite.monthlyChars,
      used: usage.chars,
      ...leftOf(invite, usage),
      dailyLimit: invite.dailyRequests,
      paused: invite.dailyRequests === 0 || invite.monthlyChars === 0,
      resetsOn: nextMonthStart(date),
      voices,
    };
  }

  /** trash에 적힌 소리를 보관소에서 지운다. 실패한 것은 남아 다음에 다시 지운다. */
  async function emptyTrash() {
    for (const prefix of await repo!.trash(50)) {
      if (!isWorkPrefix(prefix)) continue;
      await deps.audio.deletePrefix(prefix);
      await repo!.clearTrash(prefix);
    }
  }
  let sweptAt = 0;
  /** 예약 작업이 없는 Pages라서, 누군가 앱을 열 때 응답 뒤에 치운다. */
  function sweep(c: Context) {
    const at = now().getTime();
    if (at - sweptAt < SWEEP_EVERY_MS) return;
    sweptAt = at;
    background(c, repo!.purgeRevoked().then(emptyTrash).catch(() => console.error("listen sweep failed")));
  }

  app.post("/api/claim", async (c) => {
    if (!limitClaim(clientAddress(c))) return c.json({ error: "too_many_attempts" }, 429);
    const body = await readJson(c);
    const token = typeof body?.token === "string" ? body.token : "";
    if (!TOKEN_PATTERN.test(token)) return c.json({ error: "invite_unavailable" }, 410);
    const invite = await repo.inviteByTokenHash(tokenHash(token));
    if (!invite || invite.status !== "active") return c.json({ error: "invite_unavailable" }, 410);
    setCookie(c, cookieName, makeSessionValue(secret, invite.id, invite.epoch, now()), cookieOptions);
    sweep(c);
    return c.json(await meView(invite));
  });

  app.get("/api/me", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    sweep(c);
    return c.json(await meView(invite));
  });

  app.post("/api/voices", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const body = await readJson(c);
    const name = cleanName(body?.name);
    const recipe = parseRecipe(body?.recipe);
    if (!name || !recipe) return c.json({ error: "invalid_voice" }, 400);
    const voice = await repo.addVoice(invite.id, invite.epoch, name, recipe);
    if (!voice) return c.json({ error: "too_many_voices" }, 409);
    return c.json({ voice }, 201);
  });

  app.post("/api/voices/:id/delete", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const removed = await repo.deleteVoice(invite.id, c.req.param("id"));
    return removed ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  type Held = { month: string; chars: number; left: Left };

  /**
   * 글자 수와 요청 하나를 함께 잡는다. 모자라면 까닭(paused·monthly_limit·daily_limit·monthly_total·daily_total)과
   * 남은 양을 돌려준다.
   */
  async function hold(c: Context, invite: InviteRow, chars: number) {
    const date = now();
    const month = monthKey(date);
    const result = await repo!.hold(invite.id, invite.epoch, month, pacificDay(date), chars);
    const left = leftOf(invite, result.usage);
    if (!result.ok) {
      const response =
        result.reason === "gone"
          ? c.json({ error: "not_connected" }, 401)
          : c.json({ error: result.reason, ...left }, REFUSAL_STATUS[result.reason]);
      return { ok: false as const, response };
    }
    return { ok: true as const, held: { month, chars, left } satisfies Held };
  }

  /** 상류가 확실히 실패했을 때만 되돌린다. 연결이 끊겨도 끝까지 반영되게 한다. */
  async function giveBack(c: Context, invite: InviteRow, held: Held) {
    const task = repo!.refund(invite.id, held.month, held.chars).catch(() => {
      console.error("listen refund failed");
    });
    background(c, task);
    await task;
  }

  /** 만들기에 실패했을 때 화면에 알려 줄 남은 양: 글자는 되돌렸고, 횟수는 쓴 것으로 남는다. */
  const leftAfterFailure = (held: Held): Left => ({ ...held.left, remaining: held.left.remaining + held.chars });

  app.post("/api/sample", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const body = await readJson(c);
    const recipe = parseRecipe(body?.recipe);
    if (!recipe) return c.json({ error: "invalid_voice" }, 400);
    const own = typeof body?.text === "string" ? body.text.normalize("NFC").replace(/\s+/g, " ").trim() : "";
    if (own && (own.length > OWN_SAMPLE_MAX + 20 || countChars(own) < 1)) return c.json({ error: "too_long" }, 413);
    const text = own || SAMPLE_TEXT;

    // 맛보기 문장은 같은 조합이면 같은 소리다. 누가 한 번 만들면 그다음부터는 한도에서 빼지 않고 바로 준다.
    const key = own ? null : await sampleKey(text, recipe);
    if (key) {
      const hit = await deps.samples.get(key).catch(() => null);
      if (hit) {
        return new Response(hit.body as BodyInit, {
          headers: { "content-type": "audio/wav", "cache-control": "no-store", "x-listen-cached": "1" },
        });
      }
    }
    if (!limitGenerate(invite.id)) return c.json({ error: "busy" }, 429);
    const taken = await hold(c, invite, countChars(text));
    if (!taken.ok) return taken.response;
    const { held } = taken;

    // 맛보기 문장은 화면이 다른 조합으로 넘어가도 끝까지 만들어 저장해 둔다(다음에 누르면 공짜).
    // 내 글 맛보기는 저장하지 않으므로 화면이 거두면 상류 요청도 거둔다.
    const signal = key ? undefined : c.req.raw.signal;
    const work = (async () => {
      const result = await deps.tts(text, recipe, signal);
      if (!result.ok) {
        if (!signal?.aborted) await giveBack(c, invite, held);
        return { ok: false as const, error: result.error, status: result.status };
      }
      const wav = await wavFromResponse(result.response);
      if (!wav) {
        await giveBack(c, invite, held);
        return { ok: false as const, error: "failed" as const, status: 502 as const };
      }
      if (key) await deps.samples.put(key, wav).catch(() => {});
      return { ok: true as const, wav };
    })();
    if (key) background(c, work);
    const outcome = await work;
    if (!outcome.ok) return c.json({ error: outcome.error, ...leftAfterFailure(held) }, outcome.status);
    return new Response(outcome.wav as Uint8Array<ArrayBuffer>, {
      headers: { "content-type": "audio/wav", "cache-control": "no-store", ...leftHeaders(held.left) },
    });
  });

  app.post("/api/speak", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const body = await readJson(c);
    const recipe = parseRecipe(body?.recipe);
    if (!recipe) return c.json({ error: "invalid_voice" }, 400);
    // 작업 번호와 부분 번호가 오면 저장해 둔 글을 읽는다. 글만 오는 요청은 배포 전에 열어 둔 화면의 것이다(보관하지 않는다).
    const saving = body?.work === undefined ? null : { workId: String(body.work), index: Number(body.index) };
    const stored = saving ? await repo.workPart(invite.id, saving.workId, saving.index) : body?.text;
    if (saving && stored === null) return c.json({ error: "work_gone" }, 404);
    const text = typeof stored === "string" ? stored.normalize("NFC").trim() : "";
    const chars = countChars(text);
    if (chars < 1) return c.json({ error: "empty" }, 400);
    // 화면은 PART_MAX 안으로 나눠 보낸다. 문단 사이 빈 줄 몇 개만큼 여유를 둔다.
    if (text.length > PART_MAX + 100) return c.json({ error: "too_long" }, 413);
    if (!limitGenerate(invite.id)) return c.json({ error: "busy" }, 429);
    const taken = await hold(c, invite, chars);
    if (!taken.ok) return taken.response;
    const { held } = taken;
    const signal = c.req.raw.signal;
    const result = await deps.tts(text, recipe, signal);
    if (!result.ok) {
      if (!signal.aborted) await giveBack(c, invite, held);
      return c.json({ error: result.error, ...leftAfterFailure(held) }, result.status);
    }
    if (!result.response.body) {
      await giveBack(c, invite, held);
      return c.json({ error: "failed", ...leftAfterFailure(held) }, 502);
    }
    // 본문은 풀지 않고 그대로 보낸다. 화면이 소리를 꺼낸다(shared/audio.ts).
    // 도중에 끊기거나 오디오가 없는 작은 응답이면 다 보낸 뒤에 되돌린다.
    let release!: () => void;
    background(c, new Promise<void>((resolve) => (release = resolve)));
    const stream = relayBody(result.response.body, (refund) => {
      (refund ? giveBack(c, invite, held) : Promise.resolve()).finally(() => release());
    });
    return new Response(stream, {
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
        ...leftHeaders(held.left),
        ...(saving ? { "x-listen-ticket": makeTicket(secret, { inviteId: invite.id, ...saving, recipe }, now()) } : {}),
      },
    });
  });

  app.post("/api/works", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const body = await readJson(c);
    const recipe = parseRecipe(body?.recipe);
    if (!recipe) return c.json({ error: "invalid_voice" }, 400);
    if (typeof body?.text === "string" && body.text.length > 100_000) return c.json({ error: "too_long" }, 413);
    const draft = typeof body?.text === "string" ? draftWork(body.text) : null;
    if (!draft || draft.chars < 1) return c.json({ error: "empty" }, 400);
    if (draft.chars > REQUEST_MAX_CHARS || draft.text.length > 60_000) return c.json({ error: "too_long" }, 413);
    if (!limitWorks(invite.id)) return c.json({ error: "busy" }, 429);
    // 글을 자르다 이모지가 반으로 나뉠 수 있다. 반쪽은 DB가 받지 않는다.
    const parts = draft.parts.map((part) => ({ ...part, text: part.text.replace(LONE_SURROGATE, "") }));
    const work = await repo.addWork(invite.id, invite.epoch, { ...draft, title: draft.title.replace(LONE_SURROGATE, ""), parts, recipe });
    return work ? c.json({ work }, 201) : c.json({ error: "too_many_works" }, 409);
  });

  app.get("/api/works", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    return c.json({ works: await repo.works(invite.id) });
  });

  app.get("/api/works/:id", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const work = await repo.work(invite.id, c.req.param("id"));
    return work ? c.json({ work }) : c.json({ error: "work_gone" }, 404);
  });

  app.post("/api/works/:id/delete", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    if (!(await repo.deleteWork(invite.id, c.req.param("id")))) return c.json({ error: "work_gone" }, 404);
    background(c, emptyTrash().catch(() => console.error("listen sweep failed")));
    return c.json({ ok: true });
  });

  app.post("/api/works/:id/parts/:index", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const workId = c.req.param("id");
    const index = Number(c.req.param("index"));
    const ticket = readTicket(secret, c.req.header("x-listen-ticket"), now());
    if (!ticket || ticket.inviteId !== invite.id || ticket.workId !== workId || ticket.index !== index) return c.json({ error: "forbidden" }, 403);
    if (Number(c.req.header("content-length") ?? 0) > MP3_PART_MAX_BYTES) return c.json({ error: "too_long" }, 413);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.length > MP3_PART_MAX_BYTES) return c.json({ error: "too_long" }, 413);
    if (!isPartMp3(bytes)) return c.json({ error: "invalid_audio" }, 400);
    // 이미 지운 작업이면 올리지 않는다.
    if ((await repo.workPart(invite.id, workId, index)) === null) return c.json({ error: "work_gone" }, 404);
    const key = partKey(invite.id, workId, index);
    await deps.audio.put(key, bytes);
    if (!(await repo.savePart(invite.id, workId, { index, recipe: ticket.recipe, bytes: bytes.length }))) {
      // 올리는 사이 지웠다. 소리만 남지 않게 도로 지운다.
      await deps.audio.delete(key);
      return c.json({ error: "work_gone" }, 404);
    }
    return c.json({ bytes: bytes.length }, 201);
  });

  app.get("/api/works/:id/parts/:index", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const workId = c.req.param("id");
    const index = Number(c.req.param("index"));
    // 지운 작업의 소리가 보관소에 잠깐 남아 있어도 주지 않는다.
    const found = (await repo.workPart(invite.id, workId, index)) === null ? null : await deps.audio.get(partKey(invite.id, workId, index));
    if (!found) return c.json({ error: "work_gone" }, 404);
    return new Response(found.body, { headers: { "content-type": "audio/mpeg", "content-length": String(found.size), "cache-control": "no-store" } });
  });

  /** 만든 부분을 차례로 이은 MP3 하나 */
  app.get("/api/works/:id/sound", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const work = await repo.work(invite.id, c.req.param("id"));
    if (!work || work.made.length === 0) return c.json({ error: "work_gone" }, 404);
    const total = work.made.reduce((sum, part) => sum + part.bytes, 0);
    const keys = work.made.map((part) => partKey(invite.id, work.id, part.index));
    let body = joinParts(deps.audio, keys);
    // Cloudflare는 이 흐름을 거쳐야 전체 크기를 알려 준다(받는 진행률). Node에는 없다.
    const Fixed = (globalThis as { FixedLengthStream?: new (size: number) => TransformStream<Uint8Array, Uint8Array> }).FixedLengthStream;
    if (Fixed) {
      const fixed = new Fixed(total);
      background(c, body.pipeTo(fixed.writable).catch(() => {}));
      body = fixed.readable;
    }
    return new Response(body, {
      headers: {
        "content-type": "audio/mpeg",
        "content-length": String(total),
        "content-disposition": attachment(fileName(work.title, "mp3")),
        "cache-control": "no-store",
      },
    });
  });

  app.get("/api/works/:id/text", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const work = await repo.work(invite.id, c.req.param("id"));
    if (!work) return c.json({ error: "work_gone" }, 404);
    // 옛 윈도 프로그램도 한글과 줄바꿈을 알아보게 BOM과 CRLF를 쓴다.
    return new Response(`\ufeff${work.text.replace(/\n/g, "\r\n")}\r\n`, {
      headers: { "content-type": "text/plain; charset=utf-8", "content-disposition": attachment(fileName(work.title, "txt")), "cache-control": "no-store" },
    });
  });

  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));

  app.onError((error, c) => {
    console.error("listen api error");
    if (process.env.NODE_ENV !== "production" && error instanceof Error) console.error(error.name, error.message.slice(0, 120));
    securityHeaders(c);
    return c.json({ error: "internal" }, 500);
  });

  return app;
}
