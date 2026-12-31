import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { byteLength, readBuyer } from "../shared/buyer.ts";
import { ORDER_NAME_MAX_BYTES, products } from "../shared/products.ts";
import { createShopApp, newOrderId } from "./app.ts";
import { readNicePayKeys, readPaddleKeys, readPortOneKeys } from "./config.ts";
import { createPaddleGateway, judgePaddle, verifyPaddleWebhook, type PaddleTransaction } from "./paddle.ts";
import { judge } from "./judge.ts";
import { createNicePayGateway, judgeNicePay, type NicePayment } from "./nicepay.ts";
import { createMemoryOrderRepo, type Order } from "./orders.ts";
import { createSupabaseOrderRepo } from "./supabase-orders.ts";
import { createPortOneLookup, PaymentLookupError, type PortOnePayment } from "./portone.ts";

const ORIGIN = "http://127.0.0.1:4178";
const STORE = "store-t";
const CHANNEL = "channel-key-t";
const NICE = "channel-key-n";
const WEBHOOK_SECRET = `whsec_${Buffer.from("test-webhook-secret").toString("base64")}`;
const good = { productId: "hangul-workbook", name: "김해온", email: "test@example.com" };

function setup() {
  const payments = new Map<string, PortOnePayment>();
  const state = { broken: false };
  const orders = createMemoryOrderRepo();
  const app = createShopApp({
    mode: "test",
    origins: [ORIGIN],
    storeId: STORE,
    channels: [{ id: "inicis", name: "KG", blockedCards: "", kind: "portone", key: CHANNEL }, { id: "nice", name: "나이스", blockedCards: "", kind: "portone", key: NICE }],
    lookup: async (id) => {
      if (state.broken) throw new PaymentLookupError("down");
      return payments.get(id) ?? null;
    },
    orders,
    webhookSecret: WEBHOOK_SECRET,
    readFile: async () => new TextEncoder().encode("%PDF-test"),
    secureCookies: false,
    log: () => {},
  });
  const post = (path: string, body: unknown, cookie = "", headers: Record<string, string> = {}) =>
    app.request(path, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", cookie, ...headers }, body: JSON.stringify(body) });
  async function order(input: Record<string, unknown> = good) {
    const response = await post("/api/orders", input);
    const data = (await response.json()) as { order: { id: string; amount: number }; pay: Record<string, unknown> };
    return { response, ...data, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0]! };
  }
  const paid = (id: string, over: Partial<PortOnePayment> = {}): PortOnePayment => ({ status: "PAID", id, storeId: STORE, currency: "KRW", amount: { total: 11900 }, channel: { type: "TEST", key: CHANNEL }, ...over });
  const status = async (response: Response) => ((await response.json()) as { order: { status: string } }).order.status;
  return { app, payments, state, orders, post, order, paid, status };
}

