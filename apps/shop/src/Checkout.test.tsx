// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PayChannel, ShopView } from "../shared/api.ts";
import { products } from "../shared/products.ts";

vi.stubGlobal("__BUSINESS__", { company: "해움한국어 (해온한국어)", number: "000-00-00000", mailOrder: "신고 후 표시", phone: "000-0000-0000", email: "shop@example.com", ownerEn: "Test Owner" });
vi.stubGlobal("__SHOP_OPEN__", true);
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
  ["/refund", "ko", "결제한 날부터 7일", "14 days", "/refund", "/en/refund"],
  ["/en/refund", "en", "14 days", "결제한 날부터 7일", "/refund", "/en/refund"],
  ["/en/terms", "en", "Merchant of Record", "제1조", "/terms", "/en/terms"],
  ["/en/privacy", "en", "Hostinger Pte. Ltd.", "개인정보 보호법", "/privacy", "/en/privacy"],
  ["/en/nothing", "en", "Page not found.", "없는 주소", "/?lang=ko", "/en"],
])("주소 %s의 말과 가격", (path, lang, shown, hidden, ko, en) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(view(kg, paddle))));
  window.history.replaceState(null, "", path);
  const { container } = render(<App />);
  expect(document.documentElement.lang).toBe(lang);
  const main = container.querySelector("main")!.textContent!;
  expect(main).toContain(shown);
  expect(main).not.toContain(hidden);
  expect(container.textContent).not.toMatch(/undefined|\{\{/);
  expect([...container.querySelectorAll(".sh-lang a")].map((link) => link.getAttribute("href"))).toEqual([ko, en]);
  if (lang === "en") {
    // 영어 화면의 안쪽 링크는 말을 바꾸는 것 말고 모두 영어 화면으로 간다.
    const out = [...container.querySelectorAll('a[href^="/"]:not(.sh-lang a):not([href="/terms"])')].map((link) => link.getAttribute("href"));
    expect(out.filter((href) => !/^\/en(\/|$)/.test(href!))).toEqual([]);
    expect(container.querySelector("footer")!.textContent).toContain("Paddle.com is the Merchant of Record for all our orders.");
  }
});
