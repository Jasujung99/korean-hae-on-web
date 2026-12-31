// 자료 판매 API(Hono).
//
// 흐름
// 1. 화면이 상품 id와 구매자 정보를 보내면, 서버가 가격을 정해 주문을 만들고 결제창에 넣을 값을 준다.
// 2. 화면이 포트원 결제창을 연다. 결제가 끝나면 주문 번호로 /check를 부른다.
// 3. 서버가 포트원에 직접 물어 금액·통화·상점·채널이 주문과 같을 때만 '결제됨'으로 바꾼다.
// 4. 화면이 닫혀도 포트원의 결제 알림(웹훅)이 오면 같은 확인을 한다. 취소도 이 길로 들어온다.
//    포스타트(나이스페이 직접 연결)는 카드 인증 결과가 서버로 오고, 서버가 승인을 요청해야 결제가 끝난다.
//    페이팔은 구매자가 창에서 승인한 뒤 /check를 부를 때 서버가 돈을 받는다(paypal.ts).
//    계좌이체는 결제창이 없다. 원장님이 통장을 보고 주문 확인 화면(/owner/…)에서 '입금 확인'을 눌러야 결제됨이 된다.
// 5. '결제됨'인 주문만 자료를 준다. 주문한 브라우저이거나, 주문 확인 메일의 링크(1년)로 들어온 때다.
// 6. 결제됨·환불됨으로 바뀌면 메일을 보낸다(mail/mailroom.ts). 메일이 늦거나 실패해도 자료 받기는 막지 않는다.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { verify as verifyWebhook } from "@portone/server-sdk/webhook";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import type { BankAccount, GuideView, OrderView, OwnerView, PayChannel, PayMode, PayRequest, ShopView } from "../shared/api.ts";
import { readBankBuyer, readBuyer, readEmail, type Buyer, type BuyerErrors } from "../shared/buyer.ts";
import { dueFrom } from "../shared/dates.ts";
import { findPaper, findProduct, paperName, products, type Paper } from "../shared/products.ts";
import { judge, type Verdict } from "./judge.ts";
import type { Mailroom } from "./mail/mailroom.ts";
import { judgeNicePay, NiceApproveUnknown, type NicePayGateway } from "./nicepay.ts";
import { BANK, methodOf, type Order, type OrderRepo } from "./orders.ts";
import { judgePaddle, verifyPaddleWebhook, type PaddleGateway } from "./paddle.ts";
import { readPayPalEvent, settlePayPal, type PayPalGateway } from "./paypal.ts";
import type { PaymentLookup } from "./portone.ts";

export type ShopDeps = {
  mode: PayMode;
  /** 쓰기 요청을 받을 Origin들 */
  origins: string[];
  storeId: string;
  /** 첫 번째가 기본 결제사 */
  channels: ReadonlyArray<PayChannel & { key: string }>;
  lookup: PaymentLookup;
  /** 포스타트 채널이 있을 때만 */
  nicepay?: NicePayGateway;
  /** 패들 채널이 있을 때만 */
  paddle?: PaddleGateway;
  /** 페이팔 채널이 있을 때만 */
  paypal?: PayPalGateway;
  /** 입금받을 계좌. 계좌이체 채널이 있을 때만 */
  account?: BankAccount;
  orders: OrderRepo;
  /** 없으면 메일을 보내지 않고, 메일의 링크도 열리지 않는다. */
  mailroom?: Mailroom;
  /** 포트원 콘솔의 웹훅 시크릿. 없으면 결제 알림을 받지 않는다. */
  webhookSecret: string | null;
  /** 패들 알림 대상의 시크릿. 없으면 패들 알림을 받지 않는다. */
  paddleWebhookSecret?: string | null;
  /** 상품의 파일. 없으면 null */
  readFile: (productId: string, paper: Paper) => Promise<Uint8Array | ReadableStream | null>;
  /** 몇 분마다 밖에서 부르는 정리(keeper.ts). secret을 아는 곳만 부를 수 있다. */
  keep?: { secret: string; run: () => Promise<void> };
  secureCookies: boolean;
  now?: () => Date;
  log?: (message: string) => void;
};

