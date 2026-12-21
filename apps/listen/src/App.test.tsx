// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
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
