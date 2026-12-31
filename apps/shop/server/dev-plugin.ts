// 개발 서버(vite)에 판매 API를 붙인다. 주문은 메모리에 두고, SHOP_USE_DB=1일 때만 DB에 저장한다.
// 포트원 키가 있으면 테스트 채널, 없으면 가짜 결제창. 포스타트, 패들, 페이팔(시험용)은 제 키가 있을 때만 나온다.
// 계좌이체는 진짜 계좌 대신 가짜 계좌를 보여 준다. 새 주문 알림은 보내지 않고 이 창에 적는다.
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener } from "@hono/node-server";
import type { Plugin } from "vite";
import { createAlertSender } from "./alert.ts";
import { createShopApp } from "./app.ts";
import { readAlertUrl, readBusiness, readDb, readMailKey, readNicePayKeys, readPaddleKeys, readPaddleWebhookSecret, readPayPalKeys, readPortOneKeys, readWebhookSecret } from "./config.ts";
import { createKeeper } from "./keeper.ts";
import { createFakeMailSender } from "./mail/fake.ts";
import { createFakePortOne, fakeChannelKey, FAKE_STORE_ID, type FakeOutcome } from "./fake-portone.ts";
import { createHostingerSender } from "./mail/hostinger.ts";
import { createMailroom } from "./mail/mailroom.ts";
import { createNotice, createWriter } from "./mail/messages.ts";
import { createMemoryMailRepo } from "./mail/repo.ts";
import { createNicePayGateway } from "./nicepay.ts";
import { BANK, createMemoryOrderRepo, PAYPAL } from "./orders.ts";
import { createPaddleGateway } from "./paddle.ts";
import { createPayPalGateway } from "./paypal.ts";
import { createPortOneLookup } from "./portone.ts";
import { createSupabaseMailRepo, createSupabaseOrderRepo } from "./supabase-orders.ts";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
/** 테스트로 받아 볼 파일. 공개 저장소에 이미 있는 학습지라 실제로 팔 파일은 아니다. A4와 Letter 모두 이 파일을 준다. */
const TEST_FILE = resolve(repoRoot, "hangeul_worksheet_1.pdf");
const TEST_ACCOUNT = { bank: "○○은행", number: "000-0000-0000", holder: "(예금주 이름)" };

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
      const origin = `http://127.0.0.1:${port}`;
      const nicepay = niceKeys ? createNicePayGateway(niceKeys) : undefined;
      const paddle = paddleKeys ? createPaddleGateway(paddleKeys) : undefined;
      const paypalKeys = readPayPalKeys(process.env, true);
      const paypal = paypalKeys ? createPayPalGateway({ ...paypalKeys, sandbox: true, site: origin }) : undefined;
      const memoryMails = createMemoryMailRepo();
      const orders = db ? createSupabaseOrderRepo({ ...db, environment: "test" }) : createMemoryOrderRepo(memoryMails);
      const mailKey = readMailKey(process.env);
      const alertUrl = readAlertUrl(process.env);
      const fakeMail = mailKey ? null : createFakeMailSender();
      const sender = mailKey ? createHostingerSender({ apiKey: mailKey, from: "noreply@haeonkorean.com" }) : fakeMail!.sender;
      const business = readBusiness(process.env, false);
      const mailroom = createMailroom({
        orders,
        mails: db ? createSupabaseMailRepo({ ...db, environment: "test" }) : memoryMails,
        sender,
        notice: createNotice({ site: origin, business }),
        write: createWriter({ site: origin, business, account: TEST_ACCOUNT, cardBy: (order) => (order.channelKey === (keys?.channelKey ?? fakeChannelKey("inicis")) ? "KG이니시스" : "나이스페이먼츠") }),
        paddleEmail: paddle?.email,
        // 가짜로 보낼 때는 진짜 알림도 보내지 않는다.
        alert: mailKey && alertUrl ? createAlertSender({ url: alertUrl }) : async ({ title, text }) => server.config.logger.info(`[shop] 관리자 알림(보내지 않음)\n${title}\n${text}`),
      });
      const sweeping = setInterval(createKeeper({ orders, mailroom, sender, paypal }), 30_000);
      server.httpServer?.once("close", () => clearInterval(sweeping));
      const app = createShopApp({
        mode: keys ? "test" : "fake",
        origins: [origin, `http://localhost:${port}`],
        storeId: keys?.storeId ?? FAKE_STORE_ID,
        channels: [
          { id: "forstart", name: "나이스페이 포스타트", blockedCards: "", kind: "nicepay" as const, key: niceKeys?.clientKey ?? "" },
          // 포스타트로 팔기로 해서, 포스타트 키가 있으면 포트원 쪽은 내지 않는다.
          ...(niceKeys ? [] : [
            { id: "inicis", name: "KG이니시스", blockedCards: "KB국민카드와 카카오뱅크 카드", kind: "portone" as const, key: keys?.channelKey ?? fakeChannelKey("inicis") },
            { id: "nice", name: "나이스정보통신", blockedCards: "KB국민카드와 NH농협카드", kind: "portone" as const, key: keys ? keys.niceChannelKey : fakeChannelKey("nice") },
          ]),
          { id: "paddle", name: "패들", blockedCards: "", kind: "paddle" as const, key: paddleKeys?.priceId ?? "" },
          { id: BANK, name: "계좌이체", blockedCards: "", kind: "bank" as const, key: BANK },
          { id: PAYPAL, name: "페이팔", blockedCards: "", kind: "paypal" as const, key: paypal ? PAYPAL : "" },
        ].filter((channel) => channel.key && process.env.SHOP_OPEN !== "none"),
        nicepay,
        paddle,
        paypal,
        account: TEST_ACCOUNT,
        lookup: keys ? createPortOneLookup(keys) : fake!.lookup,
        orders,
        mailroom,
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
        // 보내지 않은 메일의 모양을 본다.
        if (fakeMail && url.pathname.startsWith("/api/dev/mails")) return fakeMail.show(url);
        return app.fetch(request);
      });
      server.middlewares.use((req, res, next) => {
        if (!(req.url ?? "").startsWith("/api/")) return next();
        listener(req as IncomingMessage, res as ServerResponse).catch(next);
      });
      server.config.logger.info(db ? "[shop] 주문을 DB에 저장해요." : "[shop] 주문을 메모리에만 둬요. 서버를 끄면 사라져요.");
      server.config.logger.info(mailKey ? "[shop] 주문 메일을 호스팅어로 진짜 보내요." : `[shop] 주문 메일을 보내지 않아요. 내용은 ${origin}/api/dev/mails 에서 봐요.`);
      server.config.logger.info(paypal ? "[shop] 페이팔은 시험용(sandbox)으로 결제해요. 돈은 나가지 않아요." : "[shop] 페이팔 시험용 키가 없어 /en/order가 닫혀 있어요.");
      if (niceKeys) server.config.logger.info(niceKeys.secretKey ? "[shop] 포스타트 TEST 상점으로 승인까지 해요. 돈은 나가지 않아요." : "[shop] 포스타트 시크릿 키가 없어 결제창만 열고 승인은 하지 않아요.");
      if (!niceKeys) server.config.logger.info(keys ? "[shop] 포트원 테스트 채널로 결제해요. 카드에서 실제로 출금된 뒤 밤에 자동 취소돼요." : "[shop] 포트원 키가 없어 가짜 결제창으로 돌아요.");
    },
  };
}
