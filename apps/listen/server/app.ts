// 듣기 API(Hono). Node 개발 서버(dev-plugin.ts)와 Cloudflare 워커(cloud/worker.ts)가 같은 앱을 쓴다.
//
// 흐름
// 1. 교사가 소리 앱 콘텐츠 화면에서 링크(https://listen…/#k=토큰)를 만든다. 토큰은 # 뒤라 서버 기록에 남지 않는다.
// 2. 화면이 토큰을 POST /api/claim으로 보내면, 이 기기에 서명한 쿠키를 준다. 같은 링크는 여러 기기에서 열 수 있다.
// 3. 소리를 만들 때마다 먼저 그 링크의 이번 달 글자 수를 DB에서 원자적으로 늘리고(한도를 넘으면 거절), 실패하면 되돌린다.
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { countChars, monthKey, nextMonthStart, OWN_SAMPLE_MAX, PART_MAX, SAMPLE_TEXT } from "../shared/text.ts";
import { parseRecipe, VOICE_NAME_MAX, type SavedVoice } from "../shared/voices.ts";
import { createWindowLimiter } from "./limiter.ts";
import type { InviteRow, ListenRepo } from "./repo.ts";
import { makeSessionValue, readSessionValue, SESSION_COOKIE, SESSION_TTL_MS, TOKEN_PATTERN, tokenHash } from "./session.ts";
import { sampleKey, wavFromResponse, type SampleStore, type TtsCaller } from "./tts.ts";

export type ListenDeps = {
  /** 쓰기 요청을 받을 Origin들 */
  origins: string[];
  repo: ListenRepo | null;
  sessionSecret: string | null;
  tts: TtsCaller;
  samples: SampleStore;
  secureCookies: boolean;
  now?: () => Date;
  /** 링크 하나가 10분에 만들 수 있는 소리 수(부분·맛보기 합). */
  generationLimit?: number;
};

export type MeView = {
  label: string;
  limit: number;
  used: number;
  remaining: number;
  resetsOn: string;
  voices: SavedVoice[];
};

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
  const name = value.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!name || [...name].length > VOICE_NAME_MAX) return null;
  return name;
}

