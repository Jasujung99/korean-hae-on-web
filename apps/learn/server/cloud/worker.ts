// Cloudflare Pages(advanced mode) 진입점. 빌드: npm run build:cloud → dist/client/_worker.js
// - /api/*, /robots.txt 만 이 워커로 온다(_routes.json). 나머지 화면 파일은 Pages가 바로 준다.
// - Node 서버(server/index.ts)와 같은 Hono 앱을 쓴다. 다른 점은 음원(R2의 압축본, npm run audio:upload)과 설정을 읽는 곳뿐이다.
// - 앱은 isolate 안에서 한 번만 만든다. 그래서 로그인·초대 시도 제한 메모리가 요청 사이에 남는다.
//   게시본 캐시와 음원 목록은 모듈에서 따로 두고, 음원 목록은 요청마다 TTL 안에서 다시 읽는다.
//   학습 기록은 요청마다 DB에서 다시 읽는다. 제한은 isolate마다 따로 센다.
import { supabaseTeacherAuth } from "../accounts/auth.ts";
import { createSupabaseRepo } from "../accounts/supabase-repo.ts";
import type { ExamDb } from "../exam-activity.ts";
import { createSupabaseListenInviteRepo } from "../listen-invites.ts";
import { createLearnApp } from "../app.ts";
import { readLearnConfig } from "../config.ts";
import type { ContentRepo } from "../content/repo.ts";
import { createSnapshotCache, type SnapshotCache } from "../content/runtime.ts";
import { createSupabaseContentRepo } from "../content/supabase-repo.ts";
import { previewAudioIds } from "../preview/audio-ids.ts";
import type { PreviewAudio } from "../preview/audio.ts";
import { createPackedAudio, createR2AudioSource, EMPTY_MANIFEST } from "./packed-audio.ts";
import { createR2AudioStore, type R2AudioBucket } from "./r2-audio-store.ts";

/** Cloudflare의 ExecutionContext 중 앱이 쓰는 부분 */
type WorkerContext = Parameters<ReturnType<typeof createLearnApp>["fetch"]>[2];

type AssetFetcher = { fetch(input: Request | string): Promise<Response> };
type R2Bucket = Parameters<ReturnType<typeof createR2AudioSource>>[0] & R2AudioBucket;

export type CloudEnv = {
  ASSETS: AssetFetcher;
  /** 음원 R2 버킷(haeon-sori-audio) */
  AUDIO: R2Bucket;
  /** 공개 시험 활동 기록 D1(haeon-exam). 교사 화면에서 읽기만 한다. */
  EXAM_DB?: ExamDb;
  LEARN_APP_ORIGIN?: string;
  LEARN_INVITE_ORIGIN?: string;
  /** pages.dev 주소처럼 같은 앱을 가리키는 다른 주소(쉼표로 여러 개). 쓰기 요청 Origin 확인에만 쓴다. */
  LEARN_EXTRA_ORIGINS?: string;
  LEARN_DB_URL?: string;
  LEARN_DB_SECRET_KEY?: string;
  LEARN_DB_PUBLISHABLE_KEY?: string;
  LEARN_SESSION_SECRET?: string;
  GEMINI_API_KEY?: string;
  /** 해온 듣기 앱 주소. 사람 카드의 해온 듣기 링크에 쓴다. */
  LISTEN_ORIGIN?: string;
};

const audioSource = createR2AudioSource(previewAudioIds());
const snapshotCaches = new Map<string, SnapshotCache>();

type ReadyApp = {
  app: ReturnType<typeof createLearnApp>;
  refreshAudio: (env: CloudEnv) => Promise<void>;
};

/** 앱이 붙잡는 음원 객체는 그대로 두고, 목록이 새로워지면 안의 구현만 바꾼다. */
function liveAudio(slot: { current: PreviewAudio }): PreviewAudio {
  return {
    refFor: (audioId) => slot.current.refFor(audioId),
    read: (ref) => slot.current.read(ref),
    meta: (audioId) => slot.current.meta(audioId),
    listIds: () => slot.current.listIds(),
    info: (audioId) => slot.current.info(audioId),
    inventoryRef: (audioId) => slot.current.inventoryRef(audioId),
  };
}

// 다 만든 앱만 요청 사이에 남긴다. 만드는 중인 Promise를 남기면, 첫 요청이 끊겼을 때 그 요청의 R2 읽기를
// 기다리던 다음 요청까지 멈춘다(Workers에서는 요청이 시작한 I/O가 그 요청에 묶인다).
let readyApp: ReadyApp | null = null;

function getApp(env: CloudEnv): ReadyApp {
  readyApp ??= buildApp(env);
  return readyApp;
}

function getWorkerSnapshotCache(dbUrl: string, repo: ContentRepo): SnapshotCache {
  let cache = snapshotCaches.get(dbUrl);
  if (!cache) {
    cache = createSnapshotCache(repo, 60_000);
    snapshotCaches.set(dbUrl, cache);
  }
  return cache;
}

function documentHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow");
  headers.set("X-Frame-Options", "DENY");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function extraOrigins(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => new URL(item).origin);
}

function buildApp(env: CloudEnv): ReadyApp {
  const { ASSETS: _assets, AUDIO: _audio, EXAM_DB: examDb, ...vars } = env;
  const config = readLearnConfig({ ...vars, NODE_ENV: "production", LEARN_SCREEN_PREVIEW: "0" });
  config.devOrigins = extraOrigins(env.LEARN_EXTRA_ORIGINS);
  const db = config.accounts;
  if (!db) return { app: createLearnApp(config), refreshAudio: async () => {} };

  // 목록은 요청마다 refreshAudio가 앱을 부르기 전에 채운다.
  const slot = { current: createPackedAudio(EMPTY_MANIFEST, [], db.sessionSecret, async () => null) };
  const contentRepo = createSupabaseContentRepo({ url: db.dbUrl, secretKey: db.secretKey });
  const snapshotCache = getWorkerSnapshotCache(db.dbUrl, contentRepo);

  return {
    app: createLearnApp(config, {}, {
      repo: createSupabaseRepo({ url: db.dbUrl, secretKey: db.secretKey }),
      auth: supabaseTeacherAuth({ url: db.dbUrl, publishableKey: db.publishableKey }),
      sessionSecret: db.sessionSecret,
      audio: liveAudio(slot),
      contentRepo,
      audioStore: createR2AudioStore(env.AUDIO),
      snapshotCache,
      inviteOrigin: config.inviteOrigin ?? config.origin ?? null,
      secureCookies: (config.origin ?? "").startsWith("https://"),
      ttsApiKey: config.ttsApiKey ?? null,
      reloadEventCache: true,
      listenInvites: createSupabaseListenInviteRepo({ url: db.dbUrl, secretKey: db.secretKey }),
      listenOrigin: config.listenOrigin ?? null,
      examDb: examDb ?? null,
    }),
    refreshAudio: async (current) => {
      slot.current = await audioSource(current.AUDIO, db.sessionSecret);
    },
  };
}

export default {
  async fetch(request: Request, env: CloudEnv, ctx?: WorkerContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/") || url.pathname === "/robots.txt") {
      try {
        const ready = getApp(env);
        await ready.refreshAudio(env);
        // ctx를 넘겨 라우트가 응답 뒤에 끝낼 일(기기 최근 접속 시각 등)을 waitUntil에 올릴 수 있게 한다.
        return await ready.app.fetch(request, env, ctx);
      } catch {
        console.error("learn worker: configuration error");
        return documentHeaders(Response.json({ error: "internal" }, { status: 500 }));
      }
    }

    return documentHeaders(await env.ASSETS.fetch(request));
  },
};
