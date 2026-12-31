import { afterEach, describe, expect, it, vi } from "vitest";
import type { Business } from "../../shared/business.ts";
import { linkIsOpen } from "../../shared/dates.ts";
import { createAlertSender } from "../alert.ts";
import { createShopApp } from "../app.ts";
import { readAlertUrl, readBusiness, readMailKey } from "../config.ts";
import { createMemoryOrderRepo, type Order } from "../orders.ts";
import type { PortOnePayment } from "../portone.ts";
import { createSupabaseMailRepo } from "../supabase-orders.ts";
import { createHostingerSender, type Letter, type SendResult } from "./hostinger.ts";
import { createMailroom, describe as describeMail } from "./mailroom.ts";
import { createNotice, createWriter } from "./messages.ts";
import { createMemoryMailRepo, type Mail } from "./repo.ts";

const ORIGIN = "http://127.0.0.1:4178";
const SITE = "https://shop.example";
const business: Business = { company: "해움한국어 (해온한국어)", owner: "김대표", number: "000-00-00000", mailOrder: "신고 후 표시", address: "서울 어딘가", phone: "0000-0000", email: "ask@example.com", hosting: "-", ownerEn: "Test Owner", addressEn: "Seoul" };
const won: Order = { id: "haeon-20261226-0123456789abcdef", productId: "hangul-workbook", name: "한글 쓰기 워크북", amount: 11900, channelKey: "nice", currency: "KRW", buyer: { name: "김해온", email: "a@b.kr" }, ownerHash: "a".repeat(64), status: "waiting", createdAt: new Date("2026-12-26T00:00:00Z") };
const usd: Order = { ...won, id: "haeon-20261226-fedcba9876543210", amount: 1200, currency: "USD", buyer: null, paddleId: "txn_1" };
const write = createWriter({ site: SITE, business, cardBy: () => "나이스페이먼츠", account: { bank: "○○은행", number: "000-0000-0000", holder: "예금주님" } });
const HOUR = 60 * 60_000;
afterEach(() => vi.useRealTimers());

/** 정한 답을 차례로 하는 메일 서버. 답이 떨어지면 accepted */
function setup(...answers: SendResult[]) {
  vi.useFakeTimers({ now: new Date("2026-12-26T01:00:00Z"), toFake: ["Date"] });
  const letters: Letter[] = [];
  const alerts: Array<{ title: string; text: string }> = [];
  const state = { inSent: false, alertDown: false, sentDown: false, asked: [] as Array<[string, Date]> };
  const mails = createMemoryMailRepo();
  const orders = createMemoryOrderRepo(mails);
  const room = createMailroom({
    orders, mails, write, log: () => {},
    sender: {
      async send(letter) {
        letters.push(letter);
        await new Promise((resolve) => setTimeout(resolve, 1));
        return answers.shift() ?? { status: "accepted" };
      },
      async wasSent(words, since) {
        state.asked.push([words, since]);
        if (state.sentDown) throw new Error("down");
        return state.inSent;
      },
      async forget() {},
    },
    paddleEmail: async (id) => `${id}@paddle.test`,
    alert: async (message) => {
      if (state.alertDown) throw new Error("down");
      alerts.push(message);
    },
  });
  const pay = async (order: Order = won) => {
    await orders.add(order);
    await orders.advance(order.id, "paid");
    await room.deliverFor(order.id);
  };
  const pass = async (ms: number) => {
    vi.setSystemTime(Date.now() + ms);
    await room.sweep();
  };
  const mail = async (kind: Mail["kind"] = "order", id = won.id) => (await mails.find(id, kind))!;
  return { letters, alerts, state, mails, orders, room, pay, pass, mail };
}
const tokenOf = (letter: Letter) => letter.html.match(/\/files\/([\w-]{24})/)![1]!;
const refused = (retryAfter: number | null, fix = false, code = "HTTP_429"): SendResult => ({ status: "failed", code, retryAfter, fix });
const unknown: SendResult = { status: "unknown", code: "HTTP_504" };

