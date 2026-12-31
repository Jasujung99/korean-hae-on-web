// 계좌이체와 페이팔 주문을 처음부터 끝까지 따라가 본다. 메일 서버, 페이팔, 시계는 가짜다.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Business } from "../shared/business.ts";
import { deadline, dueFrom } from "../shared/dates.ts";
import { createShopApp } from "./app.ts";
import { createKeeper } from "./keeper.ts";
import type { Letter } from "./mail/hostinger.ts";
import { createMailroom } from "./mail/mailroom.ts";
import { createNotice, createWriter } from "./mail/messages.ts";
import { createMemoryMailRepo } from "./mail/repo.ts";
import { createMemoryOrderRepo } from "./orders.ts";
import { createPayPalGateway, judgePayPal, readPayPalEvent, type PayPalOrder } from "./paypal.ts";

const ORIGIN = "https://shop.example";
const SECRET = "k".repeat(40);
const account = { bank: "○○은행", number: "000-0000-0000", holder: "예금주님" };
const business: Business = { company: "해움한국어 (해온한국어)", owner: "김대표", number: "000-00-00000", mailOrder: "신고 후 표시", address: "서울", phone: "0000-0000", email: "ask@example.com", hosting: "-", ownerEn: "Test Owner", addressEn: "Seoul" };
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
beforeEach(() => void vi.useFakeTimers({ now: new Date("2027-01-04T05:20:00Z"), toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

/** 페이팔 흉내. orders에 든 것을 고쳐 구매자의 승인이나 심사를 흉내 낸다. */
function fakePayPal() {
  const orders = new Map<string, PayPalOrder>();
  const calls: Array<{ method: string; path: string; requestId: string | null; body: any }> = [];
  const state = { capture: "COMPLETED", issue: "", down: false };
  const gateway = createPayPalGateway({ clientId: "client-1", secret: "pp-secret", sandbox: true, site: ORIGIN, fetch: (async (url: string, init: RequestInit) => {
    const path = url.replace("https://api-m.sandbox.paypal.com", "");
    const headers = new Headers(init.headers);
    if (path === "/v1/oauth2/token") return Response.json({ access_token: "tok", expires_in: 32400 });
    if (state.down) throw new TypeError("down");
    const body = init.body ? JSON.parse(String(init.body)) : null;
    calls.push({ method: init.method!, path, requestId: headers.get("paypal-request-id"), body });
    if (path === "/v2/checkout/orders") {
      const id = `PP${orders.size + 1}`;
      orders.set(id, { id, status: "PAYER_ACTION_REQUIRED", purchase_units: [{ custom_id: body.purchase_units[0].custom_id }] });
      return Response.json(orders.get(id), { status: 201 });
    }
    const id = path.split("/")[4]!;
    const order = orders.get(id);
    if (!order) return Response.json({ name: "RESOURCE_NOT_FOUND" }, { status: 404 });
    if (path.endsWith("/capture")) {
      if (state.issue) return Response.json({ name: "UNPROCESSABLE_ENTITY", details: [{ issue: state.issue }] }, { status: 422 });
      order.status = "COMPLETED";
      order.payer = { address: { country_code: "US" } };
      order.purchase_units![0]!.payments = { captures: [{ id: `CAP${id}`, status: state.capture, amount: { currency_code: "USD", value: "12.00" } }] };
    }
    return Response.json(order, { status: path.endsWith("/capture") ? 201 : 200 });
  }) as typeof fetch });
  return { gateway, orders, calls, state };
}

function setup() {
  const letters: Letter[] = [];
  const alerts: Array<{ title: string; text: string }> = [];
  const state = { alertDown: false, forgotten: [] as string[], forgetDown: false };
  const mails = createMemoryMailRepo();
  const orders = createMemoryOrderRepo(mails);
  const paypal = fakePayPal();
  const log: string[] = [];
  const sender = {
    async send(letter: Letter) { letters.push(letter); return { status: "accepted" as const }; },
    async wasSent() { return false; },
    async forget(words: string) { if (state.forgetDown) throw new Error("down"); state.forgotten.push(words); },
  };
  const mailroom = createMailroom({
    orders, mails, sender, log: (line) => log.push(line),
    write: createWriter({ site: ORIGIN, business, account, cardBy: () => "" }), notice: createNotice({ site: ORIGIN, business }),
    alert: async (message) => { if (state.alertDown) throw new Error("down"); alerts.push(message); },
  });
  const keep = createKeeper({ orders, mailroom, sender, paypal: paypal.gateway, log: (line) => log.push(line) });
  const app = createShopApp({
    mode: "live", origins: [ORIGIN], storeId: "", lookup: async () => null, orders, mailroom, account, paypal: paypal.gateway,
    channels: [{ id: "bank", name: "", blockedCards: "", kind: "bank", key: "bank" }, { id: "paypal", name: "", blockedCards: "", kind: "paypal", key: "paypal" }],
    webhookSecret: null, readFile: async () => new TextEncoder().encode("%PDF"), keep: { secret: SECRET, run: keep }, secureCookies: true, log: (line) => log.push(line),
  });
  const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) => app.request(path, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const get = async (path: string, cookie = "") => { const response = await app.request(path, { headers: { cookie } }); return { status: response.status, data: response.headers.get("content-type")?.includes("json") ? await response.json() as any : await response.text() }; };
  async function buy(channel: "bank" | "paypal", input: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
    const response = await post("/api/orders", { productId: "hangul-workbook", channel, name: "김해온", payer: "김입금", email: "a@b.kr", ...input }, headers);
    const data = await response.json() as any;
    return { status: response.status, data, id: data.order?.id as string, pay: data.pay, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0]! };
  }
  return { app, post, get, buy, letters, alerts, state, orders, mails, paypal, keep, log };
}
const ownerOf = (alert: { text: string }) => `/api/owner/${alert.text.match(/\/owner\/([\w-]{24})/)![1]}`;
const fileOf = (letter: Letter) => `/api/files/${letter.html.match(/\/files\/([\w-]{24})/)![1]}`;
const both = (shop: ReturnType<typeof setup>) => vi.waitFor(() => expect([shop.letters.length, shop.alerts.length]).toEqual([1, 1]));

describe("계좌이체", () => {
  it("주문하면 계좌를 보여 주고 메일로도 보내며, 원장님께 알린다", async () => {
    const shop = setup();
    const { status, id, pay, cookie, data } = await shop.buy("bank", { amount: 1 });
    expect([status, pay.kind, data.order.method, data.order.amount]).toEqual([201, "bank", "bank", 11900]);
    await both(shop);
    expect(shop.letters[0]).toMatchObject({ to: "a@b.kr", subject: "[해온한국어] 11,900원을 입금해 주세요" });
    expect(shop.alerts[0]!.title).toBe("[상점] 새 주문 11,900원");
    expect(JSON.stringify(shop.alerts)).not.toMatch(/김해온|김입금|a@b\.kr|000-0000/);
    expect((await shop.get(`/api/orders/${id}`, cookie)).data).toMatchObject({ order: { status: "waiting" }, guide: { ...account, payer: "김입금", email: "a@b.kr", dueAt: "2027-01-07T14:59:59.000Z" } });
    expect((await shop.get(`/api/orders/${id}`)).status).toBe(404);
    expect((await shop.get(`/api/orders/${id}/mail`, cookie)).data).toEqual({ mail: { status: "accepted", to: "a@b.kr", canResend: false } });
    expect((await shop.post(`/api/orders/${id}/check`, {}, { cookie })).status).toBe(200);
    expect((await shop.get(`/api/orders/${id}/file`, cookie)).status).toBe(402);
  });

  it("알림의 링크를 여는 것만으로는 바뀌지 않고, 입금 확인을 눌러야 파일이 한 번 나간다", async () => {
    const shop = setup();
    const { id, cookie } = await shop.buy("bank");
    await both(shop);
    const owner = ownerOf(shop.alerts[0]!);
    expect((await shop.get(owner)).data.order).toMatchObject({ status: "waiting", payer: "김입금", buyer: "김해온", email: "a@b.kr", mail: null });
    expect((await shop.orders.find(id))!.status).toBe("waiting");
    expect((await shop.app.request(owner, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: '{"action":"paid"}' })).status).toBe(403);
    expect((await shop.post(owner, { action: "refunded" })).status).toBe(400);
    const [first, second] = await Promise.all([shop.post(owner, { action: "paid" }), shop.post(owner, { action: "paid" })]);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect(shop.letters.map((letter) => letter.subject)).toEqual(["[해온한국어] 11,900원을 입금해 주세요", "[해온한국어] 한글 쓰기 워크북 주문 확인"]);
    const file = fileOf(shop.letters[1]!);
    expect((await shop.get(`${file}/file?paper=a4`)).data).toBe("%PDF");
    expect((await shop.get(owner)).data.order).toMatchObject({ status: "paid", downloadedAt: expect.stringMatching(/^2027-01-04T05:20/), mail: { status: "accepted" } });
    // 두 링크는 서로 열리지 않는다.
    expect([(await shop.get(owner.replace("owner", "files"))).status, (await shop.get(file.replace("files", "owner"))).status]).toEqual([404, 404]);
    expect((await shop.get(`/api/orders/${id}`, cookie)).data.guide).toBeUndefined();

    expect(await (await shop.post(owner, { action: "refunded" })).json()).toMatchObject({ order: { status: "cancelled", mail: { status: "accepted" } } });
    expect(shop.letters.at(-1)!.subject).toBe("[해온한국어] 11,900원을 환불했어요");
    expect((await shop.get(`${file}/file`)).status).toBe(402);
    expect(await (await shop.post(owner, { action: "paid" })).json()).toMatchObject({ order: { status: "cancelled" } });
    expect(shop.letters).toHaveLength(3);
  });

  it("손님이 못 받았다고 하면 원장님이 다시 보낼 수 있다", async () => {
    const shop = setup();
    await shop.buy("bank");
    await both(shop);
    const owner = ownerOf(shop.alerts[0]!);
    expect((await shop.post(owner, { action: "resend" })).status).toBe(400);
    await shop.post(owner, { action: "paid" });
    expect((await shop.post(owner, { action: "resend" })).status).toBe(429);
    vi.setSystemTime(Date.now() + MINUTE + 1);
    expect((await shop.post(owner, { action: "resend" })).status).toBe(200);
    expect(shop.letters).toHaveLength(3);
  });

  it("기한은 3일째 밤 11시 59분이고, 지나면 취소되지만 늦은 입금도 받을 수 있다", async () => {
    expect(deadline(dueFrom(new Date("2027-01-04T15:30:00Z")))).toBe("1월 8일 금요일 밤 11시 59분");
    const shop = setup();
    const { id, cookie } = await shop.buy("bank");
    await both(shop);
    vi.setSystemTime(new Date("2027-01-07T14:59:00Z"));
    await shop.keep();
    expect((await shop.orders.find(id))!.status).toBe("waiting");
    vi.setSystemTime(new Date("2027-01-07T15:00:00Z"));
    await shop.keep();
    expect((await shop.get(`/api/orders/${id}`, cookie)).data).toMatchObject({ order: { status: "expired" } });
    expect(await (await shop.post(ownerOf(shop.alerts[0]!), { action: "paid" })).json()).toMatchObject({ order: { status: "paid" } });
    expect(shop.letters.at(-1)!.subject).toContain("주문 확인");
  });

  it("Gmail 알림이 두 번 안 되면 해온 메일함으로 알린다", async () => {
    const shop = setup();
    shop.state.alertDown = true;
    await shop.buy("bank");
    await vi.waitFor(async () => expect((await shop.mails.due(new Date(Date.now() + DAY)))).toHaveLength(1));
    for (let count = 0; count < 2; count += 1) {
      vi.setSystemTime(Date.now() + MINUTE + 1);
      await shop.keep();
    }
    expect(shop.letters.map((letter) => letter.to)).toEqual(["a@b.kr", "ask@example.com"]);
    expect((await shop.get(ownerOf(shop.letters[1]!))).data.order.status).toBe("waiting");
  });

  it("칸이 비었으면 받지 않고, 한 사람이 쏟아 넣거나 하루 메일이 많으면 줄인다", async () => {
    const shop = setup();
    expect((await shop.buy("bank", { payer: " " })).data).toMatchObject({ error: "bad_buyer", fields: { payer: "입금자 이름을 적어 주세요." } });
    for (let count = 0; count < 5; count += 1) expect((await shop.buy("bank", { email: "A@b.kr" })).status).toBe(201);
    expect((await shop.buy("bank")).status).toBe(429);
    const ip = { "cf-connecting-ip": "203.0.113.7" };
    for (let count = 0; count < 30; count += 1) expect((await shop.buy("bank", { email: `i${count}@b.kr` }, ip)).status).toBe(201);
    expect((await shop.buy("bank", { email: "last@b.kr" }, ip)).status).toBe(429);
    for (let count = 0; count < 40; count += 1) await shop.buy("bank", { email: `m${count}@b.kr` });
    await vi.waitFor(() => expect(shop.log.some((line) => line.includes("입금 안내는 화면으로만"))).toBe(true));
    expect(shop.letters.length).toBeLessThanOrEqual(60);
    for (let count = 0; count < 125; count += 1) await shop.buy("bank", { email: `n${count}@b.kr` });
    expect((await shop.buy("bank", { email: "z@b.kr" })).status).toBe(503);
  });

  it("입금하지 않은 주문은 30일 뒤 보낸 메일과 함께 지우고, 메일을 못 지우면 주문도 남긴다", async () => {
    const shop = setup();
    const lost = await shop.buy("bank");
    await both(shop);
    const kept = await shop.buy("bank", { email: "c@d.kr" });
    await vi.waitFor(() => expect(shop.alerts).toHaveLength(2));
    await shop.post(ownerOf(shop.alerts[1]!), { action: "paid" });
    vi.setSystemTime(Date.now() + 30 * DAY + MINUTE);
    shop.state.forgetDown = true;
    await shop.keep();
    expect(await shop.orders.find(lost.id)).not.toBeNull();
    shop.state.forgetDown = false;
    await shop.keep();
    expect(await shop.orders.find(lost.id)).toBeNull();
    expect((await shop.get(ownerOf(shop.alerts[0]!))).status).toBe(404);
    await shop.keep();
    expect(shop.state.forgotten).toEqual([lost.id]);
    expect((await shop.orders.find(kept.id))!.status).toBe("paid");
  });

  it("정리는 비밀값을 아는 곳만 시킬 수 있다", async () => {
    const shop = setup();
    const call = (value: string) => shop.app.request("/api/keep", { method: "POST", headers: { authorization: value } });
    expect([(await call("")).status, (await call(`Bearer ${"x".repeat(40)}`)).status, (await call(`Bearer ${SECRET}`)).status]).toEqual([404, 404, 200]);
  });
});

describe("페이팔", () => {
  it("서버가 금액을 정하고, 승인한 뒤 화면이 확인할 때 한 번 받아 파일을 준다", async () => {
    const shop = setup();
    const { id, pay, cookie, data } = await shop.buy("paypal", { amount: 1, name: "", payer: "" });
    expect([pay, data.order.method]).toEqual([{ kind: "paypal", paymentId: id, paypalId: "PP1" }, "paypal"]);
    expect(shop.paypal.calls[0]).toMatchObject({ requestId: id, body: { intent: "CAPTURE", purchase_units: [{ custom_id: id, amount: { currency_code: "USD", value: "12.00" } }] } });
    const check = async () => ((await (await shop.post(`/api/orders/${id}/check`, {}, { cookie })).json()) as any).order;
    expect(await check()).toMatchObject({ status: "waiting" });
    shop.paypal.orders.get("PP1")!.status = "APPROVED";
    await shop.keep(); // 구매자가 화면에 없을 때는 받지 않는다.
    expect(shop.paypal.calls.some((call) => call.path.endsWith("/capture"))).toBe(false);
    expect(await check()).toMatchObject({ status: "paid", currency: "USD", amount: 1200 });
    expect(await check()).toMatchObject({ status: "paid" });
    expect(shop.paypal.calls.filter((call) => call.path.endsWith("/capture"))).toMatchObject([{ requestId: `${id}-capture` }]);
    await vi.waitFor(() => expect(shop.letters).toHaveLength(1));
    expect(shop.letters[0]).toMatchObject({ to: "a@b.kr", sender: "haeon" });
    expect((await shop.get(`${fileOf(shop.letters[0]!)}/file`)).data).toBe("%PDF");
    expect(shop.alerts).toHaveLength(0);

    // 페이팔에서 환불하면 알림이 오고, 파일이 닫힌다. 환불 메일은 페이팔이 보낸다.
    shop.paypal.orders.get("PP1")!.purchase_units![0]!.payments!.captures![0]!.status = "REFUNDED";
    const event = JSON.stringify({ event_type: "PAYMENT.CAPTURE.REFUNDED", resource: { id: "R1", links: [{ rel: "self", href: "https://x/R1" }, { rel: "up", href: "https://api.paypal.com/v2/payments/captures/CAPPP1" }] } });
    expect((await shop.app.request("/api/webhooks/paypal", { method: "POST", body: event })).status).toBe(200);
    expect((await shop.orders.find(id))!.status).toBe("cancelled");
    expect((await shop.get(`${fileOf(shop.letters[0]!)}/file`)).status).toBe(402);
    expect(shop.letters).toHaveLength(1);
  });

  it("거절되면 돈을 받지 않고, 답을 못 받으면 다시 확인할 수 있다", async () => {
    const shop = setup();
    const first = await shop.buy("paypal");
    shop.paypal.orders.get("PP1")!.status = "APPROVED";
    shop.paypal.state.issue = "INSTRUMENT_DECLINED";
    expect(await (await shop.post(`/api/orders/${first.id}/check`, {}, { cookie: first.cookie })).json()).toMatchObject({ order: { status: "failed" } });
    shop.paypal.state.issue = "";
    const second = await shop.buy("paypal");
    shop.paypal.orders.get("PP2")!.status = "APPROVED";
    shop.paypal.state.down = true;
    expect((await shop.post(`/api/orders/${second.id}/check`, {}, { cookie: second.cookie })).status).toBe(502);
    expect((await shop.buy("paypal")).status).toBe(502);
    shop.paypal.state.down = false;
    expect(await (await shop.post(`/api/orders/${second.id}/check`, {}, { cookie: second.cookie })).json()).toMatchObject({ order: { status: "paid" } });
  });

  it("페이팔이 살펴보는 동안은 기다리고, 끝나면 저절로 파일을 보낸다", async () => {
    const shop = setup();
    const { id, cookie } = await shop.buy("paypal");
    shop.paypal.orders.get("PP1")!.status = "APPROVED";
    shop.paypal.state.capture = "PENDING";
    expect(await (await shop.post(`/api/orders/${id}/check`, {}, { cookie })).json()).toMatchObject({ order: { status: "waiting", pending: true } });
    expect((await shop.get(`/api/orders/${id}/file`, cookie)).status).toBe(402);
    shop.paypal.orders.get("PP1")!.purchase_units![0]!.payments!.captures![0]!.status = "COMPLETED";
    vi.setSystemTime(Date.now() + 3 * DAY);
    await shop.keep();
    expect((await shop.orders.find(id))!.status).toBe("paid");
    expect(shop.letters).toHaveLength(1);
  });

  it("가짜 알림은 페이팔에 다시 물어 거르고, 모르는 주문은 넘긴다", async () => {
    const shop = setup();
    const { id } = await shop.buy("paypal");
    const send = (body: string) => shop.app.request("/api/webhooks/paypal", { method: "POST", body });
    expect((await send(JSON.stringify({ event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: "X", status: "COMPLETED", custom_id: id } }))).status).toBe(200);
    expect((await shop.orders.find(id))!.status).toBe("waiting");
    for (const body of ["", "[]", "null", '{"resource":{"id":"nope"}}', '{"resource":{"links":[null]}}']) expect((await send(body)).status).toBe(200);
    shop.paypal.state.down = true;
    expect((await send(JSON.stringify({ resource: { custom_id: id } }))).status).toBe(503);
  });

  it.each<[string, (found: PayPalOrder) => void, string, string[]]>([
    ["맞음", () => {}, "paid", []],
    ["금액", (found) => { found.purchase_units![0]!.payments!.captures![0]!.amount!.value = "1.00"; }, "mismatch", ["amount"]],
    ["통화", (found) => { found.purchase_units![0]!.payments!.captures![0]!.amount!.currency_code = "KRW"; }, "mismatch", ["currency"]],
    ["다른 주문", (found) => { found.purchase_units![0]!.custom_id = "o2"; }, "mismatch", ["orderId"]],
    ["다른 번호", (found) => { found.id = "PP9"; }, "mismatch", ["paypalId"]],
    ["거절 뒤 성공", (found) => { found.purchase_units![0]!.payments!.captures!.unshift({ status: "DECLINED" }); }, "paid", []],
    ["거절", (found) => { found.purchase_units![0]!.payments!.captures![0]!.status = "DECLINED"; }, "failed", []],
    ["일부 환불", (found) => { found.purchase_units![0]!.payments!.captures![0]!.status = "PARTIALLY_REFUNDED"; }, "paid", []],
    ["새 상태", (found) => { found.purchase_units![0]!.payments!.captures![0]!.status = "NEW"; }, "waiting", []],
  ])("판정: %s", (_name, change, status, problems) => {
    const found: PayPalOrder = { id: "PP1", status: "COMPLETED", purchase_units: [{ custom_id: "o1", payments: { captures: [{ id: "C1", status: "COMPLETED", amount: { currency_code: "USD", value: "12.00" } }] } }] };
    change(found);
    expect(judgePayPal({ id: "o1", amount: 1200, paypalId: "PP1" }, found)).toEqual({ status, problems });
  });

  it("알림에서 주문을 찾을 단서를 꺼낸다", () => {
    expect(readPayPalEvent(JSON.stringify({ resource: { id: "CAP1", custom_id: "haeon-1", supplementary_data: { related_ids: { order_id: "PP1" } } } }))).toEqual({ orderId: "haeon-1", numbers: ["PP1", "CAP1"] });
  });
});
