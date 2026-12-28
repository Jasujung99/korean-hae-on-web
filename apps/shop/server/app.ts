// 자료 판매 API(Hono).
//
// 흐름
// 1. 화면이 상품 id와 구매자 정보를 보내면, 서버가 가격을 정해 주문을 만들고 결제창에 넣을 값을 준다.
// 2. 화면이 포트원 결제창을 연다. 결제가 끝나면 주문 번호로 /check를 부른다.
// 3. 서버가 포트원에 직접 물어 금액·통화·상점·채널이 주문과 같을 때만 '결제됨'으로 바꾼다.
// 4. 화면이 닫혀도 포트원의 결제 알림(웹훅)이 오면 같은 확인을 한다. 취소도 이 길로 들어온다.
// 5. '결제됨'인 주문만, 주문한 브라우저에만 자료를 준다.
import { createHash, randomBytes } from "node:crypto";
import { verify as verifyWebhook } from "@portone/server-sdk/webhook";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import type { OrderView, PayChannel, PayMode, PayRequest, ShopView } from "../shared/api.ts";
import { readBuyer } from "../shared/buyer.ts";
import { findPaper, findProduct, paperName, products, type Paper } from "../shared/products.ts";
import { judge } from "./judge.ts";
import type { Order, OrderRepo } from "./orders.ts";
import { judgePaddle, verifyPaddleWebhook, type PaddleGateway } from "./paddle.ts";
import type { PaymentLookup } from "./portone.ts";

export type ShopDeps = {
  mode: PayMode;
  /** 쓰기 요청을 받을 Origin들 */
  origins: string[];
  storeId: string;
  /** 첫 번째가 기본 결제사 */
  channels: ReadonlyArray<PayChannel & { key: string }>;
  lookup: PaymentLookup;
  /** 패들 채널이 있을 때만 */
  paddle?: PaddleGateway;
  orders: OrderRepo;
  /** 포트원 콘솔의 웹훅 시크릿. 없으면 결제 알림을 받지 않는다. */
  webhookSecret: string | null;
  /** 패들 알림 대상의 시크릿. 없으면 패들 알림을 받지 않는다. */
  paddleWebhookSecret?: string | null;
  /** 상품의 파일. 없으면 null */
  readFile: (productId: string, paper: Paper) => Promise<Uint8Array | null>;
  secureCookies: boolean;
  /** 접속한 나라(두 글자). 주지 않으면 Cloudflare가 알려 준 값을 쓴다. */
  countryOf?: (request: Request) => string | null | undefined;
  now?: () => Date;
  log?: (message: string) => void;
};

const WEBHOOK_PATH = "/api/webhooks/portone";
const PADDLE_WEBHOOK_PATH = "/api/webhooks/paddle";
const isWebhook = (path: string) => path === WEBHOOK_PATH || path === PADDLE_WEBHOOK_PATH;
const OWNER_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const hash = (value: string) => createHash("sha256").update(`shop-buyer:${value}`).digest("hex");

/** 한국 날짜 + 무작위. ASCII 40자 이하(KG이니시스 제한)이고 짐작할 수 없다. */
export function newOrderId(now: Date): string {
  const day = new Date(now.getTime() + 9 * 60 * 60_000).toISOString().slice(0, 10).replaceAll("-", "");
  return `haeon-${day}-${randomBytes(8).toString("hex")}`;
}

const view = (order: Order): OrderView => ({ id: order.id, productId: order.productId, name: order.name, amount: order.amount, currency: order.currency, status: order.status, createdAt: order.createdAt.toISOString() });

/** Cloudflare가 요청에 붙이는 값이라 방문자가 바꿀 수 없다. https://developers.cloudflare.com/workers/runtime-apis/request/ */
const cloudflareCountry = (request: Request) => (request as Request & { cf?: { country?: string | null } }).cf?.country;