describe("주문과 결제 확인", () => {
  it("가격은 서버가 정한다", async () => {
    const { order } = setup();
    const made = await order({ ...good, amount: 1, price: 1, totalAmount: 1 });
    expect(made.response.status).toBe(201);
    expect(made.pay).toMatchObject({ totalAmount: 11900, paymentId: made.order.id, storeId: STORE, channelKey: CHANNEL, customer: { fullName: "김해온", email: "test@example.com" } });
  });

  it("포트원이 결제됐다고 해야 파일을 준다", async () => {
    const { app, payments, post, order, paid, status } = setup();
    const { order: made, cookie } = await order();
    const file = () => app.request(`/api/orders/${made.id}/file`, { headers: { cookie } });
    expect((await file()).status).toBe(402);
    expect(await status(await post(`/api/orders/${made.id}/check`, {}, cookie))).toBe("waiting");
    expect((await file()).status).toBe(402);
    payments.set(made.id, paid(made.id));
    expect(await status(await post(`/api/orders/${made.id}/check`, {}, cookie))).toBe("paid");
    const response = await file();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("%PDF-test");
  });

  it("금액이 다르면 파일을 주지 않는다", async () => {
    const { app, payments, post, order, paid, status } = setup();
    const { order: made, cookie } = await order();
    payments.set(made.id, paid(made.id, { amount: { total: 100 } }));
    expect(await status(await post(`/api/orders/${made.id}/check`, {}, cookie))).toBe("mismatch");
    expect((await app.request(`/api/orders/${made.id}/file`, { headers: { cookie } })).status).toBe(402);
  });

  it("고른 결제사로 결제된 것만 받는다", async () => {
    const { app, payments, post, order, paid, status } = setup();
    const { order: made, pay, cookie } = await order({ ...good, channel: "nice" });
    expect(pay.channelKey).toBe(NICE);
    payments.set(made.id, paid(made.id));
    expect(await status(await post(`/api/orders/${made.id}/check`, {}, cookie))).toBe("mismatch");
    const right = await order({ ...good, channel: "nice" });
    payments.set(right.order.id, paid(right.order.id, { channel: { type: "TEST", key: NICE } }));
    expect(await status(await post(`/api/orders/${right.order.id}/check`, {}, right.cookie))).toBe("paid");
    expect((await post("/api/orders", { ...good, channel: "nope" })).status).toBe(400);
    expect(await (await app.request("/api/shop")).text()).not.toContain("channel-key-");
  });

  it("취소되면 파일을 닫는다", async () => {
    const { app, payments, post, order, paid, status } = setup();
    const { order: made, cookie } = await order();
    payments.set(made.id, paid(made.id));
    await post(`/api/orders/${made.id}/check`, {}, cookie);
    payments.set(made.id, paid(made.id, { status: "CANCELLED" }));
    expect(await status(await post(`/api/orders/${made.id}/check`, {}, cookie))).toBe("cancelled");
    expect((await app.request(`/api/orders/${made.id}/file`, { headers: { cookie } })).status).toBe(402);
  });

  it("다른 브라우저는 주문을 보지도 받지도 못한다", async () => {
    const { app, payments, post, order, paid } = setup();
    const { order: made, cookie } = await order();
    const other = await order();
    payments.set(made.id, paid(made.id));
    await post(`/api/orders/${made.id}/check`, {}, cookie);
    for (const stranger of ["", other.cookie]) {
      expect((await post(`/api/orders/${made.id}/check`, {}, stranger)).status).toBe(404);
      expect((await app.request(`/api/orders/${made.id}/file`, { headers: { cookie: stranger } })).status).toBe(404);
    }
  });

  it("포트원에 묻지 못하면 상태를 바꾸지 않는다", async () => {
    const { app, payments, state, post, order, paid } = setup();
    const { order: made, cookie } = await order();
    payments.set(made.id, paid(made.id));
    await post(`/api/orders/${made.id}/check`, {}, cookie);
    state.broken = true;
    expect((await post(`/api/orders/${made.id}/check`, {}, cookie)).status).toBe(502);
    expect((await app.request(`/api/orders/${made.id}/file`, { headers: { cookie } })).status).toBe(200);
  });

  it("다른 사이트의 요청, 모르는 상품, 틀린 구매자 정보를 막는다", async () => {
    const { post } = setup();
    expect((await post("/api/orders", good, "", { origin: "https://evil.example" })).status).toBe(403);
    expect((await post("/api/orders", good, "", { "content-type": "text/plain" })).status).toBe(415);
    expect((await post("/api/orders", { ...good, productId: "nope" })).status).toBe(404);
    expect((await post("/api/orders", { ...good, email: "x" })).status).toBe(400);
    expect((await post("/api/orders", { ...good, name: "가".repeat(3000) })).status).toBe(413);
  });
});

describe("결제 알림", () => {
  function sign(body: string, secret = "test-webhook-secret", at = Math.floor(Date.now() / 1000)) {
    const signature = createHmac("sha256", secret).update(`msg-1.${at}.${body}`).digest("base64");
    return { "content-type": "application/json", "webhook-id": "msg-1", "webhook-timestamp": String(at), "webhook-signature": `v1,${signature}` };
  }
  const bodyOf = (paymentId: string, type = "Transaction.Paid") => JSON.stringify({ type, timestamp: new Date().toISOString(), data: { storeId: STORE, paymentId, transactionId: "tx" } });
  const send = (app: ReturnType<typeof createShopApp>, body: string, headers: Record<string, string> = sign(body)) => app.request("/api/webhooks/portone", { method: "POST", headers, body });

  it("화면이 닫혀도 결제와 취소를 맞춘다", async () => {
    const { app, payments, orders, order, paid } = setup();
    const { order: made, cookie } = await order();
    payments.set(made.id, paid(made.id));
    expect((await send(app, bodyOf(made.id))).status).toBe(200);
    expect((await orders.find(made.id))!.status).toBe("paid");
    expect((await app.request(`/api/orders/${made.id}/file`, { headers: { cookie } })).status).toBe(200);
    payments.set(made.id, paid(made.id, { status: "PARTIAL_CANCELLED", amount: { total: 11900, cancelled: 1000 } }));
    expect((await send(app, bodyOf(made.id, "Transaction.PartialCancelled"))).status).toBe(200);
    expect((await app.request(`/api/orders/${made.id}/file`, { headers: { cookie } })).status).toBe(200);
    payments.set(made.id, paid(made.id, { status: "CANCELLED" }));
    expect((await send(app, bodyOf(made.id, "Transaction.Cancelled"))).status).toBe(200);
    expect((await app.request(`/api/orders/${made.id}/file`, { headers: { cookie } })).status).toBe(402);
  });

  it("알림에 결제됐다고 적혀 있어도 포트원에 없으면 열지 않는다", async () => {
    const { app, orders, order } = setup();
    const { order: made } = await order();
    expect((await send(app, bodyOf(made.id))).status).toBe(200);
    expect((await orders.find(made.id))!.status).toBe("waiting");
  });

  it("서명이 틀리거나 오래됐거나 없으면 받지 않는다", async () => {
    const { app, payments, orders, order, paid } = setup();
    const { order: made } = await order();
    payments.set(made.id, paid(made.id));
    const body = bodyOf(made.id);
    for (const headers of [sign(body, "wrong"), sign(body, undefined, Math.floor(Date.now() / 1000) - 3600), sign(`${body} `), {}]) {
      expect((await send(app, body, headers)).status).toBe(401);
    }
    expect((await orders.find(made.id))!.status).toBe("waiting");
  });

  it("모르는 주문은 200, 포트원에 묻지 못하면 다시 보내게 한다", async () => {
    const { app, state, order } = setup();
    const { order: made } = await order();
    expect((await send(app, bodyOf("someone-else"))).status).toBe(200);
    expect((await send(app, JSON.stringify({ type: "BillingKey.Issued", data: {} }))).status).toBe(200);
    state.broken = true;
    expect((await send(app, bodyOf(made.id))).status).toBe(503);
  });
});

