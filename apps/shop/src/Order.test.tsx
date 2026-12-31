// @vitest-environment jsdom
// 계좌이체(주문 → 입금 안내 → 파일)와 페이팔 주문 화면, 원장님의 주문 확인 화면
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { GuideView, MailStatus, OrderView, OwnerView, ShopView } from "../shared/api.ts";
import { products } from "../shared/products.ts";
import type { PayPalHandlers } from "./en/paypal.ts";

vi.stubGlobal("__BUSINESS__", { company: "해움한국어 (해온한국어)", number: "000-00-00000", mailOrder: "신고 면제(간이과세자)", phone: "000-0000-0000", email: "shop@example.com", ownerEn: "Test Owner" });
const paypal = { handlers: null as PayPalHandlers | null, start: vi.fn(async () => {}), card: true };
vi.mock("./en/paypal.ts", () => ({
  preparePayPal: async (_options: unknown, _amount: string, handlers: PayPalHandlers) => {
    paypal.handlers = handlers;
    return { account: { start: paypal.start }, card: paypal.card ? { start: paypal.start } : null };
  },
}));
const { App } = await import("./App.tsx");

const id = "haeon-20270104-0123456789abcdef";
const bank: OrderView = { id, productId: "hangul-workbook", name: "한글 쓰기 워크북", amount: 11900, currency: "KRW", status: "waiting", method: "bank", createdAt: "2027-01-04T05:20:00Z", paidAt: null };
const usd: OrderView = { ...bank, amount: 1200, currency: "USD", method: "paypal" };
const guide: GuideView = { bank: "○○은행", number: "000-0000-0000", holder: "예금주님", payer: "김입금", email: "a@gmail.com", dueAt: "2027-01-07T14:59:59Z" };
const shop: ShopView = { mode: "live", products, channels: [{ id: "bank", name: "계좌이체", blockedCards: "", kind: "bank" }, { id: "paypal", name: "PayPal", blockedCards: "", kind: "paypal" }], paypal: { clientId: "c", sandbox: false } };
const json = (body: unknown, status = 200) => () => Response.json(body, { status });
const mail = (status: MailStatus) => json({ mail: { status, to: "a@gmail.com", canResend: false } });

/** 주소마다 정한 답을 준다. 답은 시험 중에 바꿀 수 있다. */
function open(path: string, answers: Record<string, () => Response> = {}) {
  const table: Record<string, () => Response> = { "GET /api/shop": json(shop), ...answers };
  const send = vi.fn(async (url: string, init?: RequestInit) => (table[`${init?.method ?? "GET"} ${url}`] ?? json({ error: "not_found" }, 404))());
  vi.stubGlobal("fetch", send);
  window.history.replaceState(null, "", path);
  const view = render(<App />);
  return { ...view, table, send, bodies: (url: string) => send.mock.calls.filter(([to, init]) => to === url && init?.method === "POST").map(([, init]) => JSON.parse(String(init!.body))) };
}
const appears = (selector: string) => waitFor(() => {
  const found = document.querySelector(selector);
  if (!found) throw new Error(`${selector}이 없음`);
  return found;
});
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
beforeEach(() => { paypal.start.mockClear(); paypal.card = true; window.scrollTo = () => {}; });
afterEach(() => { cleanup(); window.history.replaceState(null, "", "/"); });