describe("보내기와 상태", () => {
  it("결제되면 한 통만 보내고, 함께 불려도 두 번 보내지 않는다", async () => {
    const { letters, orders, room, mail } = setup();
    await orders.add(won);
    await orders.advance(won.id, "paid");
    expect(await mail()).toMatchObject({ status: "ready", attempts: 0 });
    await Promise.all([room.deliverFor(won.id), room.deliverFor(won.id), room.sweep()]);
    await orders.advance(won.id, "paid");
    await room.deliverFor(won.id);
    expect(letters).toHaveLength(1);
    expect(await mail()).toMatchObject({ status: "accepted", attempts: 1, nextAt: null, alert: "none" });
  });

  it("한도에 걸리면 정해 준 시간이 지난 뒤에만 다시 보낸다", async () => {
    const { letters, alerts, pay, pass, mail } = setup(refused(600));
    await pay();
    expect(await mail()).toMatchObject({ status: "failed", code: "HTTP_429" });
    await pass(599_000);
    expect(letters).toHaveLength(1);
    await pass(2000);
    expect(letters).toHaveLength(2);
    expect(await mail()).toMatchObject({ status: "accepted", attempts: 2, code: null });
    expect(alerts).toHaveLength(0);
  });

  it("오래 밀리면 알리고, 사흘이 지나면 그만 보낸다", async () => {
    const { letters, alerts, pay, pass, mail } = setup(...Array.from({ length: 9 }, () => refused(12 * 3600)));
    await pay();
    expect(alerts).toHaveLength(1);
    for (let count = 0; count < 12; count += 1) await pass(12 * HOUR + 1000);
    expect(letters).toHaveLength(6);
    expect(alerts).toHaveLength(1);
    expect(await mail()).toMatchObject({ status: "failed", nextAt: null, alert: "done" });
  });

  it("키가 틀리면 바로 알리고, 고친 뒤 저절로 나간다. 주소가 틀리면 다시 보내지 않는다", async () => {
    const key = setup(refused(3600, true, "HTTP_401 ERR_UNAUTHORIZED"));
    await key.pay();
    expect(key.alerts[0]!.text).toContain("API 열쇠");
    await key.pass(HOUR + 1000);
    expect(await key.mail()).toMatchObject({ status: "accepted" });
    const address = setup(refused(null, true, "HTTP_422 ERR_VALIDATION_FAILED"));
    await address.pay();
    await address.pass(48 * HOUR);
    expect(address.letters).toHaveLength(1);
    expect(address.alerts).toHaveLength(1);
    expect(address.alerts[0]!.text).toContain("이메일 주소가 맞는지");
  });

  it("답을 못 받으면 다시 보내지 않고 보낸 편지함에서 찾는다", async () => {
    const found = setup(unknown);
    await found.pay();
    expect(await found.mail()).toMatchObject({ status: "unknown", code: "HTTP_504" });
    found.state.inSent = true;
    await found.pass(61_000);
    expect(await found.mail()).toMatchObject({ status: "accepted", nextAt: null });
    expect(found.state.asked).toEqual([[won.id, new Date("2026-12-26T00:59:00Z")]]);
    expect(found.alerts).toHaveLength(0);

    const lost = setup(unknown);
    await lost.pay();
    await lost.pass(61_000);
    await lost.pass(24 * HOUR);
    expect(lost.letters).toHaveLength(1);
    expect(await lost.mail()).toMatchObject({ status: "unknown", alert: "done" });
    expect(lost.alerts).toHaveLength(1);
    expect(lost.alerts[0]!.title).toContain("갔는지 몰라요");
  });

  it("보낸 편지함도 볼 수 없으면 30분 동안 다시 보다가 알린다", async () => {
    const { state, alerts, letters, pay, pass } = setup(unknown);
    state.sentDown = true;
    await pay();
    for (let count = 0; count < 4; count += 1) await pass(5 * 60_000 + 1000);
    expect(alerts).toHaveLength(0);
    for (let count = 0; count < 4; count += 1) await pass(5 * 60_000 + 1000);
    expect(alerts).toHaveLength(1);
    expect(letters).toHaveLength(1);
  });

  it("보내던 중에 서버가 멈추면 다시 보내지 않고 '결과 모름'으로 본다", async () => {
    const { letters, alerts, mails, orders, pass, mail } = setup();
    await orders.add(won);
    await orders.advance(won.id, "paid");
    await mails.change(await mail(), { status: "sending", triedAt: new Date(), nextAt: new Date(Date.now() + 120_000) });
    await pass(60_000);
    expect(await mail()).toMatchObject({ status: "sending" });
    await pass(61_000);
    expect(await mail()).toMatchObject({ status: "unknown", code: "STOPPED" });
    expect([letters.length, alerts.length]).toEqual([0, 1]);
  });

  it("알림도 실패하면 닿을 때까지 다시 알린다", async () => {
    const { state, alerts, pay, pass, mail } = setup(refused(null, true, "HTTP_422"));
    state.alertDown = true;
    await pay();
    await pass(60_000);
    expect(await mail()).toMatchObject({ alert: "due" });
    state.alertDown = false;
    await pass(60_000);
    await pass(60_000);
    expect(alerts).toHaveLength(1);
    expect(await mail()).toMatchObject({ alert: "done" });
  });

  it("알림에는 주문 번호만 있고 구매자 정보는 없다", async () => {
    const { alerts, pay } = setup(refused(null, true, "HTTP_422"));
    await pay();
    expect(alerts[0]!.text).toContain(won.id);
    expect(JSON.stringify(alerts)).not.toMatch(/김해온|a@b\.kr/);
    const base = { orderId: won.id, attempts: 1, resends: 0, createdAt: new Date(), triedAt: null, nextAt: null, alert: "due", version: 1 } as const;
    expect(describeMail({ ...base, kind: "refund", status: "failed", code: "NOT_READY" }).title).toBe("[상점] 환불 안내 메일을 보내지 못했어요");
  });

  it("환불하면 원화 주문만 환불 메일을 보내고, 못 보낸 확인 메일은 그만둔다", async () => {
    const { letters, orders, room, pay, pass, mail, mails } = setup(refused(600));
    await pay();
    await orders.advance(won.id, "cancelled");
    await room.deliverFor(won.id);
    expect(letters.map((letter) => letter.subject)).toEqual(["[해온한국어] 한글 쓰기 워크북 주문 확인", "[해온한국어] 11,900원을 환불했어요"]);
    await pass(601_000);
    expect(await mail()).toMatchObject({ status: "skipped" });
    expect(letters).toHaveLength(2);
    await pay(usd);
    await orders.advance(usd.id, "cancelled");
    expect(await mails.find(usd.id, "refund")).toBeNull();
    expect(letters.at(-1)).toMatchObject({ to: "txn_1@paddle.test", sender: "haeon" });
  });

  it("다시 보내기는 1분에 한 번, 세 번까지이고 앞의 링크도 계속 열린다", async () => {
    const { letters, orders, room, pay, pass } = setup();
    await pay();
    const order = (await orders.find(won.id))!;
    expect(await room.resend(order)).toBe("wait");
    for (let count = 0; count < 3; count += 1) {
      await pass(61_000);
      expect(await room.resend(order)).toBe("sent");
    }
    await pass(61_000);
    expect(await room.resend(order)).toBe("no");
    expect(await room.view(order)).toEqual({ status: "accepted", to: "a@b.kr", canResend: false });
    expect(letters).toHaveLength(4);
    expect(new Set(letters.map(tokenOf)).size).toBe(4);
    for (const letter of letters) expect(await room.openLink(tokenOf(letter))).toMatchObject({ id: won.id });
  });
});

