// 개발 서버(vite)에 듣기 API를 붙인다. 운영 주소·DB·키를 건드리지 않는 것이 기본이다.
// - DB: 메모리 저장소에 시험 초대 하나를 만들고, 링크를 터미널과 .preview-data/dev-link.txt에 적는다.
// - TTS: 기본은 가짜 소리. 실제로 만들려면 GEMINI_API_KEY와 LISTEN_REAL_TTS=1을 함께 준다(요금·하루 요청 수가 든다).
// - LISTEN_DEV_TOKEN(43자)으로 재시작해도 같은 링크를 쓰고, LISTEN_DEV_MONTHLY·LISTEN_DEV_DAILY로 한 달 글자·하루 횟수 몫을, LISTEN_DEV_FAIL_TEXT로 실패할 글을 정한다.
import { mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener } from "@hono/node-server";
import type { Connect, Plugin } from "vite";
import { createListenApp } from "./app.ts";
import { createMemoryAudioStore } from "./audio-store.ts";
import { createMemoryListenRepo } from "./repo.ts";
import { TOKEN_PATTERN, tokenHash } from "./session.ts";
import { createFakeTtsCaller, createMemorySampleStore, createTtsCaller } from "./tts.ts";

function mount(middlewares: Connect.Server, devOrigin: string) {
  const repo = createMemoryListenRepo();
  const token = TOKEN_PATTERN.test(process.env.LISTEN_DEV_TOKEN ?? "") ? process.env.LISTEN_DEV_TOKEN! : randomBytes(32).toString("base64url");
  const monthly = Number(process.env.LISTEN_DEV_MONTHLY ?? 60_000);
  const daily = Number(process.env.LISTEN_DEV_DAILY ?? 50);
  repo.addInvite({ label: "시험 링크", tokenHash: tokenHash(token), monthlyChars: Number.isFinite(monthly) ? monthly : 60_000, dailyRequests: Number.isFinite(daily) ? daily : 50 });
  const realTts = process.env.LISTEN_REAL_TTS === "1" && Boolean(process.env.GEMINI_API_KEY?.trim());
  const app = createListenApp({
    origins: [devOrigin, devOrigin.replace("//127.0.0.1:", "//localhost:")],
    repo,
    sessionSecret: process.env.LISTEN_SESSION_SECRET?.trim() || randomBytes(32).toString("hex"),
    tts: realTts ? createTtsCaller(process.env.GEMINI_API_KEY!.trim()) : createFakeTtsCaller({ failText: process.env.LISTEN_DEV_FAIL_TEXT || undefined }),
    samples: createMemorySampleStore(),
    audio: createMemoryAudioStore(),
    secureCookies: false,
  });
  const link = `${devOrigin}/#k=${token}`;
  const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  mkdirSync(join(appRoot, ".preview-data"), { recursive: true });
  writeFileSync(join(appRoot, ".preview-data", "dev-link.txt"), `${link}\n`);
  console.log(`[listen] 시험 링크(${realTts ? "실제 TTS" : "가짜 소리"}): ${link}`);

  const listener = getRequestListener(app.fetch);
  middlewares.use((req, res, next) => {
    const path = (req.url ?? "").split("?")[0] ?? "";
    if (path !== "/robots.txt" && !path.startsWith("/api/")) {
      next();
      return;
    }
    listener(req as IncomingMessage, res as ServerResponse).catch(next);
  });
}

export function listenApiPlugin(): Plugin {
  return {
    name: "listen-api",
    configureServer(server) {
      mount(server.middlewares, `http://127.0.0.1:${server.config.server.port ?? 4176}`);
    },
    configurePreviewServer(server) {
      mount(server.middlewares, `http://127.0.0.1:${server.config.preview.port ?? 4176}`);
    },
  };
}
