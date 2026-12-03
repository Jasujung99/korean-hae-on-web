// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import type { AnswerResult, CoreProgressView, CourseView, SessionView } from "../../../server/preview/contract.ts";

const fixtures = vi.hoisted(() => {
  const progress: CoreProgressView = {
    stage1Done: false,
    stages: [
      { no: 1, seen: 8, total: 26, firstUnseen: "w-next" },
      { no: 2, seen: 0, total: 21, firstUnseen: "w-s2" },
      { no: 3, seen: 0, total: 23, firstUnseen: "w-s3" },
      { no: 4, seen: 0, total: 19, firstUnseen: "w-s4" },
      { no: 5, seen: 0, total: 14, firstUnseen: "w-s5" },
    ],
    seen: 8,
    total: 103,
    allSeen: false,
    history: { days: 3, todayCards: 8, quizRounds: 0 },
  };
  const course: CourseView = {
    note: "",
    sourceCommit: "",
    roadmapPriority: [],
    progress,
    groups: [
      {
        id: "j_ch_jj",
        order: 1,
        label: "ㅈ · ㅊ · ㅉ",
        choices: ["ㅈ", "ㅊ", "ㅉ"],
        category: "",
        pseudowords: [],
        status: "practice",
        stages: [
          { stage: "Stage 1-A", title: "Stage 1-A", count: 15, samples: ["기차"] },
          { stage: "Stage 1-B", title: "Stage 1-B", count: 11, samples: ["가치"] },
          { stage: "Stage 2", title: "Stage 2", count: 21, samples: [] },
          { stage: "Stage 3", title: "Stage 3", count: 23, samples: [] },
          { stage: "Stage 4", title: "Stage 4", count: 19, samples: [] },
          { stage: "Stage 5", title: "Stage 5", count: 14, samples: [] },
        ],
      },
      {
        id: "s_ss",
        order: 2,
        label: "ㅅ · ㅆ",
        choices: ["ㅅ", "ㅆ"],
        category: "",
        pseudowords: [],
        status: "planned",
        stages: [],
      },
    ],
  };
  const session: SessionView = {
    sessionId: "s-1",
    groupId: "j_ch_jj",
    groupLabel: "ㅈ · ㅊ · ㅉ",
    policyVersion: "v1",
    items: [
      {
        itemId: "item-1",
        choices: [
          { key: "ㅈ", text: "" },
          { key: "ㅊ", text: "" },
          { key: "ㅉ", text: "" },
        ],
        audioRef: null,
        positionLabel: "",
        stage: "",
        slotKind: "",
        kind: "word",
        step: 1,
        stepLabel: "",
        syllableIndex: 1,
        vowel: "ㅏ",
      },
    ],
    answers: [],
    skipped: [],
    finished: false,
    voice: "charon",
    itemKind: "word",
  };
  return { course, progress, session, results: {} as Record<string, AnswerResult> };
});

vi.mock("../../preview/api", () => ({
  previewApi: {
    course: async () => fixtures.course,
  },
}));

vi.mock("../../preview/PracticeContext", () => ({
  usePractice: () => ({
    results: fixtures.results,
    skipped: [] as string[],
    session: fixtures.session,
    ensureSession: () => {},
    startNew: async () => {},
  }),
}));

vi.mock("../../preview/settings", () => ({
  useLearner: () => ({
    me: { learner: { nickname: "알렉세이" } },
  }),
}));

const { CanvasFinish } = await import("./CanvasFinish");

afterEach(() => {
  cleanup();
  fixtures.results = {};
});

function answer(itemId: string, target: "ㅈ" | "ㅊ" | "ㅉ", choice: "ㅈ" | "ㅊ" | "ㅉ"): AnswerResult {
  return {
    itemId,
    choice,
    correct: target === choice,
    answer: { key: target, text: "" },
    countsAsScore: true,
    excludedReason: null,
    answerRef: null,
    choiceRef: null,
    answerText: target,
    choiceText: choice,
    compareKind: "word",
    compareTier: 1,
  };
}

async function renderReport() {
  render(
    <MemoryRouter>
      <CanvasFinish />
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { name: "학습 리포트" });
  await screen.findByRole("region", { name: "본 단어 카드" });
}

describe("CanvasFinish report", () => {
  it("still shows word progress and next steps when there are no quiz answers", async () => {
    await renderReport();
    expect(screen.getByText("아직 기록이 없어요. 듣고 고르기를 먼저 풀어 보세요.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "듣고 고르기" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "본 단어 카드" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "지금까지" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "다음에 할 일" })).toBeInTheDocument();
    expect(screen.queryByText("헷갈린 소리 다시 듣기")).not.toBeInTheDocument();
  });

  it("shows the quiz score and the same progress blocks when there are answers", async () => {
    fixtures.results = {
      "item-1": answer("item-1", "ㅈ", "ㅈ"),
      "item-2": answer("item-2", "ㅊ", "ㅈ"),
    };
    await renderReport();
    expect(screen.queryByText("아직 기록이 없어요. 듣고 고르기를 먼저 풀어 보세요.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "듣고 고르기" })).not.toBeInTheDocument();
    const quiz = screen.getByRole("region", { name: "듣고 고르기 결과" });
    expect(quiz).toHaveTextContent("1");
    expect(quiz).toHaveTextContent("/ 2");
    expect(screen.getByRole("region", { name: "본 단어 카드" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "지금까지" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "다음에 할 일" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /헷갈린 소리 다시 듣기/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /오늘은 끝내기/ })).toBeInTheDocument();
  });
});
