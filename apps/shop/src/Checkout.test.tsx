// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { MailView, OrderView, PayChannel, ShopView } from "../shared/api.ts";
import { suggestEmail } from "../shared/buyer.ts";
import { products } from "../shared/products.ts";

vi.stubGlobal("__BUSINESS__", { company: "해움한국어 (해온한국어)", number: "000-00-00000", mailOrder: "신고 후 표시", phone: "000-0000-0000", email: "shop@example.com", ownerEn: "Test Owner" });
const { Checkout } = await import("./Checkout.tsx");
const { CheckoutEn } = await import("./en/Checkout.tsx");
const { App } = await import("./App.tsx");

const kg: PayChannel = { id: "inicis", name: "KG이니시스", blockedCards: "", kind: "portone" };
const nice: PayChannel = { id: "nice", name: "나이스정보통신", blockedCards: "", kind: "portone" };
const forstart: PayChannel = { id: "forstart", name: "나이스페이 포스타트", blockedCards: "", kind: "nicepay" };
const paddle: PayChannel = { id: "paddle", name: "패들", blockedCards: "", kind: "paddle" };
const view = (...channels: PayChannel[]): ShopView => ({ mode: "test", products, channels });
const show = (shop: ShopView | null) => render(<Checkout product={products[0]!} shop={shop} onPaid={() => {}} />);
const showEn = (shop: ShopView | null) => render(<CheckoutEn product={products[0]!} shop={shop} onPaid={() => {}} />);
const pay = (name: string) => screen.queryByRole("button", { name });
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

it("한국어 주문은 원화만 보이고, 해외 카드는 영어 주문으로 보낸다", () => {
  const { container } = show(view(kg, nice, paddle));
  expect(pay("11,900원 결제하기")).toBeTruthy();
  expect(container.textContent).not.toContain("US$");
  expect(screen.getAllByRole("radio")).toHaveLength(2);
  expect(screen.getAllByRole("textbox").map((input) => input.id)).toEqual(["buyer-name", "buyer-email"]);
  expect(screen.getByRole("link", { name: /해외 카드나 PayPal로 결제하기/ }).getAttribute("href")).toBe("/en/checkout");
});

it("포스타트만 있으면 결제사를 고르지 않고 바로 결제한다", () => {
  show(view(forstart, paddle));
  expect(screen.queryByRole("radio")).toBeNull();
  expect(pay("11,900원 결제하기")!.hasAttribute("disabled")).toBe(false);
});

it("이메일이 맞는지 표시해야 결제하고, 주소를 고치면 표시가 풀린다", async () => {
  const send = vi.fn(async () => Response.json({ error: "x" }, { status: 502 }));
  vi.stubGlobal("fetch", send);
  show(view(forstart));
  const email = screen.getByLabelText(/^이메일/);
  const agree = () => screen.getByRole("checkbox", { name: /이용약관과 환불 규정에 동의/ });
  const correct = () => screen.queryByRole("checkbox", { name: /이 주소가 맞아요/ }) as HTMLInputElement | null;
  expect(correct()).toBeNull();
  fireEvent.change(screen.getByLabelText(/^이름/), { target: { value: "김해온" } });
  fireEvent.change(email, { target: { value: "haeon@gmial.com" } });
  fireEvent.click(agree());
  fireEvent.click(pay("11,900원 결제하기")!);
  screen.getByText("주문 메일을 받을 주소가 맞는지 확인하고 표시해 주세요.");
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(correct()!);
  expect(correct()!.checked).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "haeon@gmail.com" }));
  expect(correct()!.checked).toBe(false);
  fireEvent.click(correct()!);
  fireEvent.click(pay("11,900원 결제하기")!);
  await screen.findByText("결제창을 열지 못했어요. 다시 눌러 주세요.");
  const [, init] = send.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(init.body))).toMatchObject({ name: "김해온", email: "haeon@gmail.com" });
});