describe("주문 상태와 DB", () => {
  const sample: Order = { id: "haeon-20261226-0123456789abcdef", productId: "hangul-workbook", name: "상품", amount: 11900, channelKey: CHANNEL, currency: "KRW", buyer: { name: "김해온", email: "a@b.kr" }, ownerHash: "a".repeat(64), status: "waiting", createdAt: new Date("2026-12-26T00:00:00Z") };

  it("늦게 온 답이 결제나 취소를 되돌리지 않는다", async () => {
    const repo = createMemoryOrderRepo();
    await repo.add(sample);
    expect(await repo.advance(sample.id, "paid")).toBe("paid");
    for (const late of ["waiting", "failed", "mismatch"] as const) expect(await repo.advance(sample.id, late)).toBe("paid");
    expect(await repo.advance(sample.id, "cancelled")).toBe("cancelled");
    expect(await repo.advance(sample.id, "paid")).toBe("cancelled");
  });

  it("DB에는 앞 상태를 조건으로 붙여 보내고, 오류에 키와 구매자 정보를 남기지 않는다", async () => {
    const calls: Array<{ method: string; url: string; body: string }> = [];
    let answer = () => Response.json([]);
    const repo = createSupabaseOrderRepo({ url: "https://db.example", secretKey: "sb-secret", environment: "test" }, (async (url: string, init: RequestInit) => {
      calls.push({ method: init.method!, url, body: String(init.body ?? "") });
      return answer();
    }) as typeof fetch);
    answer = () => new Response(null, { status: 201 });
    await repo.add(sample);
    expect(JSON.parse(calls[0]!.body)).toMatchObject({ id: sample.id, environment: "test", buyer_email: "a@b.kr", status: "waiting" });
    answer = () => Response.json([{ status: "paid" }]);
    expect(await repo.advance(sample.id, "paid")).toBe("paid");
    expect(calls[1]).toMatchObject({ method: "PATCH", url: `https://db.example/rest/v1/shop_orders?id=eq.${sample.id}&environment=eq.test&status=in.(waiting,failed,expired)&select=status` });
    expect(await repo.find("x&status=eq.paid")).toBeNull();
    expect(calls).toHaveLength(2);
    answer = () => Response.json({ code: "23514", message: "김해온 a@b.kr" }, { status: 400 });
    await expect(repo.add(sample)).rejects.toThrow(/^주문 DB 오류: HTTP 400 23514$/);
  });
});

describe("결제 판정", () => {
  const order = { id: "o1", amount: 11900, channelKey: CHANNEL };
  const expected = { storeId: STORE };
  const base: PortOnePayment = { status: "PAID", id: "o1", storeId: STORE, currency: "KRW", amount: { total: 11900 }, channel: { type: "TEST", key: CHANNEL } };
  it.each<[string, Partial<PortOnePayment>, string]>([
    ["paymentId", { id: "o2" }, "paymentId"],
    ["상점", { storeId: "store-x" }, "storeId"],
    ["통화", { currency: "USD" }, "currency"],
    ["금액 없음", { amount: undefined }, "amount"],
    ["채널", { channel: { type: "TEST", key: "channel-key-x" } }, "channelKey"],
    ["실제 결제 채널", { channel: { type: "LIVE", key: CHANNEL } }, "channelType"],
  ])("%s이 다르면 mismatch", (_name, over, problem) => {
    expect(judge(order, { ...base, ...over }, expected)).toEqual({ status: "mismatch", problems: [problem] });
  });
  it.each([["READY", "waiting"], ["PAY_PENDING", "waiting"], ["SOMETHING_NEW", "waiting"], ["FAILED", "failed"], ["CANCELLED", "cancelled"]])("%s → %s", (status, result) => {
    expect(judge(order, { ...base, status }, expected).status).toBe(result);
  });
  it.each([[1000, "paid"], [11899, "paid"], [11900, "cancelled"]])("11900원 중 %d원 환불 → %s", (cancelled, result) => {
    expect(judge(order, { ...base, status: "PARTIAL_CANCELLED", amount: { total: 11900, cancelled } }, expected).status).toBe(result);
  });
  it("일부 환불된 결제도 주문과 다르면 mismatch", () => {
    expect(judge(order, { ...base, status: "PARTIAL_CANCELLED", amount: { total: 100, cancelled: 50 } }, expected)).toEqual({ status: "mismatch", problems: ["amount"] });
  });
});

