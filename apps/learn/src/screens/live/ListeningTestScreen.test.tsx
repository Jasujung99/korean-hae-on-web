// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseListeningTest } from "../../../content/listening-test.ts";
import { teacherApi } from "../../preview/api";
import { ListeningTestScreen } from "./ListeningTestScreen";

const explanation = { translations_en: ["first line", "second line"], ko: "해설 글", en: "why" };
const test = parseListeningTest({
  id: "jcj-dictation-01",
  title: "듣기 시험 1",
  items: [
    { no: 1, type: "multi", sentences: ["A: 질문?", "B: {} 말고 {}."], answer: ["하나", "둘"], accept: [["한나"], ["두울", "두을"]], note: "메모", explanation },
    { no: 2, type: "shared", sentences: ["{}도.", "또 {}."], answer: "셋", accept: [], note: "", explanation },
  ],
});

beforeEach(() => {
  vi.spyOn(teacherApi, "listeningTest").mockResolvedValue({ test, audio: { "1-1": "/a" } });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("hides answers until asked and scores each blank", async () => {
  render(<MemoryRouter><ListeningTestScreen /></MemoryRouter>);
  await screen.findByText("듣기 시험 1");
  expect(screen.queryByText("하나")).toBeNull();
  expect(screen.queryByText("해설 글")).toBeNull();
  expect(screen.getByText("아직 음원이 없는 문장이 3개 있어요.")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "정답 보기" }));
  expect(screen.getByText("해설 글")).toBeTruthy();
  fireEvent.click(within(screen.getByRole("group", { name: "하나 채점" })).getByText("맞음"));
  fireEvent.click(within(screen.getByRole("group", { name: "둘 채점" })).getByText("틀림"));
  expect(screen.getByText("1 / 3")).toBeTruthy();
  expect(screen.getByRole("button", { name: "1번 틀림" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "다음" }));
  expect(screen.queryByText("셋")).toBeNull();
});

it("prints a paper without answers", async () => {
  render(<MemoryRouter><ListeningTestScreen /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "시험지" }));
  const paper = screen.getByRole("article", { name: "시험지" }).textContent ?? "";
  for (const secret of ["하나", "둘 ", "셋", "해설", "first line", "메모"]) expect(paper).not.toContain(secret);
  expect(paper).toContain("말고");
});

it("prints answers with explanations, and teacher notes only when chosen", async () => {
  render(<MemoryRouter><ListeningTestScreen /></MemoryRouter>);
  fireEvent.click(await screen.findByRole("button", { name: "정답·해설지" }));
  const sheet = () => screen.getByRole("article", { name: "정답·해설지" }).textContent ?? "";
  for (const text of ["하나 / 둘", "하나 말고 둘.", "셋도.", "해설 글", "first line", "why"]) expect(sheet()).toContain(text);
  expect(sheet()).not.toContain("메모");
  expect(screen.getByText("① 하나 — 이것도 맞아요: 한나")).toBeTruthy();
  expect(screen.getByText("② 둘 — 이것도 맞아요: 두울, 두을")).toBeTruthy();

  fireEvent.click(screen.getByLabelText("선생님용 설명"));
  expect(sheet()).toContain("메모");
  fireEvent.click(screen.getByLabelText("영어 번역과 해설"));
  for (const text of ["first line", "why"]) expect(sheet()).not.toContain(text);
  expect(sheet()).toContain("해설 글");
});