it.each([
  ["a@gmial.com", "a@gmail.com"], ["a@naver.con", "a@naver.com"], ["a@nver.com", "a@naver.com"], ["A.b@Gmaill.com", "A.b@gmail.com"],
  ["a@gmail.com", null], ["a@ymail.com", null], ["a@mail.com", null], ["a@haeonkorean.com", null], ["", null],
])("주소 고쳐 보기: %s", (typed, meant) => expect(suggestEmail(typed)).toBe(meant));

it("영어 주문은 달러만 보이고, 동의해야 구매자 칸 없이 패들 주문을 만든다", async () => {
  const send = vi.fn(async () => Response.json({ error: "pay_failed" }, { status: 502 }));
  vi.stubGlobal("fetch", send);
  const { container } = showEn(view(kg, paddle));
  expect(container.textContent).not.toContain("11,900");
  expect(container.textContent).toContain("Merchant of Record");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.getByRole("link", { name: /Korean card/ }).getAttribute("href")).toBe("/checkout");
  fireEvent.click(pay("Pay US$12")!);
  expect(send).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(pay("Pay US$12")!);
  await screen.findByText("The payment window couldn’t open. Please try again.");
  const [, init] = send.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(init.body))).toMatchObject({ productId: "hangul-workbook", channel: "paddle" });
});

it("그 말의 결제가 없거나 결제를 닫았으면 단추가 막힌다", () => {
  show(view(kg));
  expect(screen.queryByRole("link", { name: /PayPal/ })).toBeNull();
  cleanup();
  show(null);
  expect(pay("결제 준비 중이에요")!.hasAttribute("disabled")).toBe(true);
  cleanup();
  for (const shop of [view(kg), null]) {
    showEn(shop);
    expect(pay("Orders aren’t open yet")!.hasAttribute("disabled")).toBe(true);
    cleanup();
  }
});

it.each([
  ["/", "ko", "11,900원", "US$12", "/?lang=ko", "/en"],
  ["/en", "en", "US$12", "11,900", "/?lang=ko", "/en"],
  ["/en/", "en", "US$12", "11,900", "/?lang=ko", "/en"],
  ["/refund", "ko", "파일 받는 메일이 온 날부터 7일", "14 days", "/refund", "/en/refund"],
  ["/en/refund", "en", "14 days", "파일 받는 메일이 온 날부터 7일", "/refund", "/en/refund"],
  ["/en/terms", "en", "directly from haeon", "제1조", "/terms", "/en/terms"],
  ["/en/privacy", "en", "Hostinger Pte. Ltd.", "개인정보 보호법", "/privacy", "/en/privacy"],
  ["/order", "ko", "입금자 이름", "US$12", "/order", "/en/order"],
  ["/en/order", "en", "PayPal window", "11,900", "/order", "/en/order"],
  ["/en/nothing", "en", "Page not found.", "없는 주소", "/?lang=ko", "/en"],
])("주소 %s의 말과 가격", async (path, lang, shown, hidden, ko, en) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(view(kg, paddle))));
  window.history.replaceState(null, "", path);
  const { container } = render(<App />);
  expect(document.documentElement.lang).toBe(lang);
  await vi.waitFor(() => expect(container.querySelector("main")!.textContent).toContain(shown));
  const main = container.querySelector("main")!.textContent!;
  expect(main).not.toContain(hidden);
  expect(container.textContent).not.toMatch(/undefined|\{\{/);
  expect([...container.querySelectorAll(".sh-lang a")].map((link) => link.getAttribute("href"))).toEqual([ko, en]);
  // 손님이 가는 화면에는 이제 패들이 판다는 말이 없다.
  expect(container.textContent).not.toMatch(/paddle|패들/i);
  if (lang === "en") {
    // 영어 화면의 안쪽 링크는 말을 바꾸는 것 말고 모두 영어 화면으로 간다.
    const out = [...container.querySelectorAll('a[href^="/"]:not(.sh-lang a):not([href="/terms"]):not(.sh-switch)')].map((link) => link.getAttribute("href"));
    expect(out.filter((href) => !/^\/en(\/|$)/.test(href!))).toEqual([]);
  }
});