describe("포트원 조회", () => {
  const lookupWith = (status: number, body: unknown, seen: { url?: string; auth?: string | null } = {}) =>
    createPortOneLookup({
      apiSecret: "s3cret",
      storeId: STORE,
      fetch: (async (url: string, init: RequestInit) => {
        seen.url = url;
        seen.auth = new Headers(init.headers).get("authorization");
        return Response.json(body, { status });
      }) as typeof fetch,
    });
  it("주소와 인증 머리글을 맞게 보낸다", async () => {
    const seen: { url?: string; auth?: string | null } = {};
    expect(await lookupWith(200, { status: "PAID" }, seen)("a/b")).toEqual({ status: "PAID" });
    expect(seen).toEqual({ url: `https://api.portone.io/payments/a%2Fb?storeId=${STORE}`, auth: "PortOne s3cret" });
  });
  it("기록이 없으면 null, 나머지 오류는 비밀값 없이 던진다", async () => {
    expect(await lookupWith(404, { type: "PAYMENT_NOT_FOUND" })("x")).toBeNull();
    await expect(lookupWith(401, { type: "UNAUTHORIZED" })("x")).rejects.toThrow(/^포트원 조회 실패: HTTP 401 UNAUTHORIZED$/);
    await expect(lookupWith(404, { type: "OTHER" })("x")).rejects.toThrow(PaymentLookupError);
  });
});

describe("KG이니시스 제한과 설정", () => {
  it("주문 번호와 상품 이름이 길이 제한 안이다", () => {
    const id = newOrderId(new Date("2026-12-24T16:00:00Z"));
    expect(id).toMatch(/^haeon-20261225-[0-9a-f]{16}$/);
    expect(id.length).toBeLessThanOrEqual(40);
    for (const product of products) expect(byteLength(product.name)).toBeLessThanOrEqual(ORDER_NAME_MAX_BYTES);
  });
  it("구매자 정보를 다듬고 거른다", () => {
    expect(readBuyer({ name: " 김  해온 ", email: " a.b@c.kr ", phone: "010-1234-5678" })).toEqual({ buyer: { name: "김 해온", email: "a.b@c.kr" }, errors: {} });
    for (const email of ["a_b@c.kr", "a-b@c-d.co.kr", "a+haeon@gmail.com"]) expect(readBuyer({ name: "김", email }).errors).toEqual({});
    for (const email of ["", "a", "a@b", "a b@c.kr", "a@b..kr", "가@c.kr", `${"a".repeat(56)}@c.kr`]) expect(Object.keys(readBuyer({ name: "김", email }).errors)).toEqual(["email"]);
    expect(Object.keys(readBuyer({ name: "가".repeat(11), email: "a@b.kr" }).errors)).toEqual(["name"]);
  });
  it("키가 없으면 null, 일부만 있으면 이름만 알려 주고 멈춘다", () => {
    expect(readPortOneKeys({})).toBeNull();
    expect(() => readPortOneKeys({ SHOP_PORTONE_API_SECRET: "s3cret" })).toThrow(/portone_store_id\.txt.*portone_channel_key\.txt/);
    expect(() => readPortOneKeys({ SHOP_PORTONE_API_SECRET: "s3cret" })).not.toThrow(/s3cret/);
  });
});

describe("앱 경계", () => {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? walk(join(dir, name)) : [join(dir, name)]));
  it("화면 코드에 비밀값 이름, 조회 주소, 브라우저 저장소가 없다", () => {
    const client = [...walk(join(root, "src")), ...walk(join(root, "shared"))].filter((path) => !path.includes(".test.")).map((path) => readFileSync(path, "utf8")).join("\n");
    expect(client).not.toMatch(/API_SECRET|apiSecret|apiKey|secretKey|pdl_|sandbox-api|api\.portone\.io|localStorage|sessionStorage|document\.cookie/);
    expect(client).not.toMatch(/from "\.\.\/server/);
  });
  it("홈페이지 배포와 섞이지 않는다", () => {
    expect(readFileSync(join(root, "../../.github/workflows/hostinger-deploy.yml"), "utf8")).toContain('- "apps/shop/**"');
  });
});

describe("금액", () => {
  it("화면이 보낸 통화와 상관없이 고른 결제사로 정한다", async () => {
    expect((await setup().order({ ...good, currency: "USD" })).order).toMatchObject({ amount: 11900, currency: "KRW" });
  });
});

