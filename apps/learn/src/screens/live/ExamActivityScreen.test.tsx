// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ExamActivityView, ExamAttempt } from "../../../server/exam-activity.ts";
import { teacherApi } from "../../preview/api";
import { ExamActivityScreen } from "./ExamActivityScreen";
import { TestListScreen } from "./TestListScreen";

const attempt = (row: Partial<ExamAttempt>): ExamAttempt => ({ at: Date.parse("2026-12-28T01:05:00Z"), country: "ID", device: "phone", state: "left", score: null, seconds: null, zone: 0, ...row });
const zones = [4, 1, 0, 0, 0, 0, 0].map((left, index) => ({ reached: index ? 2 : 7, left, seconds: index ? null : 250 }));
const example: ExamActivityView = {
  now: Date.parse("2026-12-28T03:00:00Z"),
  since: "2026-12-27",
  days: 2,
  daily: Array.from({ length: 7 }, (_, index) => ({ day: `2026-12-${22 + index}`, visits: index === 6 ? 20 : 0, submits: index === 6 ? 1 : 0 })),
  steps: { visits: 20, starts: 7, submits: 1, reviews: 0, ends: 0 },
  left: 5,
  open: 1,
  late: 0,
  score: 20,
  seconds: 460,
  kofi: 0,
  mail: 2,
  zones,
  devices: [
    { device: "phone", visits: 18, starts: 6, submits: 1, score: 20, seconds: 460 },
    { device: "pc", visits: 0, starts: 0, submits: 0, score: null, seconds: null },
    { device: "tablet", visits: 2, starts: 1, submits: 0, score: null, seconds: null },
  ],
  sources: [{ name: "스레드", n: 15 }, { name: "바로 들어옴", n: 5 }],
  countries: [{ code: "ID", n: 13 }, { code: "TW", n: 5 }, { code: "T1", n: 1 }, { code: "", n: 1 }],
  attempts: [
    attempt({ state: "submitted", score: 20, seconds: 460, zone: 6 }),
    attempt({ state: "open", country: "TW", device: "tablet" }),
    attempt({ seconds: 27 }),
    attempt({ country: "", zone: 1 }),
  ],
};

const open = (path = "/teach/test/jcj-test-02/activity") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/teach/test" element={<TestListScreen />} />
        <Route path="/teach/test/:id/activity" element={<ExamActivityScreen />} />
      </Routes>
    </MemoryRouter>,
  );
const show = (view: Partial<ExamActivityView> = {}) => vi.spyOn(teacherApi, "examActivity").mockResolvedValue({ ...example, ...view });

beforeEach(() => {
  // jsdom에는 창을 여는 기능이 없다
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("opens only from the test that is public", async () => {
  show();
  const row = { questions: 25, listening: 8, minutes: 60, problem: false };
  vi.spyOn(teacherApi, "listeningTests").mockResolvedValue({ tests: [{ ...row, id: "jcj-test-02", title: "시험 2" }, { ...row, id: "jcj-test-03", title: "시험 3" }] });
  open("/teach/test");
  fireEvent.click(await screen.findByRole("link", { name: "공개 시험 활동 보기" }));
  expect(await screen.findByRole("heading", { name: "공개 시험 활동" })).toBeTruthy();
});

it("says what happened in one line and lists recent attempts", async () => {
  show();
  open();
  expect(await screen.findByText("최근 30일 동안 20회 들어와 7회 시작하고 1회 제출했어요. 1~4번에서 가장 많이 나갔어요.")).toBeTruthy();
  for (const text of ["방문의 35%", "하루 평균 10.0회", "인도네시아 · 휴대폰 · 8분", "대만 · 태블릿 · 1~4번", "인도네시아 · 휴대폰 · 27초 뒤 1~4번에서 나감", "나라 모름 · 휴대폰 · 5~8번에서 나감"]) {
    expect(screen.getByText(text)).toBeTruthy();
  }
});

it("does not turn a few visits into percentages, or one person into 'the most'", async () => {
  show({ steps: { visits: 5, starts: 2, submits: 0, reviews: 0, ends: 0 }, zones: zones.map((zone, index) => ({ ...zone, left: index ? 0 : 1 })) });
  open();
  expect(await screen.findByText("최근 30일 동안 5회 들어와 2회 시작하고 0회 제출했어요.")).toBeTruthy();
  expect(screen.getByText("방문 5회 중 2회")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "들어온 곳 보기" }));
  expect(screen.getByRole("dialog").textContent).not.toContain("%");
});