it.each([["/order", "주문 준비 중이에요", "/en/order"], ["/en/order", "Orders aren’t open yet", "/order"]])("열지 않은 새 주문 화면 %s은 칸과 단추가 막혀 있고 서로 이어진다", async (path, label, other) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(view(kg, paddle))));
  window.history.replaceState(null, "", path);
  const { container } = render(<App />);
  expect((await screen.findByRole("button", { name: label })).hasAttribute("disabled")).toBe(true);
  for (const input of container.querySelectorAll("input")) expect(input.matches(":disabled")).toBe(true);
  expect(container.querySelector(".sh-switch")!.getAttribute("href")).toBe(other);
  screen.getByRole("note");
});

const order: OrderView = { id: "haeon-20270104-0123456789abcdef", productId: "hangul-workbook", name: "한글 쓰기 워크북", amount: 11900, currency: "KRW", status: "paid", method: "card", createdAt: "2027-01-04T01:00:00Z", paidAt: "2027-01-04T01:01:00Z" };
/** 주소마다 정한 답을 준다. */
function open(path: string, answers: Record<string, () => Response>) {
  const send = vi.fn(async (url: string, init?: RequestInit) => (answers[`${init?.method ?? "GET"} ${url}`] ?? (() => Response.json(view(forstart))))());
  vi.stubGlobal("fetch", send);
  window.history.replaceState(null, "", path);
  render(<App />);
  return send;
}

it("메일을 못 보내도 결제 화면에서 바로 받고, 다시 보낼 수 있다", async () => {
  const mail = (status: MailView["status"], canResend = true) => () => Response.json({ mail: { status, to: "a@b.kr", canResend } satisfies MailView });
  const api = `/api/orders/${order.id}`;
  open(`/done?paymentId=${order.id}`, { [`POST ${api}/check`]: () => Response.json({ order }), [`GET ${api}/mail`]: mail("failed"), [`POST ${api}/mail`]: mail("accepted", false) });
  await screen.findByText(/메일을 아직 보내지 못했어요/);
  screen.getByText("a@b.kr");
  expect(screen.getByRole("link", { name: "A4 PDF 받기" }).getAttribute("href")).toBe(`${api}/file?paper=a4`);
  screen.getByText(order.id);
  fireEvent.click(screen.getByRole("button", { name: "메일 다시 보내기" }));
  await screen.findByText(/메일을 다시 보냈어요/);
  expect(screen.queryByRole("button", { name: "메일 다시 보내기" })).toBeNull();
});

it.each<[string, () => Response, string]>([
  ["/files/tok_1", () => Response.json({ order }), "파일을 받으세요."],
  ["/en/files/tok_1", () => Response.json({ order: { ...order, currency: "USD", amount: 1200 } }), "Your files are ready."],
  ["/files/tok_1", () => Response.json({ order: { ...order, status: "cancelled" } }), "취소된 주문이에요."],
  ["/files/tok_1", () => Response.json({ error: "expired" }, { status: 410 }), "다시 받을 수 있는 기간이 끝났어요."],
  ["/files/tok_1", () => Response.json({ error: "no_link" }, { status: 404 }), "링크를 찾지 못했어요."],
  ["/en/files/tok_1", () => Response.json({ error: "server" }, { status: 500 }), "This page didn’t load."],
])("메일의 링크 %s", async (path, answer, title) => {
  const send = open(path, { "GET /api/files/tok_1": answer });
  await screen.findByRole("heading", { level: 1, name: new RegExp(`^${title}`) });
  // 링크로 들어온 화면은 메일 주소나 메일 상태를 묻지 않는다.
  expect(send.mock.calls.some(([url]) => String(url).includes("/mail"))).toBe(false);
  for (const link of screen.queryAllByRole("link", { name: /PDF/ })) expect(link.getAttribute("href")).toMatch(/^\/api\/files\/tok_1\/file\?paper=(a4|letter)$/);
  const other = path.startsWith("/en") ? "/files/tok_1" : "/en/files/tok_1";
  expect(document.querySelector(`.sh-lang a[href="${other}"]`)).toBeTruthy();
});