describe("메일의 글", () => {
  const details = { to: "a@b.kr", token: "k".repeat(24), at: new Date("2027-01-07T00:00:00Z") };
  const paidAt = new Date("2027-01-04T06:12:00Z");
  const all = [write({ ...won, paidAt }, "order", details), write({ ...won, paidAt }, "refund", details), write({ ...usd, paidAt }, "order", details)] as const;
  const bank: Order = { ...won, channelKey: "bank", payer: "김입금", dueAt: new Date("2027-01-07T14:59:59Z"), paidAt };
  const transfer = [write(bank, "guide", details), write(bank, "order", details), write(bank, "refund", details)] as const;
  const paypal = write({ ...usd, paddleId: undefined, channelKey: "paypal", paypalId: "PP1", buyer: { name: "", email: "a@b.com" }, paidAt }, "order", details);

  it("주문 확인 메일에 계약 내용과 링크, 문의 주소가 있다", () => {
    for (const body of [all[0].text, all[0].html]) {
      for (const words of [won.id, "11,900원", "나이스페이먼츠", "2027년 1월 4일", "2027년 1월 11일까지", "2028년 1월 4일까지", "3영업일", "연 15%", "미성년자", "김대표", "000-00-00000", "신고 후 표시", "서울 어딘가", "0000-0000", "1372", `${SITE}/files/${"k".repeat(24)}`]) expect(body).toContain(words);
    }
    expect(all[2].text).toContain(`${SITE}/en/files/${"k".repeat(24)}`);
    expect(all[2].text).toContain("January 4, 2028");
    expect(all[2].text).toContain("US$12, tax included");
    expect(all[1].text).toContain("환불한 날: 2027년 1월 7일");
  });

  it("계좌이체 메일은 계좌와 기한을 알리고, 카드 이야기를 하지 않는다", () => {
    for (const body of [transfer[0].text, transfer[0].html]) for (const words of ["○○은행", "000-0000-0000", "예금주님", "11,900원", "김입금", "1월 7일 목요일 밤 11시 59분", bank.id]) expect(body).toContain(words);
    expect(transfer[0].text).not.toContain("/files/");
    for (const words of ["입금을 확인했어요", "계좌이체", "이 메일이 온 날부터 7일 안에", "환불받을 계좌", "알려 주신 계좌로 보내드려요", "입금을 확인한 날부터 1년", `${SITE}/files/${"k".repeat(24)}`]) expect(transfer[1].text).toContain(words);
    expect(transfer[2].text).toContain("알려 주신 계좌로 11,900원을 보냈어요");
    for (const { text } of transfer) expect(text).not.toMatch(/카드|나이스/);
  });

  it("페이팔 메일은 해온이 파는 것으로 적고 패들을 말하지 않는다", () => {
    for (const words of ["US$12", "PayPal", "we can’t refund a change of mind", `${SITE}/en/files/${"k".repeat(24)}`, "Haeum Korean"]) expect(paypal.text).toContain(words);
    expect(paypal.text).not.toMatch(/paddle|tax included|isn’t guaranteed/i);
  });

  it("새 주문 알림에는 금액과 주문 번호만 있고 구매자 정보는 없다", () => {
    const { to, subject, text } = createNotice({ site: SITE, business })(bank, "o".repeat(24));
    expect([to, subject]).toEqual(["ask@example.com", "[상점] 새 주문 11,900원"]);
    for (const words of [`${SITE}/owner/${"o".repeat(24)}`, "1월 7일 목요일 밤 11시 59분", bank.id]) expect(text).toContain(words);
    expect(text).not.toMatch(/김해온|김입금|a@b\.kr/);
  });

  it("모두 답장 대신 문의 주소를 알리고, 메일 앱에서 깨지는 것을 쓰지 않는다", () => {
    for (const { html, text } of [...all, ...transfer, paypal]) {
      expect(text).toMatch(/ask@example\.com으로 보내 주세요|Please write to ask@example\.com/);
      expect(html).toContain('href="mailto:ask@example.com"');
      expect(html).not.toMatch(/display:\s*flex|<script|<svg|undefined|\{\{/);
      expect(text).not.toMatch(/undefined|<[a-z]/);
      expect(Buffer.byteLength(html)).toBeLessThan(90_000); // 지메일은 102KB를 넘으면 자른다.
    }
  });

  it("이름에 태그를 적어도 글자로만 나온다", () => {
    const { html } = write({ ...won, buyer: { name: '<img src=x>"&', email: "a@b.kr" } }, "order", details);
    expect(html).not.toContain("<img src=x>");
    expect(html).toContain("&#60;img src=x&#62;&#34;&#38; 님");
  });

  it("링크는 1년째 날이 한국 시각으로 끝날 때까지 열린다", () => {
    expect(linkIsOpen(paidAt, new Date("2028-01-04T14:59:59Z"))).toBe(true);
    expect(linkIsOpen(paidAt, new Date("2028-01-04T15:00:00Z"))).toBe(false);
  });
});

describe("호스팅어", () => {
  const letter: Letter = { to: "a@b.kr", sender: "해온한국어", subject: "제목", html: "<p>h</p>", text: "t" };
  function hostinger(send: () => Response | Promise<Response>, me: () => Response = () => Response.json({ data: { mailboxes: [{ resourceId: "AC1", address: "no@x.kr" }] } })) {
    const calls: Array<{ url: string; auth: string | null; body: unknown }> = [];
    const sender = createHostingerSender({ apiKey: "k3y", from: "no@x.kr", fetch: (async (url: string, init: RequestInit) => {
      calls.push({ url: url.replace("https://api.mail.hostinger.com/api/v1", ""), auth: new Headers(init.headers).get("authorization"), body: init.body ? JSON.parse(String(init.body)) : null });
      return url.endsWith("/me") ? me() : send();
    }) as typeof fetch });
    return { sender, calls };
  }
  const error = (status: number, code: string, headers = {}) => () => Response.json({ code, error: "a@b.kr is bad" }, { status, headers });

  it("204면 접수됨이고, 메일함은 한 번만 찾는다", async () => {
    const { sender, calls } = hostinger(() => new Response(null, { status: 204 }));
    expect(await sender.send(letter)).toEqual({ status: "accepted" });
    await sender.send(letter);
    expect(calls.map((call) => call.url)).toEqual(["/me", "/mailboxes/AC1/send", "/mailboxes/AC1/send"]);
    expect(calls[1]).toMatchObject({ auth: "Bearer k3y", body: { to: ["a@b.kr"], displayName: "해온한국어", subject: "제목", html: "<p>h</p>", text: "t" } });
  });

  it.each<[string, () => Response, SendResult]>([
    ["한도", error(429, "ERR_RATE_LIMITED", { "retry-after": "30" }), { status: "failed", code: "HTTP_429 ERR_RATE_LIMITED", retryAfter: 30, fix: false }],
    ["한도, 시간 없음", error(429, "ERR_RATE_LIMITED"), { status: "failed", code: "HTTP_429 ERR_RATE_LIMITED", retryAfter: 900, fix: false }],
    ["키", error(401, "ERR_UNAUTHORIZED"), { status: "failed", code: "HTTP_401 ERR_UNAUTHORIZED", retryAfter: 3600, fix: true }],
    ["주소", error(422, "ERR_VALIDATION_FAILED"), { status: "failed", code: "HTTP_422 ERR_VALIDATION_FAILED", retryAfter: null, fix: true }],
    ["서버 오류", error(500, "ERR_INTERNAL_SERVER_ERROR"), { status: "unknown", code: "HTTP_500 ERR_INTERNAL_SERVER_ERROR" }],
    ["시간 초과", error(504, "ERR_GATEWAY_TIMEOUT"), { status: "unknown", code: "HTTP_504 ERR_GATEWAY_TIMEOUT" }],
    ["끊김", () => { throw new TypeError("a@b.kr"); }, { status: "unknown", code: "NO_ANSWER" }],
    ["이상한 코드", error(422, "a@b.kr"), { status: "failed", code: "HTTP_422", retryAfter: null, fix: true }],
  ])("%s", async (_name, answer, result) => {
    expect(await hostinger(answer).sender.send(letter)).toEqual(result);
  });

  it("메일함을 못 찾으면 보내지 않은 것이 확실하다", async () => {
    const down = hostinger(() => new Response(null, { status: 204 }), error(502, "ERR_UPSTREAM_UNAVAILABLE"));
    expect(await down.sender.send(letter)).toMatchObject({ status: "failed", retryAfter: 300 });
    expect(down.calls).toHaveLength(1);
    const other = hostinger(() => new Response(null, { status: 204 }), () => Response.json({ data: { mailboxes: [] } }));
    expect(await other.sender.send(letter)).toMatchObject({ status: "failed", code: "NO_MAILBOX", fix: true });
  });

  it("보낸 편지함에서는 이번에 보낸 것만 센다", async () => {
    const { sender, calls } = hostinger(() => Response.json({ data: [{ date: "2026-12-26T01:00:00Z" }] }));
    expect(await sender.wasSent("haeon-1", new Date("2026-12-26T00:59:00Z"))).toBe(true);
    expect(await sender.wasSent("haeon-1", new Date("2026-12-26T01:01:00Z"))).toBe(false);
    expect(calls[1]).toMatchObject({ url: "/mailboxes/AC1/folders/INBOX.Sent/messages/search?perPage=25", body: { body: "haeon-1" } });
    await expect(hostinger(error(502, "X")).sender.wasSent("x", new Date())).rejects.toThrow("HTTP_502 X");
  });

  it("주문 번호가 든 보낸 메일만 찾아 지우고, 지우지 못하면 알린다", async () => {
    let answer = () => Response.json({ data: [{ uid: 7, date: "2026-12-26T01:00:00Z" }, { uid: 9, date: "2026-12-26T02:00:00Z" }] });
    const { sender, calls } = hostinger(() => (calls.at(-1)!.url.endsWith("/delete") ? new Response(null, { status: 204 }) : answer()));
    await sender.forget("haeon-1");
    expect(calls.at(-1)).toMatchObject({ url: "/mailboxes/AC1/folders/INBOX.Sent/messages/delete", body: { uids: [7, 9] } });
    answer = () => Response.json({ data: [] });
    await sender.forget("haeon-2");
    expect(calls.filter((call) => call.url.endsWith("/delete"))).toHaveLength(1);
    await expect(hostinger(() => Response.json({ data: [{ uid: 7, date: "" }] })).sender.forget("haeon-1")).rejects.toThrow("지우지 못함");
  });
});

describe("주문과 이어짐", () => {
  function shop() {
    const { room, orders, letters, state, mails } = setup();
    const payments = new Map<string, PortOnePayment>();
    const app = createShopApp({ mode: "test", origins: [ORIGIN], storeId: "s", channels: [{ id: "nice", name: "", blockedCards: "", kind: "portone", key: "c" }], lookup: async (id) => payments.get(id) ?? null, orders, mailroom: room, webhookSecret: null, readFile: async () => new TextEncoder().encode("%PDF"), secureCookies: false, log: () => {} });
    const post = (path: string, body: unknown, cookie = "") => app.request(path, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", cookie }, body: JSON.stringify(body) });
    async function buy() {
      const made = await post("/api/orders", { productId: "hangul-workbook", name: "김해온", email: "a@b.kr" });
      const id = ((await made.json()) as { order: { id: string } }).order.id;
      const cookie = made.headers.get("set-cookie")!.split(";")[0]!;
      const settle = async (status: string) => {
        payments.set(id, { status, id, storeId: "s", currency: "KRW", amount: { total: 11900 }, channel: { type: "TEST", key: "c" } });
        return post(`/api/orders/${id}/check`, {}, cookie);
      };
      return { id, cookie, settle };
    }
    return { app, post, buy, letters, state, mails };
  }

  it("메일의 링크는 쿠키 없이 열리고, 환불하면 막힌다", async () => {
    const { app, buy, letters } = shop();
    const { id, settle } = await buy();
    await settle("PAID");
    await settle("PAID");
    await vi.waitFor(() => expect(letters).toHaveLength(1));
    const path = `/api/files/${tokenOf(letters[0]!)}`;
    expect(await (await app.request(path)).json()).toMatchObject({ order: { id, status: "paid" } });
    expect(await (await app.request(`${path}/file?paper=letter`)).text()).toBe("%PDF");
    expect((await app.request(`/api/files/${"x".repeat(24)}`)).status).toBe(404);
    await settle("CANCELLED");
    expect((await app.request(`${path}/file`)).status).toBe(402);
    expect(await (await app.request(path)).json()).toMatchObject({ order: { status: "cancelled" } });
    await vi.waitFor(() => expect(letters).toHaveLength(2));
  });

  it("1년이 지나면 링크가 끝난다", async () => {
    const { app, buy, letters } = shop();
    const { settle } = await buy();
    await settle("PAID");
    await vi.waitFor(() => expect(letters).toHaveLength(1));
    const path = `/api/files/${tokenOf(letters[0]!)}`;
    vi.setSystemTime(new Date("2027-12-27T00:00:00Z"));
    expect([(await app.request(path)).status, (await app.request(`${path}/file`)).status]).toEqual([410, 410]);
  });

  it("메일 상태와 다시 보내기는 주문한 브라우저만 쓴다", async () => {
    const { app, post, buy, letters } = shop();
    const { id, cookie, settle } = await buy();
    const path = `/api/orders/${id}/mail`;
    expect(await (await app.request(path, { headers: { cookie } })).json()).toEqual({ mail: null });
    expect((await post(path, {}, cookie)).status).toBe(409);
    await settle("PAID");
    await vi.waitFor(async () => expect(await (await app.request(path, { headers: { cookie } })).json()).toEqual({ mail: { status: "accepted", to: "a@b.kr", canResend: true } }));
    expect([(await app.request(path)).status, (await post(path, {})).status]).toEqual([404, 404]);
    expect((await post(path, {}, cookie)).status).toBe(429);
    vi.setSystemTime(Date.now() + 61_000);
    expect((await post(path, {}, cookie)).status).toBe(200);
    expect(letters).toHaveLength(2);
  });

  it("메일을 다루다 DB가 멈춰도 자료는 받는다", async () => {
    const { app, buy, mails } = shop();
    const { id, cookie, settle } = await buy();
    mails.find = async () => { throw new Error("db down"); };
    expect((await settle("PAID")).status).toBe(200);
    expect((await app.request(`/api/orders/${id}/file`, { headers: { cookie } })).status).toBe(200);
  });
});

describe("DB와 설정", () => {
  it("읽은 뒤로 바뀌지 않았을 때만 바꾸고, 시험 주문의 메일만 본다", async () => {
    const calls: Array<{ method: string; url: string; body: unknown }> = [];
    const row = { order_id: won.id, kind: "order", status: "ready", attempts: 0, resends: 0, created_at: "2026-12-26T00:00:00Z", tried_at: null, next_at: "2026-12-26T00:00:00Z", code: null, alert: "none", version: 3 };
    let answer: unknown[] = [row];
    const repo = createSupabaseMailRepo({ url: "https://db.test", secretKey: "s", environment: "test" }, (async (url: string, init: RequestInit) => {
      calls.push({ method: init.method!, url: url.replace("https://db.test/rest/v1/", ""), body: init.body ? JSON.parse(String(init.body)) : null });
      return Response.json(answer);
    }) as typeof fetch);
    const mail = (await repo.find(won.id, "order"))!;
    expect(mail).toMatchObject({ orderId: won.id, version: 3, triedAt: null, nextAt: new Date("2026-12-26T00:00:00Z") });
    answer = [];
    expect(await repo.change(mail, { status: "sending", attempts: 1, triedAt: new Date("2026-12-26T01:00:00Z"), nextAt: null })).toBeNull();
    expect(calls[1]).toEqual({ method: "PATCH", url: `shop_mails?order_id=eq.${won.id}&kind=eq.order&environment=eq.test&version=eq.3&select=*`, body: { status: "sending", attempts: 1, tried_at: "2026-12-26T01:00:00.000Z", next_at: null, version: 4 } });
    answer = [row];
    expect(await repo.due(new Date("2026-12-26T02:00:00Z"))).toHaveLength(1);
    expect(calls[2]!.url).toContain("environment=eq.test&next_at=lte.2026-12-26T02:00:00.000Z");
    expect(await repo.find("x&status=eq.paid", "order")).toBeNull();
  });

  it("따로 켜지 않으면 진짜 메일을 보내지 않는다", () => {
    expect(readMailKey({ SHOP_MAIL_API_KEY: "k" })).toBeNull();
    expect(readMailKey({ SHOP_MAIL_API_KEY: "k", SHOP_SEND_MAIL: "1" })).toBe("k");
    expect(() => readMailKey({ SHOP_SEND_MAIL: "1" })).toThrow(/hostinger_mail_api_key/);
    expect(readAlertUrl({})).toBeNull();
    expect(() => readAlertUrl({ SHOP_ALERT_URL: "https://evil.example/hidden" })).toThrow(/^(?!.*hidden)/);
    expect(() => readBusiness({ SHOP_BUSINESS: '{"company":"a"}' }, true)).toThrow(/owner/);
  });

  it("알림은 받는 쪽이 됐다고 해야 보낸 것이다", async () => {
    const to = (answer: () => Response) => createAlertSender({ url: "https://script.google.com/secret", fetch: (async () => answer()) as typeof fetch })({ title: "t", text: "x" });
    await expect(to(() => Response.json({ ok: true }))).resolves.toBeUndefined();
    await expect(to(() => new Response("<html>오류</html>"))).rejects.toThrow(/^(?!.*secret)/);
    await expect(to(() => Response.json({}))).rejects.toThrow("받지 않음");
  });
});
