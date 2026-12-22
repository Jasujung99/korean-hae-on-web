// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseListeningTest, parseTest } from "../../../content/listening-test.ts";
import { teacherApi } from "../../preview/api";
import { ListeningTestScreen } from "./ListeningTestScreen";
import { TestListScreen } from "./TestListScreen";

const explanation = { translations_en: ["first line", "second line"], ko: "해설 글", en: "why" };
const test = parseListeningTest({
  id: "jcj-dictation-01",
  title: "듣기 시험 1",
  items: [
    { no: 1, type: "multi", sentences: ["A: 질문?", "B: {} 말고 {}."], answer: ["하나", "둘"], accept: [["한나"], ["두울", "두을"]], note: "메모", explanation },
    { no: 2, type: "shared", sentences: ["{}도.", "또 {}."], answer: "셋", accept: [], note: "", explanation },
  ],
});

const open = (path = "/teach/test/jcj-dictation-01") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/teach/test" element={<TestListScreen />} />
        <Route path="/teach/test/:id" element={<ListeningTestScreen />} />
      </Routes>
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.spyOn(teacherApi, "listeningTest").mockResolvedValue({ test, audio: { "1-1": "/a" } });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("hides answers until asked and scores each blank", async () => {
  open();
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
  open();
  fireEvent.click(await screen.findByRole("button", { name: "시험지" }));
  const paper = screen.getByRole("article", { name: "시험지" }).textContent ?? "";
  for (const secret of ["하나", "둘 ", "셋", "해설", "first line", "메모"]) expect(paper).not.toContain(secret);
  expect(paper).toContain("말고");
});

it("prints answers with explanations, and teacher notes only when chosen", async () => {
  open();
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

it("opens a test from the list, and keeps the old paper link", async () => {
  vi.spyOn(teacherApi, "listeningTests").mockResolvedValue({
    tests: [{ id: "jcj-test-02", title: "듣기 시험 2", questions: 25, listening: 8, minutes: 60, problem: false }],
  });
  open("/teach/test");
  const link = await screen.findByRole("link", { name: /듣기 시험 2/ });
  expect(link.textContent).toContain("25문항 · 듣기 8, 읽기·쓰기 17 · 약 60분");
  fireEvent.click(link);
  await screen.findByRole("link", { name: /시험 목록/ });
  expect(teacherApi.listeningTest).toHaveBeenLastCalledWith("jcj-test-02");
  cleanup();

  open("/teach/test?view=paper");
  expect(await screen.findByRole("article", { name: "시험지" })).toBeTruthy();
  expect(teacherApi.listeningTest).toHaveBeenLastCalledWith("jcj-dictation-01");
});

const cast = { 여자: { voice: "Leda", style: "calm" } };
const why = { ko: "풀이 글", en: "because" };
const sets = parseTest({
  id: "jcj-test-02",
  title: "듣기 시험 2",
  minutes: 60,
  pointsEach: 4,
  sets: [
    {
      section: "listening",
      instruction: "들으세요.",
      audio: { plays: 2, lines: [{ speaker: "여자", text: "비밀 대본이에요.", en: "script" }], cast },
      questions: [{ no: 1, format: "choice", prompt: "고르세요.", choices: ["사과", "포도"], answer: [2], accept: [], note: "메모", explanation: why }],
    },
    {
      section: "paper",
      instruction: "읽으세요.",
      passage: { text: "글\n| 품목 | 시간 |\n|---|---|\n| 상자 | 저녁 |", en: "text" },
      questions: [
        { no: 2, format: "short", prompt: "{}와 {}", choices: [], answer: ["하늘", "바다"], accept: [["허늘"], []], explanation: why },
        { no: 3, format: "write", prompt: "쓰세요.", choices: [], answer: ["모범 글"], accept: [], rubric: "기준 글", explanation: why },
      ],
    },
  ],
});

it("scores a set test by points", async () => {
  vi.mocked(teacherApi.listeningTest).mockResolvedValue({ test: sets, audio: {} });
  open("/teach/test/jcj-test-02");
  await screen.findByText("고르세요.");
  expect(screen.queryByText("비밀 대본이에요.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "대본 보기" }));
  expect(screen.getByText("비밀 대본이에요.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "정답 보기" }));
  fireEvent.click(within(screen.getByRole("group", { name: "② 포도 채점" })).getByText("맞음"));
  fireEvent.click(screen.getByRole("button", { name: "다음" }));
  expect(screen.getByRole("table").textContent).toContain("상자저녁");
  fireEvent.click(screen.getByRole("button", { name: "정답 보기" }));
  fireEvent.click(within(screen.getByRole("group", { name: "하늘 채점" })).getByText("맞음"));
  fireEvent.click(within(screen.getByRole("group", { name: "바다 채점" })).getByText("틀림"));
  fireEvent.click(screen.getByRole("button", { name: "다음" }));
  fireEvent.click(screen.getByRole("button", { name: "정답 보기" }));
  fireEvent.click(screen.getByRole("button", { name: "3점" }));
  expect(screen.getByText("9 / 12점")).toBeTruthy();
  expect(screen.getByRole("button", { name: "2번 2점" })).toBeTruthy();
});

it("scores a dictation word by word, and prints a shared instruction once", async () => {
  const line = (text: string) => ({ plays: 2, lines: [{ speaker: "여자", text, en: "" }], cast });
  const row = { format: "short", prompt: "{}", choices: [], accept: [[]], explanation: why };
  const test = parseTest({
    id: "jcj-test-03",
    title: "듣기 시험 3",
    pointsEach: 4,
    sets: [
      { section: "listening", instruction: "쓰세요.", audio: line("비가 와요."), questions: [{ ...row, no: 1, answer: ["비가"] }] },
      { section: "listening", instruction: "", audio: line("눈이 와요."), questions: [{ ...row, no: 2, answer: ["눈이 와요."], points: 6, dictation: true }] },
    ],
  });
  vi.mocked(teacherApi.listeningTest).mockResolvedValue({ test, audio: {} });
  open("/teach/test/jcj-test-03");
  fireEvent.click(await screen.findByRole("button", { name: "2번" }));
  expect(screen.getByText("[2] 쓰세요.")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "정답 보기" }));
  fireEvent.click(within(screen.getByRole("group", { name: "눈이 채점" })).getByText("맞음"));
  fireEvent.click(within(screen.getByRole("group", { name: "와요. 채점" })).getByText("틀림"));
  expect(screen.getByText("3 / 10점")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "시험지" }));
  const paper = screen.getByRole("article", { name: "시험지" }).textContent ?? "";
  expect(paper).toContain("다만 2번은 6점이에요.");
  expect(paper).toContain("[1~2] 쓰세요. (두 번 들려줍니다.)");
  expect(paper.split("쓰세요.").length).toBe(2);
});

it("prints the reading part of a set test on its own", async () => {
  vi.mocked(teacherApi.listeningTest).mockResolvedValue({ test: sets, audio: {} });
  open("/teach/test/jcj-test-02?view=paper");
  const paper = await screen.findByRole("article", { name: "시험지" });
  expect(paper.textContent).toContain("고르세요.");
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "출력할 부분" })).getByLabelText("읽기·쓰기만"));
  const reading = screen.getByRole("article", { name: "시험지" }).textContent ?? "";
  expect(reading).not.toContain("고르세요.");
  expect(reading).not.toContain("들으세요.");
  expect(reading).toContain("듣기 시험 2 · 읽기·쓰기");
  expect(reading).toContain("[2~3] 읽으세요.");
  expect(reading).toContain("읽기·쓰기 2문항(2~3번)");
  expect(reading).toContain("/ 8");
  expect(reading).not.toContain("시험 시간");
  fireEvent.click(screen.getByLabelText("듣기만"));
  const listening = screen.getByRole("article", { name: "시험지" }).textContent ?? "";
  expect(listening).toContain("고르세요.");
  expect(listening).not.toContain("읽으세요.");
});

