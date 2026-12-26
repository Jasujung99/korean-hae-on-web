// 자료 판매 API(Hono).
//
// 흐름
// 1. 화면이 상품 id와 구매자 정보를 보내면, 서버가 가격을 정해 주문을 만들고 결제창에 넣을 값을 준다.
// 2. 화면이 포트원 결제창을 연다. 결제가 끝나면 주문 번호로 /check를 부른다.
// 3. 서버가 포트원에 직접 물어 금액·통화·상점·채널이 주문과 같을 때만 '결제됨'으로 바꾼다.
// 4. '결제됨'인 주문만, 주문한 브라우저에만 자료를 준다.
import { createHash, randomBytes } from "node:crypto";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie, setCookie } from "hono/cookie";
import type { OrderView, PayChannel, PayMode, PayRequest, ShopView } from "../shared/api.ts";
import { readBuyer } from "../shared/buyer.ts";
import { findProduct, products } from "../shared/products.ts";
import { judge } from "./judge.ts";
import type { Order, OrderRepo } from "./orders.ts";
import { judgePaddle, type PaddleGateway } from "./paddle.ts";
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
  /** 상품의 파일. 없으면 null */
  readFile: (productId: string) => Promise<Uint8Array | null>;
  secureCookies: boolean;
  now?: () => Date;
  log?: (message: string) => void;
};

const OWNER_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const hash = (value: string) => createHash("sha256").update(`shop-buyer:${value}`).digest("hex");

/** 한국 날짜 + 무작위. ASCII 40자 이하(KG이니시스 제한)이고 짐작할 수 없다. */
export function newOrderId(now: Date): string {
  const day = new Date(now.getTime() + 9 * 60 * 60_000).toISOString().slice(0, 10).replaceAll("-", "");
  return `haeon-${day}-${randomBytes(8).toString("hex")}`;
}

const view = (order: Order): OrderView => ({ id: order.id, productId: order.productId, name: order.name, amount: order.amount, currency: order.currency, status: order.status });

export function createShopApp(deps: ShopDeps) {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((message: string) => console.warn(`[shop] ${message}`));
  const cookieName = deps.secureCookies ? "__Host-shop_buyer" : "shop_buyer";
  const app = new Hono();

  app.use("/api/*", async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "HEAD") {
      if (!deps.origins.includes(c.req.header("origin") ?? "")) return c.json({ error: "bad_origin" }, 403);
      if (!(c.req.header("content-type") ?? "").startsWith("application/json")) return c.json({ error: "json_only" }, 415);
    }
    await next();
    c.header("Cache-Control", "no-store");
    c.header("X-Content-Type-Options", "nosniff");
    c.header("X-Robots-Tag", "noindex, nofollow");
  });
  app.use("/api/*", bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: "too_large" }, 413) }));

  /** 이 브라우저가 만든 주문만 찾는다. 남의 주문은 없는 주문과 똑같이 답한다. */
  async function ownOrder(c: Context): Promise<Order | null> {
    const owner = getCookie(c, cookieName) ?? "";
    if (!OWNER_PATTERN.test(owner)) return null;
    const order = await deps.orders.find(c.req.param("id") ?? "");
    return order && order.ownerHash === hash(owner) ? order : null;
  }

  app.get("/api/shop", (c) => c.json({ mode: deps.mode, products, channels: deps.channels.map(({ id, name, blockedCards, kind }) => ({ id, name, blockedCards, kind })) } satisfies ShopView));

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
        const price = made.items?.[0]?.price?.unit_price;
        // 패들에 등록한 가격이 화면에 보여 준 가격과 다르면 결제창을 열지 않는다.
        if (price?.amount !== String(product.usdCents) || price.currency_code !== "USD") throw new Error(`패들 가격이 다름: ${price?.amount} ${price?.currency_code}`);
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
    let verdict;
    try {
      verdict = order.paddleId && deps.paddle ? judgePaddle(order, await deps.paddle.find(order.paddleId), deps.paddle.priceId) : judge(order, await deps.lookup(order.id), deps);
    } catch (error) {
      log(`${order.id} ${error instanceof Error ? error.message : "조회 실패"}`);
      return c.json({ error: "lookup_failed" }, 502);
    }
    if (verdict.problems.length) log(`${order.id} 결제가 주문과 다름: ${verdict.problems.join(", ")}`);
    if (verdict.status !== order.status) await deps.orders.setStatus(order.id, verdict.status);
    return c.json({ order: view({ ...order, status: verdict.status }) });
  });

  app.get("/api/orders/:id/file", async (c) => {
    const order = await ownOrder(c);
    if (!order) return c.json({ error: "no_order" }, 404);
    if (order.status !== "paid") return c.json({ error: "not_paid" }, 402);
    const file = await deps.readFile(order.productId);
    if (!file) {
      log(`${order.id} 파일 없음: ${order.productId}`);
      return c.json({ error: "no_file" }, 500);
    }
    c.header("Content-Type", "application/pdf");
    c.header("Content-Disposition", `attachment; filename="haeon-${order.productId}.pdf"; filename*=UTF-8''${encodeURIComponent(`${order.name}.pdf`)}`);
    return c.body(file as Uint8Array<ArrayBuffer>);
  });

  app.all("/api/*", (c) => c.json({ error: "not_found" }, 404));
  return app;
}
