// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_RECIPE } from "../shared/voices.ts";
import type { WorkSummary } from "../shared/works.ts";
import type { MeView } from "./api.ts";
import { App } from "./App.tsx";
import { madeOn, lengthText, sizeText } from "./format.ts";

const me: MeView = { label: "", limit: 9000, used: 0, remaining: 9000, dailyLimit: 10, remainingToday: 2, paused: false, resetsOn: "2027-01-01", voices: [] };
const row = (patch: Partial<WorkSummary>): WorkSummary => ({
  id: "a",
  title: "비가 왔다.",
  recipe: DEFAULT_RECIPE,
  chars: 700,
  partCount: 2,
  madeCount: 2,
  madeChars: 700,
  bytes: 8000 * 296,
  createdAt: "2026-12-19T03:00:00Z",
  ...patch,
});
let works: WorkSummary[];
let clicked: string[];

beforeEach(() => {
  window.history.replaceState(null, "", "/");
  works = [row({}), row({ id: "b", title: "눈이 왔다.", partCount: 5, madeCount: 1, madeChars: 300, chars: 1700, bytes: 8000 * 60 })];
  clicked = [];
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/me") return Response.json(me);
    if (path === "/api/works") return Response.json({ works });
    const removed = /^\/api\/works\/(\w+)\/delete$/.exec(path)?.[1];
    if (!removed) throw new Error("unexpected " + path);
    works = works.filter((work) => work.id !== removed);
    return Response.json({ ok: true });
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(new URL(this.href).pathname);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openHistory() {
  render(<App />);
  fireEvent.click(await screen.findByRole("button", { name: "작업 내역" }));
  await screen.findByRole("button", { name: "비가 왔다." });
}

it("downloads a finished sound and any text straight away", async () => {
  await openHistory();
  fireEvent.click(screen.getByRole("button", { name: "비가 왔다. 소리 받기" }));
  fireEvent.click(screen.getByRole("button", { name: "눈이 왔다. 글 받기" }));
  await waitFor(() => expect(clicked.slice().sort()).toEqual(["/api/works/a/sound", "/api/works/b/text"]));
  expect(screen.getAllByText("받고 있어요")).toHaveLength(2);
});

it("asks before downloading an unfinished sound, and offers only what is made when today's share is short", async () => {
  await openHistory();
  fireEvent.click(screen.getByRole("button", { name: "눈이 왔다. 소리 받기" }));
  expect(await screen.findByRole("dialog", { name: "오늘은 다 만들 수 없어요" })).toBeTruthy();
  expect(clicked).toEqual([]);
  expect(screen.queryByRole("button", { name: /마저 만들기/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "지금까지 만든 것만 받기" }));
  await waitFor(() => expect(clicked).toEqual(["/api/works/b/sound"]));
});

it("deletes only after asking, and the back button returns to the text screen", async () => {
  await openHistory();
  fireEvent.click(screen.getByRole("button", { name: "비가 왔다. 지우기" }));
  fireEvent.click(await screen.findByRole("button", { name: "그대로 두기" }));
  expect(works).toHaveLength(2);
  for (const title of ["비가 왔다.", "눈이 왔다."]) {
    fireEvent.click(screen.getByRole("button", { name: `${title} 지우기` }));
    fireEvent.click(await screen.findByRole("button", { name: "지우기" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: title })).toBeNull());
  }
  expect(works).toEqual([]);
  expect(await screen.findByText("아직 만든 소리가 없어요.")).toBeTruthy();
  window.history.back();
  expect(await screen.findByRole("textbox")).toBeTruthy();
});

it("writes lengths, sizes and days the way people say them", () => {
  expect([lengthText(296), lengthText(60), lengthText(3720), lengthText(0)]).toEqual(["4분 56초", "1분", "1시간 2분", "1초"]);
  expect([sizeText(2_368_000), sizeText(12_400_000), sizeText(10)]).toEqual(["2.4MB", "12MB", "0.1MB"]);
  const now = new Date(2026, 11, 21, 18, 0);
  expect(madeOn(new Date(2026, 11, 21, 15, 5).toISOString(), now)).toBe("오늘 오후 3:05");
  expect(madeOn(new Date(2026, 11, 19).toISOString(), now)).toBe("12월 19일");
  expect(madeOn(new Date(2025, 11, 19).toISOString(), now)).toBe("2025년 12월 19일");
});
