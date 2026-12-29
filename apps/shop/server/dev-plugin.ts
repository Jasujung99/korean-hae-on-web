// 개발 서버(vite)에 판매 API를 붙인다. 주문은 메모리에 두고, SHOP_USE_DB=1일 때만 DB에 저장한다.
// 포트원 키가 있으면 테스트 채널, 없으면 가짜 결제창. 포스타트와 패들은 제 키가 있을 때만 나온다.
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener } from "@hono/node-server";
import type { Plugin } from "vite";
import { createShopApp } from "./app.ts";
import { readDb, readNicePayKeys, readPaddleKeys, readPaddleWebhookSecret, readPortOneKeys, readWebhookSecret } from "./config.ts";
import { createFakePortOne, fakeChannelKey, FAKE_STORE_ID, type FakeOutcome } from "./fake-portone.ts";
import { createNicePayGateway } from "./nicepay.ts";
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
      const niceKeys = readNicePayKeys(process.env);
      const fake = keys ? null : createFakePortOne();
      const db = readDb(process.env);
      const app = createShopApp({
        mode: keys ? "test" : "fake",
        origins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`],
        storeId: keys?.storeId ?? FAKE_STORE_ID,
        channels: [
          { id: "forstart", name: "나이스페이 포스타트", blockedCards: "", kind: "nicepay" as const, key: niceKeys?.clientKey ?? "" },
          // 포스타트로 팔기로 해서, 포스타트 키가 있으면 포트원 쪽은 내지 않는다.
          ...(niceKeys ? [] : [
            { id: "inicis", name: "KG이니시스", blockedCards: "KB국민카드와 카카오뱅크 카드", kind: "portone" as const, key: keys?.channelKey ?? fakeChannelKey("inicis") },
            { id: "nice", name: "나이스정보통신", blockedCards: "KB국민카드와 NH농협카드", kind: "portone" as const, key: keys ? keys.niceChannelKey : fakeChannelKey("nice") },
          ]),
          { id: "paddle", name: "패들", blockedCards: "", kind: "paddle" as const, key: paddleKeys?.priceId ?? "" },
        ].filter((channel) => channel.key),
        nicepay: niceKeys ? createNicePayGateway(niceKeys) : undefined,
        paddle: paddleKeys ? createPaddleGateway(paddleKeys) : undefined,
        lookup: keys ? createPortOneLookup(keys) : fake!.lookup,
        orders: db ? createSupabaseOrderRepo({ ...db, environment: "test" }) : createMemoryOrderRepo(),
        webhookSecret: readWebhookSecret(process.env),
        paddleWebhookSecret: readPaddleWebhookSecret(process.env),
        readFile: async () => new Uint8Array(await readFile(TEST_FILE)),
        secureCookies: false,
      });
      const listener = getRequestListener(async (request) => {
        const url = new URL(request.url);
        if (fake && url.pathname === "/api/dev/pay" && request.method === "POST") {
          const body = (await request.json()) as { paymentId: string; channelKey: string; amount: number; outcome: FakeOutcome };
          fake.settle(body.paymentId, body.channelKey, body.amount, body.outcome);
          return Response.json({ ok: true });
        }
        return app.fetch(request);
      });
      server.middlewares.use((req, res, next) => {
        if (!(req.url ?? "").startsWith("/api/")) return next();
        listener(req as IncomingMessage, res as ServerResponse).catch(next);
      });
      server.config.logger.info(db ? "[shop] 주문을 DB에 저장해요." : "[shop] 주문을 메모리에만 둬요. 서버를 끄면 사라져요.");
      if (niceKeys) server.config.logger.info(niceKeys.secretKey ? "[shop] 포스타트 TEST 상점으로 승인까지 해요. 돈은 나가지 않아요." : "[shop] 포스타트 시크릿 키가 없어 결제창만 열고 승인은 하지 않아요.");
      if (!niceKeys) server.config.logger.info(keys ? "[shop] 포트원 테스트 채널로 결제해요. 카드에서 실제로 출금된 뒤 밤에 자동 취소돼요." : "[shop] 포트원 키가 없어 가짜 결제창으로 돌아요.");
    },
  };
}