const WEBHOOK_PATH = "/api/webhooks/portone";
const PADDLE_WEBHOOK_PATH = "/api/webhooks/paddle";
const NICEPAY_WEBHOOK_PATH = "/api/webhooks/nicepay";
/** 결제창이 카드 인증 결과를 폼으로 보내는 곳. 휴대폰에서는 나이스페이 화면에서 바로 온다. */
const NICEPAY_RETURN_PATH = "/api/nicepay/return";
const PAYPAL_WEBHOOK_PATH = "/api/webhooks/paypal";
const KEEP_PATH = "/api/keep";
const isWebhook = (path: string) => [WEBHOOK_PATH, PADDLE_WEBHOOK_PATH, NICEPAY_WEBHOOK_PATH, NICEPAY_RETURN_PATH, PAYPAL_WEBHOOK_PATH, KEEP_PATH].includes(path);
const HOUR = 60 * 60_000;
/** 장난으로 주문을 쏟아 넣어 메일 한도(하루 100통)를 다 쓰지 못하게 막는다. 하루에 같은 이메일로 넣을 수 있는 수와 전체 수 */
const DAILY = { bank: 5, paypal: 20, everyone: 200 };
/** 한 곳(IP)에서 한 시간에 넣을 수 있는 주문. 학교나 학원에서는 여럿이 한 주소를 쓴다. */
const HOURLY = 30;
const OWNER_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const hash = (value: string) => createHash("sha256").update(`shop-buyer:${value}`).digest("hex");

/** 한국 날짜 + 무작위. ASCII 40자 이하(KG이니시스 제한)이고 짐작할 수 없다. */
export function newOrderId(now: Date): string {
  const day = new Date(now.getTime() + 9 * 60 * 60_000).toISOString().slice(0, 10).replaceAll("-", "");
  return `haeon-${day}-${randomBytes(8).toString("hex")}`;
}

const view = (order: Order): OrderView => ({
  id: order.id, productId: order.productId, name: order.name, amount: order.amount, currency: order.currency, status: order.status, method: methodOf(order),
  createdAt: order.createdAt.toISOString(), paidAt: order.paidAt?.toISOString() ?? null, ...(order.captureId && order.status === "waiting" ? { pending: true } : {}),
});

/** 결제 방법마다 받는 정보가 다르다. 패들은 제 결제창에서 받는다. */
function readDetails(kind: PayChannel["kind"], body: Record<string, unknown>): { buyer: Buyer | null; payer?: string; errors: BuyerErrors } {
  if (kind === "paddle") return { buyer: null, errors: {} };
  if (kind === "bank") return readBankBuyer(body);
  if (kind !== "paypal") return readBuyer(body);
  const email = readEmail(body.email);
  return email ? { buyer: { name: "", email }, errors: {} } : { buyer: null, errors: { email: "Please check your email address." } };
}

