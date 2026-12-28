// 개발 서버(vite)에 판매 API를 붙인다. 주문은 메모리에 두고, SHOP_USE_DB=1일 때만 DB에 저장한다.
// 키가 있으면 포트원 테스트 채널, 없으면 가짜 결제창.
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener } from "@hono/node-server";
import type { Plugin } from "vite";
import { createShopApp } from "./app.ts";
import { readDb, readPaddleKeys, readPaddleWebhookSecret, readPortOneKeys, readWebhookSecret } from "./config.ts";
import { createFakePortOne, fakeChannelKey, FAKE_STORE_ID, type FakeOutcome } from "./fake-portone.ts";
import { createMemoryOrderRepo } from "./orders.ts";
import { createPaddleGateway } from "./paddle.ts";
import { createPortOneLookup } from "./portone.ts";
import { createSupabaseOrderRepo } from "./supabase-orders.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
/** 테스트로 받아 볼 파일. 공개 저장소에 이미 있는 학습지라 실제로 팔 파일은 아니다. A4와 Letter 모두 이 파일을 준다. */
const TEST_FILE = resolve(repoRoot, "hangeul_worksheet_1.pdf");

export function shopApiPlugin(): Plugin {
  return {
    name: "shop-api",
    apply: "serve",
    configureServer(server) {
      const port = server.config.server.port ?? 4178;
      const keys = readPortOneKeys(process.env);
      const paddleKeys = readPaddleKeys(process.env);
      const fake = keys ? null : createFakePortOne();
      const db = readDb(process.env);
      const app = createShopApp({
        mode: keys ? "test" : "fake",
        origins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`],
        storeId: keys?.storeId ?? FAKE_STORE_ID,
        channels: [
          { id: "inicis", name: "KG이니시스", blockedCards: "KB국민카드와 카카오뱅크 카드", kind: "portone" as const, key: keys?.channelKey ?? fakeChannelKey("inicis") },
          { id: "nice", name: "나이스정보통신", blockedCards: "KB국민카드와 NH농협카드", kind: "portone" as const, key: keys ? keys.niceChannelKey : fakeChannelKey("nice") },
          { id: "paddle", name: "패들", blockedCards: "", kind: "paddle" as const, key: paddleKeys?.priceId ?? "" },
        ].filter((channel) => channel.key),
        paddle: paddleKeys ? createPaddleGateway(paddleKeys) : undefined,
        lookup: keys ? createPortOneLookup(keys) : fake!.lookup,
        orders: db ? createSupabaseOrderRepo({ ...db, environment: "test" }) : createMemoryOrderRepo(),
        webhookSecret: readWebhookSecret(process.env),
        paddleWebhookSecret: readPaddleWebhookSecret(process.env),
        readFile: async () => new Uint8Array(await readFile(TEST_FILE)),
        secureCookies: false,
        // 내 컴퓨터에는 접속 나라가 없어서, 화면 위의 단추(src/App.tsx)로 고른 값을 쓴다.
        countryOf: (request) => /(?:^|;\s*)dev_country=([A-Z]{2})/.exec(request.headers.get("cookie") ?? "")?.[1] ?? "KR",
      });
      const listener = getRequestListener(async (request) => {
        const url = new URL(request.url);
        if (fake && url.pathname === "/api/dev/pay" && request.method === "POST") {
          const body = (await request.json()) as { paymentId: string; channelKey: string; amount: number; outcome: FakeOutcome };
          fake.settle(body.paymentId, body.channelKey, body.amount, body.outcome);
          return Response.json({ ok: true });
        }
        if (url.pathname === "/api/dev/country") {
          const back = request.headers.get("referer");
          const country = url.searchParams.get("to") === "US" ? "US" : "KR";
          return new Response(null, { status: 302, headers: { Location: back ? new URL(back).pathname : "/", "Set-Cookie": `dev_country=${country}; Path=/; SameSite=Lax; HttpOnly` } });
        }
        return app.fetch(request);
      });
      server.middlewares.use((req, res, next) => {
        if (!(req.url ?? "").startsWith("/api/")) return next();
        listener(req as IncomingMessage, res as ServerResponse).catch(next);
      });
      server.config.logger.info(db ? "[shop] 주문을 DB에 저장해요." : "[shop] 주문을 메모리에만 둬요. 서버를 끄면 사라져요.");
      server.config.logger.info(keys ? "[shop] 포트원 테스트 채널로 결제해요. 카드에서 실제로 출금된 뒤 밤에 자동 취소돼요." : "[shop] 포트원 키가 없어 가짜 결제창으로 돌아요.");
    },
  };
}