it("계좌이체로 주문하면 입금 안내로 가고, 입금이 확인되면 파일 화면으로 바뀐다", async () => {
  const page = open("/order", { "POST /api/orders": json({ order: bank, pay: { kind: "bank", paymentId: id } }, 201), [`GET /api/orders/${id}`]: json({ order: bank, guide }), [`GET /api/orders/${id}/mail`]: mail("accepted") });
  await screen.findByRole("button", { name: "주문하고 계좌번호 받기" });
  expect(screen.queryByRole("note")).toBeNull();
  press("주문하고 계좌번호 받기");
  screen.getByText("이름, 입금자 이름, 이메일을 모두 적어 주세요.");
  type(/^이름/, "김해온");
  type(/^입금자 이름/, "김입금");
  type(/^이메일/, "a@gmial.com");
  press("a@gmail.com");
  press("주문하고 계좌번호 받기");
  screen.getByText("메일을 받을 주소가 맞는지 확인하고 표시해 주세요.");
  fireEvent.click(screen.getByRole("checkbox", { name: /이 주소가 맞아요/ }));
  press("주문하고 계좌번호 받기");
  screen.getByText("환불 안내 확인란에 표시하면 주문할 수 있어요.");
  expect(page.bodies("/api/orders")).toHaveLength(0);
  fireEvent.click(screen.getByRole("checkbox", { name: /동의해요/ }));
  press("주문하고 계좌번호 받기");
  await screen.findByRole("heading", { level: 1, name: /이제 입금해 주세요/ });
  expect(page.bodies("/api/orders")).toEqual([{ productId: "hangul-workbook", channel: "bank", name: "김해온", payer: "김입금", email: "a@gmail.com" }]);
  expect(window.location.pathname + window.location.search).toBe(`/order/guide?order=${id}`);
  for (const words of ["000-0000-0000", "예금주님", "김입금", "1월 7일 목요일 밤 11시 59분", "2027년 1월 4일 오후 2:20"]) expect(page.container.textContent).toContain(words);
  await screen.findByText(/으로도 보냈어요/);
  // 영어에는 이 화면이 없어 영어 상품으로 간다.
  expect([...page.container.querySelectorAll(".sh-lang a")].map((link) => link.getAttribute("href"))).toEqual(["/?lang=ko", "/en"]);

  const paid = { ...bank, status: "paid", paidAt: "2027-01-04T09:05:00Z" };
  page.table[`GET /api/orders/${id}`] = json({ order: paid });
  page.table[`POST /api/orders/${id}/check`] = json({ order: paid });
  fireEvent(document, new Event("visibilitychange"));
  await screen.findByRole("heading", { level: 1, name: /입금을 확인했어요/ });
  expect(window.location.pathname).toBe("/done");
  screen.getByText("입금 확인한 날");
});

