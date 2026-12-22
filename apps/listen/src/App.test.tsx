// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MeView } from "./api.ts";
import { App } from "./App.tsx";

const base: MeView = { label: "", limit: 1000, used: 100, remaining: 900, dailyLimit: 10, remainingToday: 0, paused: false, resetsOn: "2027-01-01", voices: [] };
let view: MeView;
let reads: number;

beforeEach(() => {
  view = base;
  reads = 0;
  vi.stubGlobal("fetch", async (path: string) => {
    if (path !== "/api/me") throw new Error("unexpected " + path);
    reads += 1;
    return Response.json(view);
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const comeBack = async () => {
  // 화면이 뜬 직후라면 이벤트를 듣기 시작하는 effect가 아직일 수 있다.
  await act(async () => {});
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
};

it("rereads the share when the listener comes back to the page", async () => {
  render(<App />);
  expect(await screen.findByText("오늘 몫을 다 썼어요.")).toBeTruthy();
  view = { ...base, remainingToday: 10 };
  await comeBack();
  await vi.waitFor(() => expect(screen.queryByText("오늘 몫을 다 썼어요.")).toBeNull());
  view = { ...base, paused: true };
  await comeBack();
  expect(await screen.findByText("지금은 새로 만들 수 없어요.")).toBeTruthy();
});

it("rereads once when the day changes while the page stays open", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-21T07:58:30Z") });
  render(<App />);
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(reads).toBe(1);
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(reads).toBe(1);
  view = { ...base, remainingToday: 10 };
  await act(() => vi.advanceTimersByTimeAsync(180_000));
  expect(reads).toBe(2);
  expect(screen.queryByText("오늘 몫을 다 썼어요.")).toBeNull();
});

it("rereads when the voice picker opens while blocked", async () => {
  render(<App />);
  await screen.findByText("오늘 몫을 다 썼어요.");
  view = { ...base, remainingToday: 10 };
  await act(async () => void fireEvent.click(screen.getByRole("button", { name: /목소리 바꾸기/ })));
  expect(reads).toBe(2);
});

it("spends a turn on a sample only when the listener asks to make one", async () => {
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue(undefined);
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL() {} }));
  const row = { id: "v1", name: "저녁 낭독", recipe: { g: 1, a: 2, s: 0, adj: [-1, 1, 0, 0] } };
  view = { ...base, remainingToday: 10, voices: [row] as MeView["voices"] };
  const asked: Array<{ stored?: boolean; text?: string; recipe: { a: number; adj: number[] } }> = [];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path !== "/api/sample") return Response.json(view);
    const body = JSON.parse(String(init?.body)) as (typeof asked)[number];
    asked.push(body);
    if (body.stored) return new Response(null, { status: 204 });
    return new Response("wav", { headers: { "x-listen-remaining": "860", "x-listen-remaining-today": "9" } });
  });
  render(<App />);

  // 첫 화면: 저장한 목소리를 골라도, 맛보기를 눌러도 만들지 않는다.
  fireEvent.click(await screen.findByRole("button", { name: "저녁 낭독" }));
  expect(await screen.findByRole("button", { name: "만들어 듣기" })).toBeTruthy();

  // 목소리 고르기: 나이대·높이를 눌러도 만들지 않는다. 따뜻함은 고를 수 없다.
  fireEvent.click(screen.getByRole("button", { name: /목소리 바꾸기/ }));
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.queryByRole("group", { name: "따뜻함" })).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "20대" }));
  fireEvent.click(within(dialog.getByRole("group", { name: "높이" })).getByRole("button", { name: "높게" }));
  const make = await dialog.findByRole("button", { name: "만들어 듣기" });
  expect(asked.every((body) => body.stored)).toBe(true);
  expect(asked.at(-1)!.recipe).toMatchObject({ a: 0, adj: [2, 1, 0, 0] });

  fireEvent.click(make);
  expect(await dialog.findByText(/만들어 둔 소리예요/)).toBeTruthy();
  expect(asked.filter((body) => !body.stored)).toHaveLength(1);
  expect(await screen.findByText(/오늘 9번, 이번 달/)).toBeTruthy();
});