export function createShopApp(deps: ShopDeps) {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((message: string) => console.warn(`[shop] ${message}`));
  const countryOf = deps.countryOf ?? cloudflareCountry;
  const cookieName = deps.secureCookies ? "__Host-shop_buyer" : "shop_buyer";
  const app = new Hono();

  app.use("/api/*", async (c, next) => {
    // 결제 알림은 브라우저가 아니라 결제사 서버가 보낸다. Origin 대신 서명을 확인한다.
    if (c.req.method !== "GET" && c.req.method !== "HEAD" && !isWebhook(c.req.path)) {
      if (!deps.origins.includes(c.req.header("origin") ?? "")) return c.json({ error: "bad_origin" }, 403);
      if (!(c.req.header("content-type") ?? "").startsWith("application/json")) return c.json({ error: "json_only" }, 415);
    }
    await next();
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Robots-Tag", "noindex, nofollow");
  });
  const tooLarge = (c: Context) => c.json({ error: "too_large" }, 413);
  const small = bodyLimit({ maxSize: 4096, onError: tooLarge });
  const forWebhook = bodyLimit({ maxSize: 64 * 1024, onError: tooLarge });
  app.use("/api/*", (c, next) => (isWebhook(c.req.path) ? forWebhook : small)(c, next));
  app.onError((error, c) => {
    log(error instanceof Error ? error.message : "알 수 없는 오류");
    return c.json({ error: "server" }, 500);
  });

  /** 결제사에 물어 주문 상태를 맞춘다. 화면의 확인과 결제 알림이 함께 쓴다. */
  async function settle(order: Order): Promise<Order> {
    if (order.paddleId && !deps.paddle) throw new Error("패들 설정이 없음");
    const verdict = order.paddleId && deps.paddle ? judgePaddle(order, await deps.paddle.find(order.paddleId), deps.paddle.priceId) : judge(order, await deps.lookup(order.id), deps);
    if (verdict.problems.length) log(`${order.id} 결제가 주문과 다름: ${verdict.problems.join(", ")}`);
    if (verdict.status === order.status || verdict.status === "waiting") return order;
    return { ...order, status: await deps.orders.advance(order.id, verdict.status) };
  }

  /** 이 브라우저가 만든 주문만 찾는다. 남의 주문은 없는 주문과 똑같이 답한다. */
  async function ownOrder(c: Context): Promise<Order | null> {
    const owner = getCookie(c, cookieName) ?? "";
    if (!OWNER_PATTERN.test(owner)) return null;
    const order = await deps.orders.find(c.req.param("id") ?? "");
    return order && order.ownerHash === hash(owner) ? order : null;
  }

  app.get("/api/shop", (c) => c.json({ mode: deps.mode, products, channels: deps.channels.map(({ id, name, blockedCards, kind }) => ({ id, name, blockedCards, kind })), place: countryOf(c.req.raw) === "KR" ? "korea" : "abroad" } satisfies ShopView));

  app.post("/api/orders", async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return c.json({ error: "bad_json" }, 400);
    const product = findProduct(body.productId);
    if (!product) return c.json({ error: "no_product" }, 404);
    const channel = body.channel === undefined ? deps.channels[0] : deps.channels.find((item) => item.id === body.channel);
    if (!channel) return c.json({ error: "no_channel" }, 400);
    const { buyer, errors } = readBuyer(body);
    const paddle = channel.kind === "paddle" ? deps.paddle : undefined;
    if (!paddle && Object.keys(errors).length) return c.json({ error: "bad_buyer", fields: errors }, 400);

    let owner = getCookie(c, cookieName) ?? "";
    if (!OWNER_PATTERN.test(owner)) owner = randomBytes(32).toString("base64url");
    // 휴대폰 결제는 다른 사이트에 다녀오므로 Strict가 아니라 Lax여야 돌아왔을 때 주문을 찾는다.
    setCookie(c, cookieName, owner, { httpOnly: true, sameSite: "Lax", secure: deps.secureCookies, path: "/", maxAge: 30 * 24 * 60 * 60 });

    const createdAt = now();
    const order: Order = { id: newOrderId(createdAt), productId: product.id, name: product.name, amount: paddle ? product.usdCents : product.price, currency: paddle ? "USD" : "KRW", channelKey: channel.key, buyer: paddle ? null : buyer, ownerHash: hash(owner), status: "waiting", createdAt };
    if (paddle) {
      try {
        const made = await paddle.create(order.id);
        const { unit_price: price, tax_mode: taxMode } = made.items?.[0]?.price ?? {};
        // 패들에 등록한 가격이 화면에 보여 준 가격과 다르거나 세금이 따로 붙으면 결제창을 열지 않는다.
        if (price?.amount !== String(product.usdCents) || price.currency_code !== "USD") throw new Error(`패들 가격이 다름: ${price?.amount} ${price?.currency_code}`);
        if (taxMode !== "internal") throw new Error(`패들 가격에 세금이 포함되지 않음: ${taxMode}`);
        order.paddleId = made.id!;
      } catch (error) {
        log(`${order.id} ${error instanceof Error ? error.message : "패들 거래 실패"}`);
        return c.json({ error: "pay_failed" }, 502);
      }
      await deps.orders.add(order);
      return c.json({ order: view(order), pay: { kind: "paddle", paymentId: order.id, transactionId: order.paddleId, clientToken: paddle.clientToken } satisfies PayRequest }, 201);
    }
    await deps.orders.add(order);
    const pay: PayRequest = {
      kind: "portone",
      storeId: deps.storeId,
      channelKey: channel.key,
      paymentId: order.id,
      orderName: order.name,
      totalAmount: order.amount,
      customer: { fullName: buyer.name, phoneNumber: buyer.phone, email: buyer.email },
    };
    return c.json({ order: view(order), pay }, 201);
  });

  app.post("/api/orders/:id/check", async (c) => {
    const order = await ownOrder(c);
    if (!order) return c.json({ error: "no_order" }, 404);
    try {
      return c.json({ order: view(await settle(order)) });
    } catch (error) {
      log(`${order.id} ${error instanceof Error ? error.message : "조회 실패"}`);
      return c.json({ error: "lookup_failed" }, 502);
    }
  });

  app.post(WEBHOOK_PATH, async (c) => {
    if (!deps.webhookSecret) return c.json({ error: "no_webhook" }, 503);
    let event: { type?: unknown; data?: { paymentId?: unknown } };
    try {
      event = (await verifyWebhook(deps.webhookSecret, await c.req.text(), c.req.header())) as typeof event;
    } catch (error) {
      log(`결제 알림을 받지 않음: ${error instanceof Error ? error.message : "확인 실패"}`);
      return c.json({ error: "bad_signature" }, 401);
    }
    // 알림에 적힌 결과는 쓰지 않고 주문 번호만 꺼내 포트원에 다시 묻는다.
    // 우리 주문이 아니거나 다른 종류의 알림이면 200으로 답해 다시 보내지 않게 한다.
    const id = event.data?.paymentId;
    const order = typeof id === "string" ? await deps.orders.find(id) : null;
    if (!order) return c.json({ ok: true });
    try {
      await settle(order);
    } catch (error) {
      log(`${order.id} 결제 알림 처리 실패: ${error instanceof Error ? error.message : "조회 실패"}`);
      return c.json({ error: "try_again" }, 503); // 포트원이 다시 보낸다.
    }
    return c.json({ ok: true });
  });

  // 패들의 결제 완료·환불·카드사 분쟁 알림. 여기서도 거래 번호만 꺼내 패들에 다시 묻는다.
  app.post(PADDLE_WEBHOOK_PATH, async (c) => {
    if (!deps.paddleWebhookSecret || !deps.paddle) return c.json({ error: "no_webhook" }, 503);
    const event = verifyPaddleWebhook(deps.paddleWebhookSecret, await c.req.text(), c.req.header("paddle-signature"));
    if (!event) {
      log("패들 알림을 받지 않음: 서명 확인 실패");
      return c.json({ error: "bad_signature" }, 401);
    }
    const type = String(event.event_type ?? "");
    const id = type.startsWith("transaction.") ? event.data?.id : type.startsWith("adjustment.") ? event.data?.transaction_id : null;
    if (typeof id !== "string") return c.json({ ok: true });
    try {
      // 환불 알림에는 우리 주문 번호가 없어 거래에서 찾는다.
      const orderId = (await deps.paddle.find(id))?.custom_data?.order_id;
      const order = typeof orderId === "string" ? await deps.orders.find(orderId) : null;
      // 주문 번호는 남이 적어 넣을 수도 있으므로, 우리가 만든 거래일 때만 처리한다.
      if (order?.paddleId === id) await settle(order);
    } catch (error) {
      log(`${id} 패들 알림 처리 실패: ${error instanceof Error ? error.message : "조회 실패"}`);
      return c.json({ error: "try_again" }, 503); // 패들이 다시 보낸다.
    }
    return c.json({ ok: true });
  });

  app.get("/api/orders/:id/file", async (c) => {
    const order = await ownOrder(c);
    if (!order) return c.json({ error: "no_order" }, 404);
    if (order.status !== "paid") return c.json({ error: "not_paid" }, 402);
    const paper = findPaper(c.req.query("paper") ?? "a4");
    if (!paper) return c.json({ error: "no_paper" }, 400);
    const file = await deps.readFile(order.productId, paper);
    if (!file) {
      log(`${order.id} 파일 없음: ${order.productId}`);
      return c.json({ error: "no_file" }, 500);
    }
    c.header("Content-Type", "application/pdf");
    c.header("Content-Disposition", `attachment; filename="haeon-${order.productId}-${paper}.pdf"; filename*=UTF-8''${encodeURIComponent(`${order.name}-${paperName[paper]}.pdf`)}`);
    return c.body(file as Uint8Array<ArrayBuffer>);
  });

  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));
  return app;
}
