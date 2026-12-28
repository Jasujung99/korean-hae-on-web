// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PayChannel, Place, ShopView } from "../shared/api.ts";
import { products } from "../shared/products.ts";

vi.stubGlobal("__BUSINESS__", { number: "000-00-00000" });
vi.stubGlobal("__SHOP_OPEN__", true);
const { Checkout } = await import("./Checkout.tsx");
const { App } = await import("./App.tsx");

const kg: PayChannel = { id: "inicis", name: "KG이니시스", blockedCards: "", kind: "portone" };
const nice: PayChannel = { id: "nice", name: "나이스정보통신", blockedCards: "", kind: "portone" };
const paddle: PayChannel = { id: "paddle", name: "패들", blockedCards: "", kind: "paddle" };
const view = (channels: PayChannel[], place: Place): ShopView => ({ mode: "test", products, channels, place });
const show = (shop: ShopView | null) => render(<Checkout product={products[0]!} shop={shop} onPaid={() => {}} />);
const pay = (name: string) => screen.queryByRole("button", { name });
afterEach(cleanup);

it("한국에서는 원화만 보이고, 링크로 해외 카드에 바꿨다가 돌아온다", () => {
  const { container } = show(view([kg, nice, paddle], "korea"));
  expect(pay("11,900원 결제하기")).toBeTruthy();
  expect(container.textContent).not.toContain("US$");
  expect(screen.getByRole("radio", { name: "나이스정보통신" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /해외 카드나 PayPal로 결제하기/ }));
  expect(pay("US$12 결제하기 · Pay now")).toBeTruthy();
  expect(screen.queryByLabelText(/휴대폰 번호/)).toBeNull();
  expect(screen.queryByRole("radio")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /한국 카드로 결제하기/ }));
  expect(pay("11,900원 결제하기")).toBeTruthy();
  expect(screen.getByLabelText(/휴대폰 번호/)).toBeTruthy();
});

it("해외에서는 달러만 보이고, 구매자 칸 없이 패들 주문을 만든다", async () => {
  const send = vi.fn(async () => Response.json({ error: "pay_failed" }, { status: 502 }));
  vi.stubGlobal("fetch", send);
  const { container } = show(view([kg, paddle], "abroad"));
  expect(container.textContent).not.toContain("11,900");
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(pay("US$12 결제하기 · Pay now")!);
  await vi.waitFor(() => expect(send).toHaveBeenCalled());
  const [, init] = send.mock.calls[0] as unknown as [string, RequestInit];
  expect(JSON.parse(String(init.body))).toMatchObject({ productId: "hangul-workbook", channel: "paddle" });
});

it("한쪽 결제만 있거나 결제를 닫았으면 바꾸는 링크가 없다", () => {
  show(view([kg], "abroad"));
  expect(pay("11,900원 결제하기")).toBeTruthy();
  expect(screen.queryByRole("button", { name: /카드/ })).toBeNull();
  cleanup();
  show(null);
  expect(screen.queryByRole("button", { name: /카드/ })).toBeNull();
  expect(pay("결제 준비 중이에요")!.hasAttribute("disabled")).toBe(true);
});

it.each<[string, () => Response, string, string]>([
  ["한국", () => Response.json(view([kg, paddle], "korea")), "11,900원", "US$"],
  ["해외", () => Response.json(view([kg, paddle], "abroad")), "US$12", "11,900"],
  ["패들이 없는 해외", () => Response.json(view([kg], "abroad")), "11,900원", "US$"],
  ["나라를 모름", () => Response.json({ error: "server" }, { status: 500 }), "US$12", "11,900"],
])("상품 페이지 가격: %s", async (_name, answer, shown, hidden) => {
  vi.stubGlobal("fetch", vi.fn(async () => answer()));
  window.history.replaceState(null, "", "/");
  const { container } = render(<App />);
  // 나라를 알기 전에는 어느 가격도 보이지 않는다.
  expect(container.querySelectorAll(".sh-cost strong:not(.is-waiting)")).toHaveLength(0);
  await vi.waitFor(() => expect(container.querySelector(".is-waiting")).toBeNull());
  expect(container.querySelector(".sh-cost")!.textContent).toContain(shown);
  expect(container.textContent).not.toContain(hidden);
});