export function createListenApp(deps: ListenDeps) {
  const now = deps.now ?? (() => new Date());
  const app = new Hono();
  const limitClaim = createWindowLimiter(30, 10 * 60_000);
  const limitGenerate = createWindowLimiter(deps.generationLimit ?? 40, 10 * 60_000);

  app.use("*", async (c, next) => {
    await next();
    securityHeaders(c);
  });

  app.use("/api/*", async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method)) {
      const origin = c.req.header("origin");
      if (!origin || !deps.origins.includes(origin)) return c.json({ error: "forbidden" }, 403);
      const type = c.req.header("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (type !== "application/json") return c.json({ error: "unsupported_media_type" }, 415);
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
    const claim = readSessionValue(secret!, getCookie(c, SESSION_COOKIE), now());
    if (!claim) return null;
    const invite = await repo!.invite(claim.inviteId);
    if (!invite || invite.status !== "active" || invite.epoch !== claim.epoch) {
      deleteCookie(c, SESSION_COOKIE, { path: "/", secure: deps.secureCookies });
      return null;
    }
    return invite;
  }

  async function meView(invite: InviteRow): Promise<MeView> {
    const date = now();
    const [used, voices] = await Promise.all([repo!.usage(invite.id, monthKey(date)), repo!.voices(invite.id)]);
    return {
      label: invite.label,
      limit: invite.monthlyChars,
      used,
      remaining: Math.max(0, invite.monthlyChars - used),
      resetsOn: nextMonthStart(date),
      voices,
    };
  }

  app.post("/api/claim", async (c) => {
    if (!limitClaim(clientAddress(c))) return c.json({ error: "too_many_attempts" }, 429);
    const body = await readJson(c);
    const token = typeof body?.token === "string" ? body.token : "";
    if (!TOKEN_PATTERN.test(token)) return c.json({ error: "invite_unavailable" }, 410);
    const invite = await repo.inviteByTokenHash(tokenHash(token));
    if (!invite || invite.status !== "active") return c.json({ error: "invite_unavailable" }, 410);
    setCookie(c, SESSION_COOKIE, makeSessionValue(secret, invite.id, invite.epoch, now()), cookieOptions);
    return c.json(await meView(invite));
  });

  app.get("/api/me", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    return c.json(await meView(invite));
  });

  app.post("/api/voices", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const body = await readJson(c);
    const name = cleanName(body?.name);
    const recipe = parseRecipe(body?.recipe);
    if (!name || !recipe) return c.json({ error: "invalid_voice" }, 400);
    const voice = await repo.addVoice(invite.id, name, recipe);
    if (!voice) return c.json({ error: "too_many_voices" }, 409);
    return c.json({ voice }, 201);
  });

  app.post("/api/voices/:id/delete", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const removed = await repo.deleteVoice(invite.id, c.req.param("id"));
    return removed ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  /** 글자 수를 먼저 잡는다. 넘으면 402와 남은 양을 돌려준다. */
  async function reserve(c: Context, invite: InviteRow, chars: number) {
    const month = monthKey(now());
    const used = await repo!.reserve(invite.id, month, chars);
    if (used === null) {
      const current = await repo!.usage(invite.id, month);
      return { ok: false as const, response: c.json({ error: "monthly_limit", remaining: Math.max(0, invite.monthlyChars - current) }, 402) };
    }
    return { ok: true as const, month, remaining: Math.max(0, invite.monthlyChars - used) };
  }

  app.post("/api/sample", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const body = await readJson(c);
    const recipe = parseRecipe(body?.recipe);
    if (!recipe) return c.json({ error: "invalid_voice" }, 400);
    const own = typeof body?.text === "string" ? body.text.replace(/\s+/g, " ").trim() : "";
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
    const held = await reserve(c, invite, countChars(text));
    if (!held.ok) return held.response;
    const result = await deps.tts(text, recipe, c.req.raw.signal);
    if (!result.ok) {
      await repo.refund(invite.id, held.month, countChars(text));
      return c.json({ error: result.error }, result.status);
    }
    const wav = await wavFromResponse(result.response);
    if (!wav) {
      await repo.refund(invite.id, held.month, countChars(text));
      return c.json({ error: "failed" }, 502);
    }
    if (key) await deps.samples.put(key, wav).catch(() => {});
    return new Response(wav as Uint8Array<ArrayBuffer>, {
      headers: { "content-type": "audio/wav", "cache-control": "no-store", "x-listen-remaining": String(held.remaining) },
    });
  });

  app.post("/api/speak", async (c) => {
    const invite = await currentInvite(c);
    if (!invite) return c.json({ error: "not_connected" }, 401);
    const body = await readJson(c);
    const recipe = parseRecipe(body?.recipe);
    if (!recipe) return c.json({ error: "invalid_voice" }, 400);
    const text = typeof body?.text === "string" ? body.text.trim() : "";
    const chars = countChars(text);
    if (chars < 1) return c.json({ error: "empty" }, 400);
    // 화면은 PART_MAX 안으로 나눠 보낸다. 문단 사이 빈 줄 몇 개만큼 여유를 둔다.
    if (text.length > PART_MAX + 100) return c.json({ error: "too_long" }, 413);
    if (!limitGenerate(invite.id)) return c.json({ error: "busy" }, 429);
    const held = await reserve(c, invite, chars);
    if (!held.ok) return held.response;
    const result = await deps.tts(text, recipe, c.req.raw.signal);
    if (!result.ok) {
      await repo.refund(invite.id, held.month, chars);
      return c.json({ error: result.error }, result.status);
    }
    // 본문은 풀지 않고 그대로 보낸다. 화면이 소리를 꺼낸다(shared/audio.ts).
    return new Response(result.response.body, {
      headers: { "content-type": "application/json", "cache-control": "no-store", "x-listen-remaining": String(held.remaining) },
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
