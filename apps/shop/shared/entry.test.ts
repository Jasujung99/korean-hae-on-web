import { expect, it } from "vitest";
import { englishEntry } from "./entry.ts";

const from = (country: string | null | undefined, path = "/", headers: Record<string, string> = {}) => englishEntry(new Request(`https://shop.example${path}`, { headers }), country);

it.each([["KR", null], ["ID", "/en"], ["T1", "/en"], [null, "/en"], [undefined, "/en"]])("접속한 나라 %s → %s", (country, to) => {
  // 방문자가 붙일 수 있는 머리글은 보지 않는다.
  expect(from(country, "/", { "cf-ipcountry": "KR" })).toBe(to);
});

it("해외에서도 한국어를 고르면 한국어 화면에 머문다", () => {
  expect(from("ID", "/?lang=ko")).toBeNull();
  expect(from("ID", "/", { "sec-fetch-site": "same-origin" })).toBeNull();
  expect(from("ID", "/", { "sec-fetch-site": "cross-site" })).toBe("/en");
});

it("주소에 붙은 값은 그대로 넘긴다", () => {
  expect(from("US", "/?utm_source=threads")).toBe("/en?utm_source=threads");
});
