import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { byteLength, readBuyer } from "../shared/buyer.ts";
import { ORDER_NAME_MAX_BYTES, products } from "../shared/products.ts";
import { createShopApp, newOrderId } from "./app.ts";
import { readPaddleKeys, readPortOneKeys } from "./config.ts";
import { createPaddleGateway, judgePaddle, type PaddleTransaction } from "./paddle.ts";
import { judge } from "./judge.ts";
import { createMemoryOrderRepo } from "./orders.ts";
import { createPortOneLookup, PaymentLookupError, type PortOnePayment } from "./portone.ts";

const ORIGIN = "http://127.0.0.1:4178";
const STORE = "store-t";
const CHANNEL = "channel-key-t";
const NICE = "channel-key-n";
const good = { productId: "vowel-writing", name: "김해온", email: "test@example.com", phone: "010-1234-5678" };

function setup() {
  const payments = new Map<string, PortOnePayment>();
  const state = { broken: false };
  const app = createShopApp({
    mode: "test",
    origins: [ORIGIN],
    storeId: STORE,
    channels: [{ id: "inicis", name: "KG", blockedCards: "", kind: "portone", key: CHANNEL }, { id: "nice", name: "나이스", blockedCards: "", kind: "portone", key: NICE }],
    lookup: async (id) => {
      if (state.broken) throw new PaymentLookupError("down");
      return payments.get(id) ?? null;
    },
    orders: createMemoryOrderRepo(),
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
  const paid = (id: string, over: Partial<PortOnePayment> = {}): PortOnePayment => ({ status: "PAID", id, storeId: STORE, currency: "KRW", amount: { total: 3900 }, channel: { type: "TEST", key: CHANNEL }, ...over });
  const status = async (response: Response) => ((await response.json()) as { order: { status: string } }).order.status;
  return { app, payments, state, post, order, paid, status };
}

describe("주문과 결제 확인", () => {
  it("가격은 서버가 정한다", async () => {
    const { order } = setup();
    const made = await order({ ...good, amount: 1, price: 1, totalAmount: 1 });
    expect(made.response.status).toBe(201);
    expect(made.pay).toMatchObject({ totalAmount: 3900, paymentId: made.order.id, storeId: STORE, channelKey: CHANNEL, customer: { phoneNumber: "01012345678" } });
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
    payments.set(made.id, paid(made.id, { channel: { type: "TEST", key: NICE } }));
    expect(await status(await post(`/api/orders/${made.id}/check`, {}, cookie))).toBe("paid");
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

describe("결제 판정", () => {
  const order = { id: "o1", amount: 3900, channelKey: CHANNEL };
  const expected = { storeId: STORE };
  const base: PortOnePayment = { status: "PAID", id: "o1", storeId: STORE, currency: "KRW", amount: { total: 3900 }, channel: { type: "TEST", key: CHANNEL } };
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
  it.each([["READY", "waiting"], ["PAY_PENDING", "waiting"], ["SOMETHING_NEW", "waiting"], ["FAILED", "failed"], ["PARTIAL_CANCELLED", "cancelled"]])("%s → %s", (status, result) => {
    expect(judge(order, { ...base, status }, expected).status).toBe(result);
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
    expect(readBuyer({ name: " 김  해온 ", email: "a.b@c.kr", phone: "+82 10-1234-5678" })).toEqual({ buyer: { name: "김 해온", email: "a.b@c.kr", phone: "01012345678" }, errors: {} });
    expect(Object.keys(readBuyer({ name: "가".repeat(11), email: "a_b@c.kr", phone: "123" }).errors)).toEqual(["name", "email", "phone"]);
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
    expect(client).not.toMatch(/API_SECRET|apiSecret|apiKey|pdl_|sandbox-api|api\.portone\.io|localStorage|sessionStorage|document\.cookie/);
    expect(client).not.toMatch(/from "\.\.\/server/);
  });
  it("홈페이지 배포와 섞이지 않는다", () => {
    expect(readFileSync(join(root, "../../.github/workflows/hostinger-deploy.yml"), "utf8")).toContain('- "apps/shop/**"');
  });
});

describe("패들", () => {
  const PRICE = `pri_${"a".repeat(26)}`;
  const order = { id: "o1", paddleId: "txn_1" };
  const done: PaddleTransaction = { id: "txn_1", status: "completed", custom_data: { order_id: "o1" }, items: [{ quantity: 1, price: { id: PRICE } }], details: { totals: { discount: "0" } }, adjustments: [] };

  it.each<[string, Partial<PaddleTransaction>, string]>([
    ["완료", {}, "paid"],
    ["처리 중", { status: "paid" }, "paid"],
    ["아직", { status: "draft" }, "waiting"],
    ["준비", { status: "ready" }, "waiting"],
    ["취소", { status: "canceled" }, "cancelled"],
    ["환불", { adjustments: [{ action: "refund", status: "approved" }] }, "cancelled"],
    ["환불 심사 중", { adjustments: [{ action: "refund", status: "pending_approval" }] }, "paid"],
    ["다른 거래", { id: "txn_2" }, "mismatch"],
    ["다른 주문", { custom_data: { order_id: "o2" } }, "mismatch"],
    ["다른 상품", { items: [{ quantity: 1, price: { id: "pri_x" } }] }, "mismatch"],
    ["상품 추가", { items: [{ quantity: 1, price: { id: PRICE } }, { quantity: 1, price: { id: PRICE } }] }, "mismatch"],
    ["할인", { details: { totals: { discount: "100" } } }, "mismatch"],
  ])("%s", (_name, over, result) => {
    expect(judgePaddle(order, { ...done, ...over }, PRICE).status).toBe(result);
  });

  function shop(amount = "500") {
    const calls: Array<{ url: string; auth: string | null; body: string }> = [];
    let saved: PaddleTransaction = {};
    const paddle = createPaddleGateway({
      apiKey: "k3y", clientToken: "test_x", priceId: PRICE,
      fetch: (async (url: string, init: RequestInit) => {
        calls.push({ url, auth: new Headers(init.headers).get("authorization"), body: String(init.body ?? "") });
        if (init.method === "POST") saved = { ...done, status: "draft", custom_data: JSON.parse(String(init.body)).custom_data, items: [{ quantity: 1, price: { id: PRICE, unit_price: { amount, currency_code: "USD" } } }] };
        else saved = { ...saved, status: "completed" };
        return Response.json({ data: saved }, { status: init.method === "POST" ? 201 : 200 });
      }) as typeof fetch,
    });
    const app = createShopApp({
      mode: "test", origins: [ORIGIN], storeId: STORE, channels: [{ id: "paddle", name: "패들", blockedCards: "", kind: "paddle", key: PRICE }],
      lookup: async () => null, paddle, orders: createMemoryOrderRepo(), readFile: async () => new Uint8Array([1]), secureCookies: false, log: () => {},
    });
    const post = (path: string, body: unknown, cookie = "") => app.request(path, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", cookie }, body: JSON.stringify(body) });
    return { app, calls, post };
  }

  it("서버가 거래를 만들고, 완료를 확인한 뒤 파일을 준다", async () => {
    const { app, calls, post } = shop();
    const response = await post("/api/orders", { productId: "vowel-writing", channel: "paddle" });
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

  it("등록한 가격이 화면과 다르면 열지 않는다", async () => {
    expect((await shop("900").post("/api/orders", { productId: "vowel-writing", channel: "paddle" })).status).toBe(502);
  });

  it("시험용 키만 받는다", () => {
    const keys = { SHOP_PADDLE_CLIENT_TOKEN: `test_${"a".repeat(27)}`, SHOP_PADDLE_API_KEY: "pdl_sdbx_apikey_abc", SHOP_PADDLE_PRICE_ID: PRICE };
    expect(readPaddleKeys({})).toBeNull();
    expect(readPaddleKeys(keys)?.priceId).toBe(PRICE);
    expect(() => readPaddleKeys({ ...keys, SHOP_PADDLE_API_KEY: "pdl_live_apikey_abc" })).toThrow(/paddle_api_key/);
    expect(() => readPaddleKeys({ ...keys, SHOP_PADDLE_PRICE_ID: "" })).toThrow(/paddle_price_id/);
  });
});