it("계좌이체만 열려 있으면 페이팔로 보내지 않고, 영어 주문은 아직 받지 않는다고 알린다", async () => {
  const bankOnly = { "GET /api/shop": json({ ...shop, channels: [shop.channels[0]], paypal: undefined }) };
  const korean = open("/order", bankOnly);
  await screen.findByRole("button", { name: "주문하고 계좌번호 받기" });
  expect(screen.queryByRole("link", { name: /PayPal로 결제하기/ })).toBeNull();
  expect(korean.container.querySelector("footer")!.textContent).toContain("통신판매업 신고번호신고 면제(간이과세자)");
  cleanup();
  const english = open("/en/order", bankOnly);
  expect((await screen.findByRole("button", { name: "Orders aren’t open yet" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("link", { name: /Pay by Korean bank transfer/ }).getAttribute("href")).toBe("/order");
  expect(english.container.querySelector("footer")!.textContent).toContain("Exempt (simplified taxpayer)");
});

it("계좌번호는 숫자만 복사하고, 메일을 못 보냈으면 적어 두라고 한다", async () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  open(`/order/guide?order=${id}`, { [`GET /api/orders/${id}`]: json({ order: bank, guide }), [`GET /api/orders/${id}/mail`]: mail("failed") });
  await screen.findByText(/입금 안내 메일은 보내지 못했어요/);
  press("계좌번호 복사");
  await screen.findByRole("button", { name: "복사했어요" });
  expect(writeText).toHaveBeenCalledWith("00000000000");
});

it.each<[string, () => Response, string]>([
  ["기한 지남", json({ order: { ...bank, status: "expired" } }), "입금 기한이 지나 주문이 취소됐어요."],
  ["다른 브라우저", json({ error: "no_order" }, 404), "이 브라우저에서 주문을 찾지 못했어요."],
  ["서버 오류", json({ error: "server" }, 500), "화면을 불러오지 못했어요."],
])("입금 안내: %s", async (_name, answer, title) => {
  open(`/order/guide?order=${id}`, { [`GET /api/orders/${id}`]: answer });
  await screen.findByRole("heading", { level: 1, name: title });
});

it("주문이 너무 많거나 서버가 답하지 않으면 까닭을 알린다", async () => {
  const page = open("/order", { "POST /api/orders": json({ error: "too_many" }, 429) });
  await screen.findByRole("button", { name: "주문하고 계좌번호 받기" });
  type(/^이름/, "김해온"); type(/^입금자 이름/, "김입금"); type(/^이메일/, "a@gmail.com");
  for (const box of screen.getAllByRole("checkbox")) fireEvent.click(box);
  press("주문하고 계좌번호 받기");
  await screen.findByText(/오늘 여러 번 주문해서/);
  page.table["POST /api/orders"] = json({}, 500);
  press("주문하고 계좌번호 받기");
  await screen.findByText("주문을 받지 못했어요. 다시 눌러 주세요.");
  cleanup();
  open("/order", { "GET /api/shop": json({ error: "server" }, 500) });
  await screen.findByRole("button", { name: "다시 불러오기" });
});

const desk = (over: Partial<OwnerView> = {}): OwnerView => ({ ...bank, payer: "김입금", buyer: "김해온", email: "a@gmail.com", dueAt: guide.dueAt, downloadedAt: null, mail: null, ...over });
it("원장님은 한 번 더 묻는 말에 답해야 입금 확인과 환불이 되고, 손님 메뉴는 보이지 않는다", async () => {
  const paid = { status: "paid", paidAt: "2027-01-04T09:05:00Z" } as const;
  const page = open("/owner/tok_1", { "GET /api/owner/tok_1": json({ order: desk() }), "POST /api/owner/tok_1": json({ order: desk({ ...paid, mail: { status: "accepted", at: "2027-01-04T09:05:00Z" } }) }) });
  await screen.findByRole("heading", { level: 1, name: "김입금, 11,900원" });
  expect(document.title).toBe("주문 확인 · 해온");
  expect(page.container.querySelector("footer, nav")).toBeNull();
  expect(page.send).toHaveBeenCalledTimes(1);
  press("입금 확인");
  expect(page.send).toHaveBeenCalledTimes(1);
  press("아직이에요");
  press("입금 확인");
  press("네, 메일 보내기");
  await screen.findByRole("heading", { level: 1, name: "파일 받는 메일을 보냈어요." });
  screen.getByText("김해온 님에게 2027년 1월 4일 오후 6:05에 보냈어요.");
  page.table["POST /api/owner/tok_1"] = json({ error: "mail_wait" }, 429);
  press("메일 다시 보내기");
  await screen.findByText(/방금 보냈거나 여러 번 보냈어요/);
  page.table["POST /api/owner/tok_1"] = json({ order: desk({ ...paid, status: "cancelled", mail: { status: "accepted", at: "2027-01-05T09:05:00Z" } }) });
  press("환불 완료");
  press("네, 환불 끝내기");
  await screen.findByRole("heading", { level: 1, name: "환불을 마쳤어요." });
  expect(page.bodies("/api/owner/tok_1")).toEqual([{ action: "paid" }, { action: "resend" }, { action: "refunded" }]);
  expect(screen.queryByRole("button")).toBeNull();
});

it.each<[string, Partial<OwnerView>, string, RegExp]>([
  ["기한이 지나도 확인할 수 있다", { status: "expired" }, "김입금, 11,900원", /늦게라도 입금됐다면/],
  ["메일을 못 보낸 것을 알린다", { status: "paid", mail: { status: "failed", at: null } }, "메일을 아직 보내지 못했어요.", /저절로 다시 보내고/],
])("주문 확인: %s", async (_name, over, title, text) => {
  open("/owner/tok_1", { "GET /api/owner/tok_1": json({ order: desk(over) }) });
  await screen.findByRole("heading", { level: 1, name: title });
  screen.getByText(text);
});

it("페이팔은 이메일과 동의가 있어야 창을 열고, 주문은 서버에 맡긴다", async () => {
  const page = open("/en/order", { "POST /api/orders": json({ order: usd, pay: { kind: "paypal", paymentId: id, paypalId: "PP1" } }, 201), [`POST /api/orders/${id}/check`]: json({ order: usd }), [`GET /api/orders/${id}/mail`]: mail("accepted") });
  const button = await appears("paypal-button");
  fireEvent.click(button);
  screen.getByText("Enter your email to continue.");
  type(/^Email/, "a@gmail.com");
  fireEvent.click(button);
  screen.getByText("Check the box above to continue.");
  expect(paypal.start).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(button);
  expect(paypal.start).toHaveBeenCalledTimes(1);
  screen.getByRole("heading", { name: "Finish paying in the PayPal window." });
  // 창이 열려 있는 동안 단추는 지우지 않고 감춘다.
  expect(page.container.querySelector<HTMLElement>(".sh-paypal")!.hidden).toBe(true);
  expect(await paypal.handlers!.createOrder()).toEqual({ orderId: "PP1" });
  expect(page.bodies("/api/orders")).toEqual([{ productId: "hangul-workbook", channel: "paypal", email: "a@gmail.com" }]);
  paypal.handlers!.onCancel();
  await screen.findByText("You haven’t paid yet. Press a button to try again.");

  // 카드 양식은 카드 단추 아래에 펼쳐지므로, 카드로 낼 때는 그 자리를 감추지 않는다.
  fireEvent.click(page.container.querySelector("paypal-basic-card-button")!);
  expect(paypal.start).toHaveBeenCalledTimes(2);
  expect(page.container.querySelector<HTMLElement>(".sh-paypal")!.hidden).toBe(false);
  expect(screen.queryByRole("heading", { name: "Finish paying in the PayPal window." })).toBeNull();
  expect(screen.getByRole("checkbox").hasAttribute("disabled")).toBe(true);
  await paypal.handlers!.createOrder();
  page.table[`POST /api/orders/${id}/check`] = json({ order: { ...usd, status: "failed" } });
  await paypal.handlers!.onApprove();
  await screen.findByText(/you weren’t charged/);
  page.table[`POST /api/orders/${id}/check`] = json({ order: { ...usd, status: "paid", paidAt: "2027-01-04T05:25:00Z" } });
  fireEvent.click(button);
  await paypal.handlers!.createOrder();
  await paypal.handlers!.onApprove();
  await screen.findByRole("heading", { level: 1, name: "Your files are ready." });
  expect(window.location.pathname).toBe("/en/done");
  expect(page.container.textContent).toContain("Once a download starts, we can’t refund a change of mind.");
  expect(page.container.textContent).toContain("Paid withPayPal");
  expect(page.container.textContent).not.toMatch(/paddle|tax included/i);
});

it("페이팔이 살펴보는 결제는 기다리라고 하고, 주문을 못 만들면 까닭을 알린다", async () => {
  paypal.card = false;
  const page = open("/en/order", { "POST /api/orders": json({ error: "too_many" }, 429) });
  await appears("paypal-button");
  expect(page.container.textContent).not.toMatch(/debit or credit card/);
  type(/^Email/, "a@gmail.com");
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(page.container.querySelector("paypal-button")!);
  await expect(paypal.handlers!.createOrder()).rejects.toThrow();
  paypal.handlers!.onError(new Error("x"));
  await screen.findByText(/too many orders today/);
  cleanup();
  open(`/en/done?paymentId=${id}`, { [`POST /api/orders/${id}/check`]: json({ order: { ...usd, pending: true } }) });
  await screen.findByRole("heading", { level: 1, name: "PayPal is reviewing your payment." }, { timeout: 6000 });
}, 10_000);