export function createShopApp(deps: ShopDeps) {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((message: string) => console.warn(`[shop] ${message}`));
  const cookieName = deps.secureCookies ? "__Host-shop_buyer" : "shop_buyer";
  /** 한 곳에서 최근 한 시간에 주문한 때. 접속 주소(IP)는 되돌릴 수 없는 값으로 바꿔 메모리에만 두고, 어디에도 저장하지 않는다. */
  const visits = new Map<string, number[]>();
  const salt = randomBytes(16);
  const app = new Hono();

  app.use("/api/*", async (c, next) => {
    // 결제 알림과 카드 인증 결과는 결제사가 보낸다. Origin 대신 서명을 확인한다.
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

  /** 결제사에 물어 주문 상태를 맞춘다. 화면의 확인과 결제 알림이 함께 쓴다. take: 페이팔에서 승인한 결제를 지금 받는다. */
  async function settle(c: Context, order: Order, take = false): Promise<Order> {
    if (order.channelKey === BANK) return order; // 물어볼 곳이 없다. 원장님이 확인한다.
    if (order.paypalId) {
      if (!deps.paypal) throw new Error("페이팔 설정이 없음");
      return apply(c, order, await settlePayPal(order, { paypal: deps.paypal, orders: deps.orders }, take));
    }
    if (order.paddleId && !deps.paddle) throw new Error("패들 설정이 없음");
    const verdict = order.paddleId && deps.paddle
      ? judgePaddle(order, await deps.paddle.find(order.paddleId), deps.paddle.priceId)
      : isNicePay(order)
        ? judgeNicePay(order, await deps.nicepay!.find(order))
        : judge(order, await deps.lookup(order.id), deps);
    return apply(c, order, verdict);
  }
  const isNicePay = (order: Order) => Boolean(deps.nicepay) && order.channelKey === deps.nicepay!.clientKey;

  async function apply(c: Context, order: Order, verdict: Verdict): Promise<Order> {
    if (verdict.problems.length) log(`${order.id} 결제가 주문과 다름: ${verdict.problems.join(", ")}`);
    if (verdict.status === order.status || verdict.status === "waiting") return order;
    const status = await deps.orders.advance(order.id, verdict.status);
    if (deps.mailroom) later(c, deps.mailroom.deliverFor(order.id));
    return { ...order, status, ...(status === "paid" && !order.paidAt ? { paidAt: now() } : {}) };
  }

  /** 화면과 결제 알림을 기다리게 하지 않고 이어서 한다. Workers에서는 waitUntil에 맡겨야 끝까지 돈다. */
  function later(c: Context, work: Promise<void>) {
    const safe = work.catch((error) => log(`이어서 하던 일 실패: ${error instanceof Error ? error.message : "unknown"}`));
    try {
      c.executionCtx.waitUntil(safe);
    } catch {
      // Node에는 executionCtx가 없다. 서버가 계속 떠 있어 그대로 끝까지 돈다.
    }
  }

  /** 이 브라우저가 만든 주문만 찾는다. 남의 주문은 없는 주문과 똑같이 답한다. */
  async function ownOrder(c: Context): Promise<Order | null> {
    const owner = getCookie(c, cookieName) ?? "";
    if (!OWNER_PATTERN.test(owner)) return null;
    const order = await deps.orders.find(c.req.param("id") ?? "");
    return order && order.ownerHash === hash(owner) ? order : null;
  }

  /** 주문을 너무 많이 넣었으면 그 까닭 */
  async function tooMany(c: Context, kind: "bank" | "paypal", email: string): Promise<"too_many" | "busy" | null> {
    const at = now().getTime();
    const address = c.req.header("cf-connecting-ip");
    if (address) {
      const from = createHash("sha256").update(salt).update(address).digest("base64");
      if (visits.size > 5000) visits.clear();
      const recent = (visits.get(from) ?? []).filter((time) => at - time < HOUR);
      if (recent.length >= HOURLY) return "too_many";
      visits.set(from, [...recent, at]);
    }
    const { mine, everyone } = await deps.orders.recent(email, new Date(at - 24 * HOUR));
    if (mine >= DAILY[kind]) return "too_many";
    if (everyone < DAILY.everyone) return null;
    log("하루 주문 한도를 넘어 새 주문을 받지 않음");
    return "busy";
  }

  app.get("/api/shop", (c) => c.json({
    mode: deps.mode, products, channels: deps.channels.map(({ id, name, blockedCards, kind }) => ({ id, name, blockedCards, kind })),
    ...(deps.paypal && deps.channels.some((item) => item.kind === "paypal") ? { paypal: { clientId: deps.paypal.clientId, sandbox: deps.paypal.sandbox } } : {}),
  } satisfies ShopView));

  app.post("/api/orders", async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return c.json({ error: "bad_json" }, 400);
    const product = findProduct(body.productId);
    if (!product) return c.json({ error: "no_product" }, 404);
    const channel = body.channel === undefined ? deps.channels[0] : deps.channels.find((item) => item.id === body.channel);
    if (!channel) return c.json({ error: "no_channel" }, 400);
    const { kind } = channel;
    const { buyer, payer, errors } = readDetails(kind, body);
    if (Object.keys(errors).length) return c.json({ error: "bad_buyer", fields: errors }, 400);
    if (kind === "bank" || kind === "paypal") {
      const reason = await tooMany(c, kind, buyer!.email);
      if (reason) return c.json({ error: reason }, reason === "busy" ? 503 : 429);
    }
    const paddle = kind === "paddle" ? deps.paddle : undefined;
    const usd = kind === "paddle" || kind === "paypal";

    let owner = getCookie(c, cookieName) ?? "";
    if (!OWNER_PATTERN.test(owner)) owner = randomBytes(32).toString("base64url");
    // 휴대폰 결제는 다른 사이트에 다녀오므로 Strict가 아니라 Lax여야 돌아왔을 때 주문을 찾는다.
    setCookie(c, cookieName, owner, { httpOnly: true, sameSite: "Lax", secure: deps.secureCookies, path: "/", maxAge: 30 * 24 * 60 * 60 });

    const createdAt = now();
    const order: Order = {
      id: newOrderId(createdAt), productId: product.id, name: product.name, amount: usd ? product.usdCents : product.price, currency: usd ? "USD" : "KRW", channelKey: channel.key,
      buyer, ...(kind === "bank" ? { payer: payer!, dueAt: dueFrom(createdAt) } : {}), ownerHash: hash(owner), status: "waiting", createdAt,
    };
    if (kind === "bank") {
      await deps.orders.add(order);
      if (deps.mailroom) later(c, deps.mailroom.deliverFor(order.id));
      return c.json({ order: view(order), pay: { kind: "bank", paymentId: order.id } satisfies PayRequest }, 201);
    }
    if (kind === "paypal") {
      try {
        order.paypalId = await deps.paypal!.create(order, product.nameEn);
      } catch (error) {
        log(`${order.id} ${error instanceof Error ? error.message : "페이팔 주문 실패"}`);
        return c.json({ error: "pay_failed" }, 502);
      }
      await deps.orders.add(order);
      return c.json({ order: view(order), pay: { kind: "paypal", paymentId: order.id, paypalId: order.paypalId } satisfies PayRequest }, 201);
    }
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
    const customer = { fullName: buyer!.name, email: buyer!.email };
    if (channel.kind === "nicepay") {
      // Origin은 위에서 우리 주소인지 확인했다.
      const returnUrl = `${c.req.header("origin")}${NICEPAY_RETURN_PATH}`;
      return c.json({ order: view(order), pay: { kind: "nicepay", clientKey: channel.key, paymentId: order.id, orderName: order.name, totalAmount: order.amount, returnUrl, customer } satisfies PayRequest }, 201);
    }
    const pay: PayRequest = {
      kind: "portone",
      storeId: deps.storeId,
      channelKey: channel.key,
      paymentId: order.id,
      orderName: order.name,
      totalAmount: order.amount,
      customer,
    };
    return c.json({ order: view(order), pay }, 201);
  });

  // 입금 안내 화면. 계좌번호는 주문한 브라우저에만 보여 준다.
  app.get("/api/orders/:id", async (c) => {
    const order = await ownOrder(c);
    if (!order) return c.json({ error: "no_order" }, 404);
    const guide: GuideView | undefined = order.channelKey === BANK && order.status === "waiting" && deps.account
      ? { ...deps.account, payer: order.payer!, email: order.buyer!.email, dueAt: order.dueAt!.toISOString() }
      : undefined;
    return c.json({ order: view(order), ...(guide ? { guide } : {}) });
  });

  app.post("/api/orders/:id/check", async (c) => {
    const order = await ownOrder(c);
    if (!order) return c.json({ error: "no_order" }, 404);
    try {
      return c.json({ order: view(await settle(c, order, true)) });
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
      await settle(c, order);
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
      if (order?.paddleId === id) await settle(c, order);
    } catch (error) {
      log(`${id} 패들 알림 처리 실패: ${error instanceof Error ? error.message : "조회 실패"}`);
      return c.json({ error: "try_again" }, 503); // 패들이 다시 보낸다.
    }
    return c.json({ ok: true });
  });

  // 페이팔의 결제 완료·보류 해제·환불 알림. 어느 주문인지만 알아내 페이팔에 다시 묻는다.
  app.post(PAYPAL_WEBHOOK_PATH, async (c) => {
    if (!deps.paypal) return c.json({ error: "no_webhook" }, 503);
    const { orderId, numbers } = readPayPalEvent(await c.req.text());
    try {
      let order = orderId ? await deps.orders.find(orderId) : null;
      for (const number of numbers) order ??= await deps.orders.findByPayPal(number);
      if (order?.paypalId) await settle(c, order);
    } catch (error) {
      log(`페이팔 알림 처리 실패: ${error instanceof Error ? error.message : "조회 실패"}`);
      return c.json({ error: "try_again" }, 503); // 페이팔이 다시 보낸다.
    }
    return c.json({ ok: true });
  });

  // 포스타트 결제창의 카드 인증 결과. 서명과 금액이 주문과 맞을 때만 승인을 요청하고, 결과 화면으로 보낸다.
  app.post(NICEPAY_RETURN_PATH, async (c) => {
    const nicepay = deps.nicepay;
    const form = new URLSearchParams(await c.req.text());
    const field = (name: string) => form.get(name) ?? "";
    const order = nicepay ? await deps.orders.find(field("orderId")) : null;
    if (!nicepay || !order || !isNicePay(order)) return c.redirect("/checkout", 303);
    const done = (message?: string) => c.redirect(`/done?${new URLSearchParams({ paymentId: order.id, ...(message ? { code: "nicepay", message } : {}) })}`, 303);

    if (field("authResultCode") !== "0000") return done(field("authResultMsg").slice(0, 200) || "결제를 마치지 않았어요.");
    // 새로 고침으로 같은 결과가 또 오면 다시 승인하지 않는다.
    if (order.status !== "waiting" && order.status !== "failed") return done();
    if (!nicepay.canApprove) return done("카드 인증까지 끝났어요. 시크릿 키가 없어 승인은 하지 않았고, 결제되지 않았어요.");
    const tid = field("tid");
    const amount = field("amount");
    if (!tid || field("clientId") !== nicepay.clientKey || amount !== String(order.amount) || !nicepay.isAuthentic({ authToken: field("authToken"), amount, signature: field("signature") })) {
      log(`${order.id} 카드 인증 결과가 주문과 다르거나 서명이 틀림`);
      return done("카드 인증 결과를 확인하지 못해 결제하지 않았어요. 다시 결제해 주세요.");
    }
    try {
      const payment = await nicepay.approve(tid, order.amount);
      if (payment.resultCode === "0000") {
        await apply(c, order, judgeNicePay(order, payment));
        return done();
      }
      log(`${order.id} 승인 거절: ${payment.resultCode}`);
      return done(payment.resultMsg?.slice(0, 200) || "카드사가 결제를 승인하지 않았어요.");
    } catch (error) {
      log(`${order.id} ${error instanceof Error ? error.message : "승인 실패"}`);
      if (!(error instanceof NiceApproveUnknown)) return done(); // 승인은 됐는데 저장하지 못함. 결과 화면이 다시 묻는다.
    }
    // 승인됐는지 모르면 되돌린다. 돈만 나가고 자료를 못 받는 일을 막는다.
    try {
      await nicepay.netCancel(order.id);
      return done("카드사의 답이 늦어 결제를 취소했어요. 다시 결제해 주세요.");
    } catch (error) {
      log(`${order.id} 망취소 실패, 직접 확인 필요: ${error instanceof Error ? error.message : "unknown"}`);
      return done();
    }
  });

  // 포스타트의 승인·취소 알림. 여기서도 주문 번호만 꺼내 다시 묻는다. 본문이 OK여야 받은 것으로 친다.
  app.post(NICEPAY_WEBHOOK_PATH, async (c) => {
    if (!deps.nicepay?.canApprove) return c.json({ error: "no_webhook" }, 503);
    const event = deps.nicepay.readWebhook(await c.req.text());
    if (!event) {
      log("포스타트 알림을 받지 않음: 서명 확인 실패");
      return c.json({ error: "bad_signature" }, 401);
    }
    const order = typeof event.orderId === "string" ? await deps.orders.find(event.orderId) : null;
    try {
      if (order && isNicePay(order)) await settle(c, order);
    } catch (error) {
      log(`${order!.id} 포스타트 알림 처리 실패: ${error instanceof Error ? error.message : "조회 실패"}`);
      return c.json({ error: "try_again" }, 503);
    }
    return c.html("OK");
  });

  app.get("/api/orders/:id/file", async (c) => {
    const order = await ownOrder(c);
    return order ? sendFile(c, order) : c.json({ error: "no_order" }, 404);
  });

  // 입금 안내 메일이나 주문 확인 메일의 상태. 결제사에는 묻지 않는다.
  app.get("/api/orders/:id/mail", async (c) => {
    const order = await ownOrder(c);
    return order ? c.json({ mail: (await deps.mailroom?.view(order)) ?? null }) : c.json({ error: "no_order" }, 404);
  });

  app.post("/api/orders/:id/mail", async (c) => {
    const order = await ownOrder(c);
    if (!order) return c.json({ error: "no_order" }, 404);
    if (order.status !== "paid" || !deps.mailroom) return c.json({ error: "no_mail" }, 409);
    const result = await deps.mailroom.resend(order);
    if (result !== "sent") return c.json({ error: result === "wait" ? "mail_wait" : "no_mail" }, result === "wait" ? 429 : 409);
    return c.json({ mail: await deps.mailroom.view(order) });
  });

  // 주문 확인 메일의 링크. 쿠키가 없는 다른 기기에서도 1년 동안 열린다.
  app.get("/api/files/:token", async (c) => {
    const order = (await deps.mailroom?.openLink(c.req.param("token"))) ?? null;
    if (!order) return c.json({ error: "no_link" }, 404);
    return order === "expired" ? c.json({ error: "expired" }, 410) : c.json({ order: view(order) });
  });
  app.get("/api/files/:token/file", async (c) => {
    const order = (await deps.mailroom?.openLink(c.req.param("token"))) ?? null;
    if (!order) return c.json({ error: "no_link" }, 404);
    return order === "expired" ? c.json({ error: "expired" }, 410) : sendFile(c, order);
  });

  // 원장님의 주문 확인 화면. 새 주문 알림에 든 링크로만 열린다. 여는 것(GET)만으로는 아무것도 바뀌지 않는다.
  async function ownerView(order: Order): Promise<OwnerView> {
    return {
      ...view(order), payer: order.payer ?? "", buyer: order.buyer?.name ?? "", email: order.buyer?.email ?? "",
      dueAt: order.dueAt?.toISOString() ?? "", downloadedAt: order.downloadedAt?.toISOString() ?? null, mail: await deps.mailroom!.sentTo(order),
    };
  }
  app.get("/api/owner/:token", async (c) => {
    const order = (await deps.mailroom?.openOwner(c.req.param("token"))) ?? null;
    return order ? c.json({ order: await ownerView(order) }) : c.json({ error: "no_link" }, 404);
  });
  app.post("/api/owner/:token", async (c) => {
    const order = (await deps.mailroom?.openOwner(c.req.param("token"))) ?? null;
    if (!order || order.channelKey !== BANK) return c.json({ error: "no_link" }, 404);
    const { action } = ((await c.req.json().catch(() => null)) ?? {}) as { action?: unknown };
    // 같은 단추를 두 번 눌러도 상태는 한 번만 바뀌고 메일도 한 통만 간다. 기한이 지난 주문도 입금 확인이 된다.
    if (action === "paid") await deps.orders.advance(order.id, "paid");
    else if (action === "refunded" && (order.status === "paid" || order.status === "cancelled")) await deps.orders.advance(order.id, "cancelled");
    else if (action === "resend" && order.status === "paid") {
      if ((await deps.mailroom!.resend(order)) !== "sent") return c.json({ error: "mail_wait" }, 429);
    } else return c.json({ error: "bad_action" }, 400);
    // 메일이 나갔는지 화면에 바로 보이도록 기다린다. 못 보내도 상태는 이미 바뀌었고 나중에 저절로 다시 보낸다.
    await deps.mailroom!.deliverFor(order.id).catch((error) => log(`${order.id} 메일 처리 실패: ${error instanceof Error ? error.message : "unknown"}`));
    return c.json({ order: await ownerView((await deps.orders.find(order.id))!) });
  });

  app.post(KEEP_PATH, async (c) => {
    const digest = (value: string) => createHash("sha256").update(value).digest();
    if (!deps.keep || !timingSafeEqual(digest(c.req.header("authorization") ?? ""), digest(`Bearer ${deps.keep.secret}`))) return c.json({ error: "not_found" }, 404);
    await deps.keep.run();
    return c.json({ ok: true });
  });

  async function sendFile(c: Context, order: Order) {
    if (order.status !== "paid") return c.json({ error: "not_paid" }, 402);
    const paper = findPaper(c.req.query("paper") ?? "a4");
    if (!paper) return c.json({ error: "no_paper" }, 400);
    const file = await deps.readFile(order.productId, paper);
    if (!file) {
      log(`${order.id} 파일 없음: ${order.productId}`);
      return c.json({ error: "no_file" }, 500);
    }
    // 단순 변심 환불은 받기 시작하기 전까지만 된다.
    if (!order.downloadedAt && c.req.method === "GET") later(c, deps.orders.note(order.id, { downloadedAt: now() }));
    c.header("Content-Type", "application/pdf");
    c.header("Content-Disposition", `attachment; filename="haeon-${order.productId}-${paper}.pdf"; filename*=UTF-8''${encodeURIComponent(`${order.name}-${paperName[paper]}.pdf`)}`);
    return c.body(file as Uint8Array<ArrayBuffer> | ReadableStream);
  }

  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));
  return app;
}