it("prints the answers of one part on their own", async () => {
  vi.mocked(teacherApi.listeningTest).mockResolvedValue({ test: sets, audio: {} });
  open("/teach/test/jcj-test-02?view=answers");
  const whole = (await screen.findByRole("article", { name: "정답·해설지" })).textContent ?? "";
  expect(whole).toContain("비밀 대본이에요.");
  fireEvent.click(within(screen.getByRole("radiogroup", { name: "출력할 부분" })).getByLabelText("읽기·쓰기만"));
  const reading = screen.getByRole("article", { name: "정답·해설지" }).textContent ?? "";
  expect(reading).toContain("듣기 시험 2 · 읽기·쓰기 정답과 해설");
  expect(reading).not.toContain("비밀 대본이에요.");
  expect(reading).not.toContain("포도");
  expect(reading).toContain("하늘");
  expect(within(screen.getByRole("list", { name: "정답 모음" })).getAllByRole("listitem")).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "시험지" }));
  expect(screen.getByRole("article", { name: "시험지" }).textContent).toContain("듣기 시험 2 · 읽기·쓰기");
});

it("offers no part choice when a test has only one part", async () => {
  const line = { plays: 1, lines: [{ speaker: "여자", text: "비가 와요.", en: "" }], cast };
  const test = parseTest({
    id: "jcj-test-09",
    title: "듣기만",
    pointsEach: 4,
    sets: [{ section: "listening", instruction: "쓰세요.", audio: line, questions: [{ no: 1, format: "short", prompt: "{}", choices: [], answer: ["비가"], accept: [[]], explanation: why }] }],
  });
  vi.mocked(teacherApi.listeningTest).mockResolvedValue({ test, audio: {} });
  open("/teach/test/jcj-test-09?view=paper");
  await screen.findByRole("article", { name: "시험지" });
  expect(screen.queryByRole("radiogroup", { name: "출력할 부분" })).toBeNull();
});

it("keeps answers and the script off the set test paper", async () => {
  vi.mocked(teacherApi.listeningTest).mockResolvedValue({ test: sets, audio: {} });
  open("/teach/test/jcj-test-02?view=paper");
  const paper = (await screen.findByRole("article", { name: "시험지" })).textContent ?? "";
  for (const secret of ["비밀", "하늘", "바다", "모범", "기준 글", "풀이", "메모", "정답"]) expect(paper).not.toContain(secret);
  fireEvent.click(screen.getByRole("button", { name: "정답·해설지" }));
  const sheet = screen.getByRole("article", { name: "정답·해설지" }).textContent ?? "";
  for (const text of ["비밀 대본이에요.", "정답: ② 포도", "하늘 — 이것도 맞아요: 허늘", "모범 글", "기준 글", "풀이 글"]) expect(sheet).toContain(text);
});