it("opens the side windows and closes them", async () => {
  show();
  open();
  fireEvent.click((await screen.findAllByRole("button", { name: "자세히 보기" }))[0]!);
  const flow = screen.getByRole("dialog", { name: "시험 경험" });
  for (const text of ["표지만 보고 나감 13회", "시험 중에 나감 5회 · 푸는 중 1회", "해설을 보지 않음 1회"]) expect(within(flow).getByText(text)).toBeTruthy();
  fireEvent.click(within(flow).getByRole("button", { name: "닫기" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  fireEvent.click(screen.getByRole("button", { name: "들어온 곳 보기" }));
  const visit = screen.getByRole("dialog", { name: "방문" });
  expect(within(visit).getByText("나라 모름")).toBeTruthy();
  expect(within(visit).getByText("75%")).toBeTruthy();
  fireEvent.click(within(visit).getByRole("button", { name: "날짜별 숫자 보기" }));
  expect(within(visit).getByRole("rowheader", { name: "12월 28일 (월)" })).toBeTruthy();
  fireEvent.click(within(visit).getByRole("button", { name: "닫기" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "응시 모두 보기" }));
  const list = screen.getByRole("dialog", { name: "응시 기록" });
  fireEvent.click(within(list).getByRole("button", { name: "중간에 나감" }));
  expect(within(list).getAllByRole("listitem")).toHaveLength(2);
});

it("closes once and clears the address when the browser closes the window by itself", async () => {
  show();
  open();
  fireEvent.click(await screen.findByRole("button", { name: "들어온 곳 보기" }));
  const dialog = screen.getByRole<HTMLDialogElement>("dialog");
  fireEvent(dialog, new Event("cancel"));
  dialog.close();
  fireEvent(dialog, new Event("close"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  // 두 번 뒤로 가지 않고 활동 화면에 남는다
  expect(screen.getByRole("heading", { name: "공개 시험 활동" })).toBeTruthy();
  expect(document.documentElement.classList.contains("ea-locked")).toBe(false);
});

it("does not keep a side window over an error or an empty span", async () => {
  const api = show();
  api.mockRejectedValueOnce(new Error("x"));
  open("/teach/test/jcj-test-02/activity?win=flow");
  expect(await screen.findByRole("alert")).toBeTruthy();
  // 주소에서 창을 지우는 이동이 끝나기를 기다린다
  await act(() => new Promise((done) => setTimeout(done, 20)));
  fireEvent.click(screen.getByRole("button", { name: "최근 7일" }));
  expect(await screen.findByText(/최근 7일 동안 20회/)).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("closes the chart bubble when something else is touched, and groups a long list", async () => {
  show({ sources: Array.from({ length: 14 }, (_, index) => ({ name: `site${index}.com`, n: 1 })) });
  open();
  await screen.findByText("그중 답안지 제출");
  expect(screen.getByText("12월 28일 (월), 방문 20회, 제출 1회")).toBeTruthy();
  fireEvent.pointerEnter(document.querySelector(".ea-columns > div")!);
  expect(document.querySelector(".ea-tip")).toBeTruthy();
  fireEvent.pointerDown(document.body);
  expect(document.querySelector(".ea-tip")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "들어온 곳 보기" }));
  expect(screen.getByText("그 밖의 곳 4곳")).toBeTruthy();
});

it("says so when the address is not a public exam", () => {
  const api = show();
  open("/teach/test/constructor/activity");
  expect(screen.getByText("공개한 시험이 아니에요.")).toBeTruthy();
  expect(api).not.toHaveBeenCalled();
});

it("reads again when the span changes, and stays calm with no records or an error", async () => {
  const api = show({ steps: { visits: 0, starts: 0, submits: 0, reviews: 0, ends: 0 }, since: null, attempts: [] });
  open();
  fireEvent.click(await screen.findByRole("button", { name: "최근 7일" }));
  expect(await screen.findByText("최근 7일 동안 들어온 기록이 없어요.")).toBeTruthy();
  expect(api).toHaveBeenLastCalledWith("jcj-test-02", "7");
  api.mockRejectedValue(new Error("x"));
  fireEvent.click(screen.getByRole("button", { name: "전체" }));
  expect((await screen.findByRole("alert")).textContent).toContain("불러오지 못했어요");
});