describe("패들", () => {
  const PRICE = `pri_${"a".repeat(26)}`;
  const HOOK = "pdl_ntfset_test";
  const order = { id: "o1", paddleId: "txn_1" };
  const done: PaddleTransaction = { id: "txn_1", status: "completed", custom_data: { order_id: "o1" }, items: [{ quantity: 1, price: { id: PRICE } }], details: { totals: { discount: "0", total: "500" } }, adjustments: [] };

  it.each<[string, Partial<PaddleTransaction>, string]>([
    ["완료", {}, "paid"],
    ["처리 중", { status: "paid" }, "paid"],
    ["아직", { status: "draft" }, "waiting"],
    ["준비", { status: "ready" }, "waiting"],
    ["취소", { status: "canceled" }, "cancelled"],
    ["환불", { adjustments: [{ action: "refund", status: "approved", totals: { total: "500" } }] }, "cancelled"],
    ["나눠서 전액 환불", { adjustments: [{ action: "refund", status: "approved", totals: { total: "45" } }, { action: "refund", status: "approved", totals: { total: "455" } }] }, "cancelled"],
    ["세금만 환불", { adjustments: [{ action: "refund", status: "approved", totals: { total: "45" } }] }, "paid"],
    ["카드사 분쟁", { adjustments: [{ action: "chargeback", status: "approved", totals: { total: "500" } }] }, "cancelled"],
    ["환불 심사 중", { adjustments: [{ action: "refund", status: "pending_approval", totals: { total: "500" } }] }, "paid"],
    ["다른 거래", { id: "txn_2" }, "mismatch"],
    ["다른 주문", { custom_data: { order_id: "o2" } }, "mismatch"],
    ["다른 상품", { items: [{ quantity: 1, price: { id: "pri_x" } }] }, "mismatch"],
    ["상품 추가", { items: [{ quantity: 1, price: { id: PRICE } }, { quantity: 1, price: { id: PRICE } }] }, "mismatch"],
    ["할인", { details: { totals: { discount: "100" } } }, "mismatch"],
  ])("%s", (_name, over, result) => {
    expect(judgePaddle(order, { ...done, ...over }, PRICE).status).toBe(result);
  });

  function shop(amount = "1200", taxMode = "internal") {
    const calls: Array<{ url: string; auth: string | null; body: string }> = [];
    let saved: PaddleTransaction = {};
    const remote: PaddleTransaction = {};
    const paddle = createPaddleGateway({
      apiKey: "k3y", clientToken: "test_x", priceId: PRICE,
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, auth: new Headers(init.headers).get("authorization"), body: String(init.body ?? "") });
        if (init.method === "POST") saved = { ...done, status: "draft", custom_data: JSON.parse(String(init.body)).custom_data, items: [{ quantity: 1, price: { id: PRICE, tax_mode: taxMode, unit_price: { amount, currency_code: "USD" } } }] };
        else saved = { ...saved, status: "completed", ...remote };
        return Response.json({ data: saved }, { status: init.method === "POST" ? 201 : 200 });
      }) as typeof fetch,
    });
    const app = createShopApp({
      mode: "test", origins: [ORIGIN], storeId: STORE, channels: [{ id: "paddle", name: "패들", blockedCards: "", kind: "paddle", key: PRICE }],
      lookup: async () => null, paddle, paddleWebhookSecret: HOOK, webhookSecret: null, orders: createMemoryOrderRepo(), readFile: async () => new Uint8Array([1]), secureCookies: false, log: () => {},
    });
    const post = (path: string, body: unknown, cookie = "") => app.request(path, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", cookie }, body: JSON.stringify(body) });
    const hook = (event: unknown, secret = HOOK) => {
      const body = JSON.stringify(event);
      const h1 = createHmac("sha256", secret).update(`1:${body}`).digest("hex");
      return app.request("/api/webhooks/paddle", { method: "POST", headers: { "content-type": "application/json", "paddle-signature": `ts=1;h1=${h1}` }, body });
    };
    return { app, calls, post, hook, remote };
  }

  it("서버가 거래를 만들고, 완료를 확인한 뒤 파일을 준다", async () => {
    const { app, calls, post } = shop();
    const response = await post("/api/orders", { productId: "hangul-workbook", channel: "paddle" });
    expect(response.status).toBe(201);
    const data = (await response.json()) as { order: { id: string }; pay: unknown };
    expect(data.pay).toEqual({ kind: "paddle", paymentId: data.order.id, transactionId: "txn_1", clientToken: "test_x" });
    expect(calls[0]).toMatchObject({ url: "https://sandbox-api.paddle.com/transactions", auth: "Bearer k3y" });
    const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
    const file = () => app.request(`/api/orders/${data.order.id}/file`, { headers: { cookie } });
    expect((await file()).status).toBe(402);
    expect(((await (await post(`/api/orders/${data.order.id}/check`, {}, cookie)).json()) as { order: { status: string } }).order.status).toBe("paid");
    expect((await file()).status).toBe(200);
  });

  it("화면이 닫혀도 결제 알림으로 열리고, 환불 알림으로 막힌다", async () => {
    const { app, post, hook, remote } = shop();
    const response = await post("/api/orders", { productId: "hangul-workbook", channel: "paddle" });
    const { order: made } = (await response.json()) as { order: { id: string } };
    const cookie = response.headers.get("set-cookie")!.split(";")[0]!;
    const file = async () => (await app.request(`/api/orders/${made.id}/file`, { headers: { cookie } })).status;
    const completed = { event_type: "transaction.completed", data: { id: "txn_1" } };

    expect((await hook(completed, "wrong")).status).toBe(401);
    expect(await file()).toBe(402);
    expect((await hook(completed)).status).toBe(200);
    expect(await file()).toBe(200);

    // 알림 내용이 아니라 패들에 다시 물은 결과를 따른다.
    const refund = { event_type: "adjustment.updated", data: { id: "adj_1", action: "refund", status: "approved", transaction_id: "txn_1" } };
    await hook(refund);
    expect(await file()).toBe(200);
    remote.adjustments = [{ action: "refund", status: "approved", totals: { total: "500" } }];
    expect((await hook(refund)).status).toBe(200);
    expect(await file()).toBe(402);

    // 늦게 온 결제 알림이 다시 열지 않는다.
    remote.adjustments = [];
    await hook(completed);
    expect(await file()).toBe(402);
  });

  it("남이 만든 거래에 우리 주문 번호가 적혀 있어도 처리하지 않는다", async () => {
    const { post, hook, calls } = shop();
    await post("/api/orders", { productId: "hangul-workbook", channel: "paddle" });
    calls.length = 0;
    expect((await hook({ event_type: "transaction.completed", data: { id: "txn_other" } })).status).toBe(200);
    expect(calls).toHaveLength(1);
    await hook({ event_type: "customer.created", data: { id: "ctm_1" } });
    expect(calls).toHaveLength(1);
  });

  it("서명은 시크릿 교체 중에도, 원문 그대로일 때만 맞는다", () => {
    const body = '{"event_type":"x"}';
    const h1 = createHmac("sha256", HOOK).update(`5:${body}`).digest("hex");
    expect(verifyPaddleWebhook(HOOK, body, `ts=5;h1=${"0".repeat(64)};h1=${h1}`)).toEqual({ event_type: "x" });
    expect(verifyPaddleWebhook(HOOK, `${body} `, `ts=5;h1=${h1}`)).toBeNull();
    expect(verifyPaddleWebhook(HOOK, body, `ts=6;h1=${h1}`)).toBeNull();
    expect(verifyPaddleWebhook(HOOK, body, undefined)).toBeNull();
  });

  it("패들 주문을 DB에 그대로 저장하고 되읽는다", async () => {
    let row: Record<string, unknown> = {};
    const repo = createSupabaseOrderRepo({ url: "https://db.test", secretKey: "s", environment: "test" }, (async (_url: string, init: RequestInit) => {
      if (init.method !== "POST") return Response.json([row]);
      row = JSON.parse(String(init.body));
      return new Response(null, { status: 201 });
    }) as typeof fetch);
    const sample: Order = { id: "haeon-20261226-0123456789abcdef", productId: "hangul-workbook", name: "상품", amount: 500, currency: "USD", paddleId: `txn_${"a".repeat(26)}`, channelKey: PRICE, buyer: null, ownerHash: "a".repeat(64), status: "waiting", createdAt: new Date("2026-12-26T00:00:00Z") };
    await repo.add(sample);
    expect(row).toMatchObject({ currency: "USD", paddle_id: sample.paddleId, buyer_name: null, buyer_email: null });
    expect(await repo.find(sample.id)).toEqual(sample);
  });

  it("등록한 가격이 화면과 다르거나 세금이 따로 붙으면 열지 않는다", async () => {
    const order = { productId: "hangul-workbook", channel: "paddle" };
    expect((await shop("900").post("/api/orders", order)).status).toBe(502);
    expect((await shop("1200", "external").post("/api/orders", order)).status).toBe(502);
  });

  it("시험용 키만 받는다", () => {
    const keys = { SHOP_PADDLE_CLIENT_TOKEN: `test_${"a".repeat(27)}`, SHOP_PADDLE_API_KEY: "pdl_sdbx_apikey_abc", SHOP_PADDLE_PRICE_ID: PRICE };
    expect(readPaddleKeys({})).toBeNull();
    expect(readPaddleKeys(keys)?.priceId).toBe(PRICE);
    expect(() => readPaddleKeys({ ...keys, SHOP_PADDLE_API_KEY: "pdl_live_apikey_abc" })).toThrow(/paddle_api_key/);
    expect(() => readPaddleKeys({ ...keys, SHOP_PADDLE_PRICE_ID: "" })).toThrow(/paddle_price_id/);
  });
});

