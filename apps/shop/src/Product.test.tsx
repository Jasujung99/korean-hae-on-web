// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { products } from "../shared/products.ts";

vi.stubGlobal("__BUSINESS__", { number: "000-00-00000", phone: "000-0000-0000", email: "shop@example.com" });
vi.stubGlobal("__SHOP_OPEN__", true);
const { Product } = await import("./Product.tsx");
const { ProductEn } = await import("./en/Product.tsx");
const show = () => render(<Product product={products[0]!} />).container;
const showEn = () => render(<ProductEn product={products[0]!} />).container;

beforeAll(() => {
  // jsdom에는 창을 여닫고 스크롤하는 동작이 없다.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  Element.prototype.scrollTo = () => {};
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("본문의 구매 단추마다 환불 제한이 곁에 있고, 가격은 한 가지만 보인다", () => {
  const container = show();
  const blocks = [...container.querySelectorAll('a[href="/order"]')].map((link) => link.closest<HTMLElement>(".sh-buy, .sh-close, .sh-bar")!);
  expect(blocks.map((block) => block.className)).toEqual(["sh-buy", "sh-close", "sh-bar"]);
  for (const block of blocks.slice(0, 2)) expect(block.textContent).toContain("파일을 받기 시작하면 단순 변심 환불이 되지 않아요.");
  expect(within(blocks[0]!).getByRole("link", { name: "환불 규정" }).getAttribute("href")).toBe("/refund");
  for (const block of blocks) expect(block.textContent).toContain("11,900원");
  expect(container.textContent).not.toContain("US$");
});

it("영어판도 구매 단추마다 환불 기준이 곁에 있고, 7일이나 원화가 섞이지 않는다", () => {
  const container = showEn();
  const blocks = [...container.querySelectorAll('a[href="/en/order"]')].map((link) => link.closest<HTMLElement>(".sh-buy, .sh-close, .sh-bar")!);
  expect(blocks.map((block) => block.className)).toEqual(["sh-buy", "sh-close", "sh-bar"]);
  for (const block of blocks.slice(0, 2)) expect(block.textContent).toContain("Full refund within 14 days if you haven’t downloaded a file.");
  for (const block of blocks) expect(block.textContent).toContain("US$12");
  expect(container.textContent).not.toMatch(/7 days|11,900|Paddle|tax included/i);
  expect(container.querySelectorAll(".sh-thumbs button")).toHaveLength(8);
});

it("미리 보기는 약속한 여덟 쪽을 획순부터 표지까지 차례로 보여 주고 끝에서 처음으로 돌아온다", () => {
  const container = show();
  expect([...container.querySelectorAll(".sh-thumbs button")].map((button) => button.textContent)).toEqual(["획순", "모음", "자음", "글자 1", "글자 2", "단어", "문장", "표지"]);
  const viewer = screen.getByLabelText<HTMLDialogElement>("쪽 그림 크게 보기", { selector: "dialog" });
  fireEvent.click(screen.getByRole("button", { name: /^1쪽 .* 크게 보기$/ }));
  expect(viewer.open).toBe(true);
  expect(viewer.textContent).toContain("미리보기 8/8");
  const seen = Array.from({ length: 8 }, () => {
    fireEvent.keyDown(viewer, { key: "ArrowRight" });
    return Number(/(\d+)쪽 ·/.exec(viewer.textContent!)![1]);
  });
  expect(seen).toEqual([5, 3, 8, 14, 17, 22, 28, 1]);
  fireEvent.click(within(viewer).getByRole("button", { name: "닫기" }));
  expect(viewer.open).toBe(false);
});

it("꼭 알려야 하는 내용은 펼치지 않아도 보이고, 자세한 내용도 빠지지 않는다", () => {
  const info = show().querySelector("#info")!;
  const always = [...info.querySelectorAll(".sh-fact > :first-child")].map((row) => row.textContent).join("\n");
  for (const text of ["A4와 Letter", "33쪽", "4.6MB", "프린터", "1년", "입금을 확인하면", "7일 안에 전액 환불", "단순 변심으로는 환불되지 않아요", "한 학급", "해움한국어", "000-0000-0000", "shop@example.com"]) expect(always).toContain(text);
  for (const text of ["배송은 없어요", "3개월", "30일", "3영업일", "미성년자", "다시 팔거나", "2026년 12월", "공공누리 제1유형", "조선일보사"]) expect(info.textContent).toContain(text);
});

it.each([["한국어", show], ["영어", showEn]])("그림이 빠진 곳이 없다: %s", (_name, draw) => {
  const container = draw();
  expect(container.textContent).not.toContain("undefined");
  const pictures = [...container.querySelectorAll("img")];
  expect(pictures.length).toBeGreaterThan(24);
  for (const img of pictures) expect(img.getAttribute("src")).toMatch(/\.(webp|svg)$|^data:image\/svg/);
});
