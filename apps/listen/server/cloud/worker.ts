// Cloudflare Pages(advanced mode) 진입점. 빌드: npm run build:cloud → dist/client/_worker.js
// - /api/*, /robots.txt 만 이 워커로 온다(_routes.json). 화면 파일은 Pages가 바로 준다.
// - 앱은 isolate 안에서 한 번만 만든다. 짧은 몰림 막기 메모리는 isolate마다 따로 센다.
import { readListenConfig } from "../config.ts";
import { createListenApp } from "../app.ts";
import { createSupabaseListenRepo } from "../supabase-repo.ts";
import { createMemorySampleStore, createTtsCaller, type SampleStore } from "../tts.ts";

type WorkerContext = Parameters<ReturnType<typeof createListenApp>["fetch"]>[2];
type AssetFetcher = { fetch(input: Request | string): Promise<Response> };

/** R2 버킷 중 이 앱이 쓰는 부분 */
export type SampleBucket = {
  get(key: string): Promise<{ body: ReadableStream; size: number } | null>;
  put(key: string, value: Uint8Array, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
};

export type CloudEnv = {
  ASSETS: AssetFetcher;
  /** 맛보기 캐시(R2 haeon-listen-audio). 없으면 isolate 메모리에만 둔다. */
  SAMPLES?: SampleBucket;
  LISTEN_APP_ORIGIN?: string;
  LISTEN_EXTRA_ORIGINS?: string;
  LISTEN_DB_URL?: string;
  LISTEN_DB_SECRET_KEY?: string;
  LISTEN_SESSION_SECRET?: string;
  GEMINI_API_KEY?: string;
  LISTEN_DAILY_REQUESTS?: string;
};

export function createR2SampleStore(bucket: SampleBucket): SampleStore {
  return {
    async get(key) {
      const object = await bucket.get(key);
      return object ? { body: object.body, size: object.size } : null;
    },
    async put(key, bytes) {
      await bucket.put(key, bytes, { httpMetadata: { contentType: "audio/wav" } });
    },
  };
}

let readyApp: ReturnType<typeof createListenApp> | null = null;

function buildApp(env: CloudEnv) {
  const { ASSETS: _assets, SAMPLES: _samples, ...vars } = env;
  const config = readListenConfig(vars);
  const origins = [config.origin, ...config.extraOrigins].filter((item): item is string => Boolean(item));
  return createListenApp({
    origins,
    repo: config.db ? createSupabaseListenRepo(config.db) : null,
    sessionSecret: config.sessionSecret,
    tts: createTtsCaller(config.ttsApiKey),
    samples: env.SAMPLES ? createR2SampleStore(env.SAMPLES) : createMemorySampleStore(),
    // 운영 주소가 http(로컬 시험)일 때만 Secure·__Host- 를 뺀다.
    secureCookies: !origins.some((origin) => origin.startsWith("http://")),
    dailyRequests: config.dailyRequests,
  });
}

function documentHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  async fetch(request: Request, env: CloudEnv, ctx?: WorkerContext): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/") || url.pathname === "/robots.txt") {
      try {
        readyApp ??= buildApp(env);
        return await readyApp.fetch(request, env, ctx);
      } catch {
        console.error("listen worker: configuration error");
        return documentHeaders(Response.json({ error: "internal" }, { status: 500 }));
      }
    }
    return documentHeaders(await env.ASSETS.fetch(request));
  },
};