describe("나이스페이 포스타트", () => {
  const KEY = "S2_client";
  const SECRET = "n1ce-secret";
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");
  const answer = (over: Partial<NicePayment> = {}): NicePayment => {
    const data = { resultCode: "0000", resultMsg: "정상", tid: "tid1", status: "paid", amount: 11900, balanceAmt: 11900, currency: "KRW", ediDate: "2026-12-29T00:00:00.000Z", ...over };
    return { ...data, signature: over.signature ?? sha(`${data.tid}${data.amount}${data.ediDate}${SECRET}`) };
  };

  function shop(secretKey = SECRET) {
    const calls: Array<{ method: string; path: string; auth: string | null; body: Record<string, unknown> }> = [];
    const remote: { approve: () => Response; cancel: () => Response; find: () => Response } = {
      approve: () => Response.json({}), cancel: () => Response.json({ resultCode: "0000" }), find: () => Response.json({ resultCode: "A118" }),
    };
    const nicepay = createNicePayGateway({
      clientKey: KEY, secretKey,
      fetch: (async (url: string, init: RequestInit) => {
        const path = url.replace("https://sandbox-api.nicepay.co.kr/v1/payments/", "");
        calls.push({ method: init.method!, path, auth: new Headers(init.headers).get("authorization"), body: JSON.parse(String(init.body ?? "{}")) });
        return path === "netcancel" ? remote.cancel() : path.startsWith("find/") ? remote.find() : remote.approve();
      }) as typeof fetch,
    });
    const orders = createMemoryOrderRepo();
    const logs: string[] = [];
    const app = createShopApp({
      mode: "test", origins: [ORIGIN], storeId: STORE, channels: [{ id: "forstart", name: "포스타트", blockedCards: "", kind: "nicepay", key: KEY }, { id: "inicis", name: "KG", blockedCards: "", kind: "portone", key: CHANNEL }],
      lookup: async () => null, nicepay, webhookSecret: null, orders, readFile: async () => new Uint8Array([1]), secureCookies: false, log: (message) => logs.push(message),
    });
    const post = (path: string, body: unknown, cookie = "") => app.request(path, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", cookie }, body: JSON.stringify(body) });
    async function order(channel = "forstart") {
      const response = await post("/api/orders", { ...good, channel });
      const data = (await response.json()) as { order: { id: string }; pay: Record<string, unknown> };
      return { id: data.order.id, pay: data.pay, cookie: response.headers.get("set-cookie")!.split(";")[0]! };
    }
    /** 결제창이 폼으로 보내는 카드 인증 결과. 다른 사이트에서 오므로 Origin이 우리 주소가 아니다. */
    async function back(orderId: string, over: Record<string, string> = {}) {
      const form = { authResultCode: "0000", authResultMsg: "인증 성공", tid: "tid1", clientId: KEY, orderId, amount: "11900", authToken: "token", signature: sha(`token${KEY}11900${SECRET}`), ...over };
      const response = await app.request("/api/nicepay/return", { method: "POST", headers: { origin: "https://sandbox-pay.nicepay.co.kr", "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() });
      expect(response.status).toBe(303);
      const to = new URL(response.headers.get("location")!, ORIGIN);
      return { path: to.pathname, id: to.searchParams.get("paymentId"), message: to.searchParams.get("message") };
    }
    const file = async (id: string, cookie: string) => (await app.request(`/api/orders/${id}/file`, { headers: { cookie } })).status;
    return { app, calls, remote, orders, logs, post, order, back, file };
  }

  it("서버가 정한 금액으로 창을 열고, 승인된 뒤에만 파일을 준다", async () => {
    const { calls, remote, order, back, file } = shop();
    const { id, pay, cookie } = await order();
    expect(pay).toEqual({ kind: "nicepay", clientKey: KEY, paymentId: id, orderName: "한글 쓰기 워크북", totalAmount: 11900, returnUrl: `${ORIGIN}/api/nicepay/return`, customer: { fullName: "김해온", email: "test@example.com" } });
    expect(await file(id, cookie)).toBe(402);
    remote.approve = () => Response.json(answer({ orderId: id }));
    expect(await back(id)).toEqual({ path: "/done", id, message: null });
    expect(calls[0]).toMatchObject({ method: "POST", path: "tid1", auth: `Basic ${Buffer.from(`${KEY}:${SECRET}`).toString("base64")}`, body: { amount: 11900 } });
    expect(calls[0]!.body.signData).toBe(sha(`tid111900${calls[0]!.body.ediDate}${SECRET}`));
    expect(await file(id, cookie)).toBe(200);
    // 새로 고침으로 또 와도 다시 승인하지 않는다.
    await back(id);
    expect(calls).toHaveLength(1);
  });

  it.each<[string, Record<string, string>]>([
    ["서명", { signature: "0".repeat(64) }],
    ["서명 없음", { signature: "" }],
    ["금액", { amount: "100", signature: sha(`token${KEY}100${SECRET}`) }],
    ["상점", { clientId: "S2_other" }],
    ["거래 번호 없음", { tid: "" }],
  ])("인증 결과의 %s이(가) 다르면 승인하지 않는다", async (_name, over) => {
    const { calls, order, back, orders } = shop();
    const { id } = await order();
    expect((await back(id, over)).message).toContain("확인하지 못해");
    expect(calls).toHaveLength(0);
    expect((await orders.find(id))!.status).toBe("waiting");
  });

  it("인증 실패와 승인 거절은 까닭을 보여 주고, 모르는 주문과 다른 결제사의 주문은 받지 않는다", async () => {
    const { calls, remote, order, back, orders } = shop();
    const { id } = await order();
    expect((await back(id, { authResultCode: "I002", authResultMsg: "사용자 취소" })).message).toBe("사용자 취소");
    expect(calls).toHaveLength(0);
    remote.approve = () => Response.json({ resultCode: "3021", resultMsg: "한도 초과" });
    expect((await back(id)).message).toBe("한도 초과");
    expect((await orders.find(id))!.status).toBe("waiting");
    expect((await back("nope")).path).toBe("/checkout");
    expect((await back((await order("inicis")).id)).path).toBe("/checkout");
  });

  it("승인 답을 못 받거나 답의 서명이 틀리면 망취소하고 파일을 주지 않는다", async () => {
    for (const broken of [() => { throw new TypeError("down"); }, () => new Response("<html>"), () => Response.json(answer({ signature: "0".repeat(64) }))]) {
      const { calls, remote, order, back, file } = shop();
      const { id, cookie } = await order();
      remote.approve = broken;
      expect((await back(id)).message).toContain("취소했어요");
      expect(calls[1]).toMatchObject({ path: "netcancel", body: { orderId: id, signData: sha(`${id}${calls[1]!.body.ediDate}${SECRET}`) } });
      expect(await file(id, cookie)).toBe(402);
    }
  });

  it("망취소도 실패하면 취소했다고 말하지 않고 기록을 남긴다", async () => {
    const { remote, order, back, logs } = shop();
    const { id } = await order();
    remote.approve = () => new Response("");
    remote.cancel = () => Response.json({ resultCode: "9999" });
    expect((await back(id)).message).toBeNull();
    expect(logs.join()).toContain("망취소 실패, 직접 확인 필요");
    expect(logs.join()).not.toContain(SECRET);
  });

  it("알림이 오면 나이스페이에 다시 물어 취소를 맞춘다", async () => {
    const { app, calls, remote, order, back, file } = shop();
    const { id, cookie } = await order();
    remote.approve = () => Response.json(answer({ orderId: id }));
    await back(id);
    const hook = (event: unknown) => app.request("/api/webhooks/nicepay", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(event) });
    remote.find = () => Response.json(answer({ orderId: id, status: "cancelled", balanceAmt: 0 }));
    expect((await hook(answer({ orderId: id, signature: "0".repeat(64) }))).status).toBe(401);
    expect(await file(id, cookie)).toBe(200);
    const response = await hook(answer({ orderId: id, status: "cancelled" }));
    expect([response.status, await response.text(), response.headers.get("content-type")]).toEqual([200, "OK", expect.stringContaining("text/html")]);
    expect(calls.at(-1)!.path).toMatch(new RegExp(`^find/${id}\\?orderDate=\\d{8}$`));
    expect(await file(id, cookie)).toBe(402);
    expect((await hook(answer({ orderId: "someone-else" }))).status).toBe(200);
  });

  it("시크릿 키가 없으면 창만 열고 승인하지 않는다", async () => {
    const { calls, order, back, post } = shop("");
    const { id, cookie } = await order();
    expect((await back(id)).message).toContain("시크릿 키가 없어");
    expect(((await (await post(`/api/orders/${id}/check`, {}, cookie)).json()) as { order: { status: string } }).order.status).toBe("waiting");
    expect(calls).toHaveLength(0);
  });

  it.each<[string, Partial<NicePayment>, string]>([
    ["결제", {}, "paid"],
    ["일부 환불", { status: "partialCancelled", balanceAmt: 1000 }, "paid"],
    ["나눠서 전액 환불", { status: "partialCancelled", balanceAmt: 0 }, "cancelled"],
    ["취소", { status: "cancelled" }, "cancelled"],
    ["실패", { status: "failed" }, "failed"],
    ["만료", { status: "expired" }, "failed"],
    ["준비", { status: "ready" }, "waiting"],
    ["모르는 상태", { status: "new" }, "waiting"],
    ["다른 금액", { amount: 100 }, "mismatch"],
    ["다른 주문", { orderId: "o2" }, "mismatch"],
    ["다른 통화", { currency: "USD" }, "mismatch"],
  ])("판정: %s", (_name, over, result) => {
    expect(judgeNicePay({ id: "o1", amount: 11900 }, { ...answer({ orderId: "o1" }), ...over }).status).toBe(result);
  });

  it("시험용 Server 승인 키만 받는다", () => {
    expect(readNicePayKeys({})).toBeNull();
    expect(readNicePayKeys({ SHOP_NICEPAY_CLIENT_KEY: "S2_abc" })).toEqual({ clientKey: "S2_abc", secretKey: "" });
    for (const key of ["R2_abc", "S1_abc", "abc"]) expect(() => readNicePayKeys({ SHOP_NICEPAY_CLIENT_KEY: key })).toThrow(/S2_/);
    expect(() => readNicePayKeys({ SHOP_NICEPAY_SECRET_KEY: "hidden" })).toThrow(/^(?!.*hidden)/);
  });
});
