// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import type { LearnerDetail, MeView, SessionView, TeacherView, WordView } from "../server/preview/contract.ts";
import { exampleDetail } from "../server/preview/example.ts";
import { LearnRoutes } from "./App";
import { peekInviteToken, resetInviteTokenMemory } from "./join-token";
import { PreviewSettingsProvider } from "./preview/settings";
import type { LearnRuntime } from "./runtime";
import { Shell } from "./shell";

afterEach(() => {
  cleanup();
  resetInviteTokenMemory();
  window.history.replaceState(null, "", "/");
  vi.unstubAllGlobals();
});

const previewSession: SessionView = {
  sessionId: "session-test",
  groupId: "j_ch_jj",
  groupLabel: "ㅈ · ㅊ · ㅉ",
  policyVersion: "balanced-v1",
  items: [
    {
      itemId: "jcj-s1-아차",
      choices: [
        { key: "ㅈ", text: "아자" },
        { key: "ㅊ", text: "아차" },
        { key: "ㅉ", text: "아짜" },
      ],
      audioRef: "ref-a",
      positionLabel: "모음 사이",
      stage: "Stage 1",
      slotKind: "common",
      kind: "pseudo",
      step: null,
      stepLabel: null,
      syllableIndex: 2,
      vowel: "ㅏ",
    },
  ],
  answers: [],
  skipped: [],
  finished: false,
  voice: "Iapetus",
  itemKind: "pseudo",
};

const previewWord: WordView = {
  id: "w-1871",
  word: "모자",
  pos: "명",
  consonant: "ㅈ",
  substage: "1-A",
  positionLabel: "모음 사이",
  gloss: "머리에 쓰는 물건.",
  scene: "외출할 때",
  example: "햇빛이 강해서 모자를 썼어요.",
  related: "모자를 쓰다",
  wordAudioRef: "ref-w",
  voices: [
    { key: "charon", label: "남성", wordRef: "ref-w", exampleRef: "ref-e" },
    { key: "erinome", label: "여성(1)", wordRef: "ref-w2", exampleRef: null },
    { key: "sulafat", label: "여성(2)", wordRef: null, exampleRef: null },
  ],
  exampleAudioRef: "ref-s",
  wordVoice: null,
  exampleVoice: null,
  step: 3,
  stepLabel: "실전 어휘 일반화",
  pairGroupId: null,
  contrastTier: null,
  partners: [],
  dict: null,
  extraExamples: [],
};

const previewDetail: LearnerDetail = {
  ...exampleDetail(),
  learner: {
    id: "learner-1",
    name: "알렉세이",
    languages: "러시아어 · 사전 Русский",
    kind: "learner",
    lastActive: "2026-11-17T01:00:00.000Z",
    days: 1,
    note: "ㅊ을 ㅉ으로 2번 골랐어요",
    activeMs: 120_000,
    medial: { correct: 5, total: 9 },
    initial: { correct: 0, total: 0 },
    audioErrors: 0,
  },
  isExample: false,
};

const me: MeView = {
  learner: { id: "learner-1", nickname: "알렉세이" },
  settings: { style: "proto", items: "pseudo", dictLanguages: ["ru"], practiceVoice: "charon", exampleReading: "spoken" },
  practiceVoices: [],
};

const teacherView: TeacherView = {
  teacher: { displayName: "김해온" },
  inviteOrigin: "http://127.0.0.1:4174",
  learners: [
    {
      id: "learner-1",
      nickname: "알렉세이",
      classLabel: null,
      homeLanguage: "러시아어",
      dictLanguages: ["ru"],
      isTest: false,
      status: "active",
      invite: { status: "used", expiresAt: null, createdAt: null },
      devices: 1,
      summary: previewDetail.learner,
    },
  ],
};

const lifecycleView: TeacherView = {
  ...teacherView,
  learners: [
    teacherView.learners[0]!,
    {
      id: "learner-2",
      nickname: "시험 마리아",
      classLabel: null,
      homeLanguage: "러시아어",
      dictLanguages: ["en"],
      isTest: true,
      status: "active",
      invite: { status: "open", expiresAt: "2026-11-25T00:00:00.000Z", createdAt: "2026-11-22T00:00:00.000Z" },
      devices: 0,
      summary: { ...previewDetail.learner, id: "learner-2", name: "시험 마리아 (시험)" },
    },
    {
      id: "learner-3",
      nickname: "보리스",
      classLabel: "화목 저녁반",
      homeLanguage: "러시아어",
      dictLanguages: ["ru"],
      isTest: false,
      status: "archived",
      invite: { status: "revoked", expiresAt: null, createdAt: null },
      devices: 0,
      summary: { ...previewDetail.learner, id: "learner-3", name: "보리스" },
    },
  ],
};

const unauthorized = { __status: 401, error: "not_connected" };

function stubPreviewApi(routes: Record<string, unknown>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
      const key = `${(init?.method ?? "GET").toUpperCase()} ${url.pathname}`;
      if (key === "POST /api/learn/events") {
        return new Response(JSON.stringify({ accepted: 1, duplicates: 0 }), { status: 200 });
      }
      if (!(key in routes)) return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
      const body = routes[key] as Record<string, unknown>;
      const status = typeof body?.__status === "number" ? body.__status : 200;
      return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    }),
  );
}

function renderAt(path: string, live: boolean) {
  const runtime: LearnRuntime = {
    ready: true,
    api: "ok",
    origin: null,
    screenPreview: live,
    accounts: live,
  };

  return render(
    <MemoryRouter initialEntries={[path]}>
      <PreviewSettingsProvider enabled={live}>
        <Shell runtime={runtime}>
          <LearnRoutes live={live} />
        </Shell>
      </PreviewSettingsProvider>
    </MemoryRouter>,
  );
}

describe("stage 1 shells", () => {
  it("shows the unconnected common address instead of the quiz", () => {
    renderAt("/", false);
    expect(screen.getByRole("heading", { level: 2, name: "연결된 연습이 없습니다." })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /귀를 기울여요/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "개발 미리보기 역할" })).not.toBeInTheDocument();
  });

  it("keeps an invite token in memory and removes it from the address", () => {
    window.history.replaceState(null, "", "/join?from=letter#token=secret-token-value");
    renderAt("/join", false);
    expect(window.location.pathname).toBe("/join");
    expect(window.location.search).toBe("?from=letter");
    expect(window.location.hash).toBe("");
    expect(document.body.textContent).not.toContain("secret-token-value");
    expect(peekInviteToken()).toBe("secret-token-value");
    expect(screen.getByRole("button", { name: "이 기기에서 시작하기" })).toBeDisabled();
    expect(screen.getByRole("status").textContent).toContain("초대를 소비하지 않습니다");
  });

  it("shows a disabled listening shell that does not record a choice", () => {
    renderAt("/practice", false);
    expect(screen.getByRole("heading", { level: 2, name: /귀를 기울여요/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "아직 준비 중" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /아자/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "선택 확인" })).toBeDisabled();
    expect(screen.getByRole("status").textContent).toContain("저장하지 않습니다");
    expect(screen.getByText(/재생 실패, 무음, 잘림, 재생 중 응답/)).toBeInTheDocument();
    expect(screen.queryByText(/정답|41분|\d+\s*\/\s*\d+/)).not.toBeInTheDocument();
  });

  it("runs the quiz for the connected learner without showing the answer first", async () => {
    stubPreviewApi({ "GET /api/me": me, "GET /api/learn/sessions/current": { session: previewSession } });
    renderAt("/practice", true);
    expect(await screen.findByRole("heading", { level: 2, name: /귀를 기울여요/ })).toBeInTheDocument();
    expect(screen.getByText("1 / 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "소리 듣기" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /아짜/ }));
    expect(screen.getByRole("button", { name: /아짜/ })).toHaveAttribute("aria-pressed", "true");
    // 소리를 끝까지 듣기 전에는 고른 답을 보낼 수 없다.
    expect(screen.getByRole("button", { name: "선택 확인" })).toBeDisabled();
    expect(screen.queryByText("정답")).not.toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "학습 메뉴" })).toHaveTextContent("설정");
    expect(screen.getByText("알렉세이 님")).toBeInTheDocument();
    expect(screen.queryByText(/브라우저 음성/)).not.toBeInTheDocument();
  });

  it("unfolds the five word stages under 03 new words on the canvas home", async () => {
    const stage = (key: string, count: number, samples: string[]) => ({ stage: key, title: key, count, samples });
    stubPreviewApi({
      "GET /api/me": { ...me, settings: { ...me.settings, style: "canvas" } },
      "GET /api/learn/sessions/current": { session: previewSession },
      "GET /api/learn/course": {
        note: "",
        sourceCommit: "",
        roadmapPriority: [],
        progress: { stage1Done: true },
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
              stage("Stage 0", 6, []),
              stage("Stage 1-A", 15, ["기차"]),
              stage("Stage 1-B", 11, ["가치"]),
              stage("Stage 2", 21, ["공장", "진짜", "공짜", "감자"]),
              stage("Stage 3", 23, []),
              stage("Stage 4", 19, []),
              stage("Stage 5", 14, []),
            ],
          },
        ],
      },
    });
    renderAt("/", true);
    const toggle = await screen.findByRole("button", { name: /새 단어/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const list = await screen.findByRole("list", { name: "새 단어 단계" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("1단계 · 모음 사이26개 · 마침");
    expect(within(rows[0]!).getByRole("link")).toHaveAttribute("href", "/dictionary");
    expect(rows[1]).toHaveTextContent("21개 · 지금 볼 차례");
    expect(rows[1]).toHaveTextContent("공장 · 진짜 · 공짜 · 감자 …");
    expect(within(rows[1]!).getByRole("link")).toHaveAttribute("href", "/dictionary?stage=2");
    // 다섯 단계 모두 열려 있다.
    expect(rows[2]).toHaveTextContent("23개 · 열려 있어요");
    expect(within(rows[2]!).getByRole("link")).toHaveAttribute("href", "/dictionary?stage=3");
    expect(within(rows[4]!).getByRole("link")).toHaveAttribute("href", "/dictionary?stage=5");
  });

  it("shows a device that is not connected the invitation guide instead of the quiz", async () => {
    stubPreviewApi({ "GET /api/me": unauthorized });
    renderAt("/practice", true);
    expect(await screen.findByRole("heading", { level: 2, name: "연결된 연습이 없어요." })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /귀를 기울여요/ })).not.toBeInTheDocument();
  });

  it("shows whose invitation it is and connects only when the learner presses start", async () => {
    window.history.replaceState(null, "", "/join#token=invite-token-value-0123456789");
    stubPreviewApi({
      "GET /api/me": unauthorized,
      "POST /api/invitations/inspect": { status: "ok", nickname: "알렉세이", dictLanguages: ["en"] },
    });
    renderAt("/join", true);
    expect(await screen.findByRole("heading", { level: 2, name: "알렉세이 님" })).toBeInTheDocument();
    expect(screen.getByText("이름이 다르면 시작하지 말고 선생님에게 알려 주세요.")).toBeInTheDocument();
    expect(document.body.textContent).not.toContain("invite-token-value");
    expect(window.location.hash).toBe("");
    // 사전 언어 고르기는 초대 화면에 두지 않는다.
    expect(screen.queryByRole("group", { name: "사전에서 볼 언어" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "English" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Русский" })).not.toBeInTheDocument();
    const notes = screen.getAllByRole("listitem").map((item) => item.textContent);
    expect(notes).toEqual([
      "앞으로 계속 쓸 브라우저(Chrome, Safari 등)에서 열어 주세요.",
      "메신저 안에서 열렸다면, 브라우저로 옮겨서 열어 주세요.",
      "이 링크는 한 번만 쓸 수 있어요.",
    ]);
    expect(document.querySelectorAll(".join-notes svg[aria-hidden='true']")).toHaveLength(3);
    const calls = (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((call) => String(call[0]));
    expect(calls.some((url) => url.includes("/api/invitations/claim"))).toBe(false);
    expect(screen.getByRole("button", { name: "이 기기에서 시작하기" })).toBeEnabled();
  });

  it("explains an invitation rate limit in Korean", async () => {
    window.history.replaceState(null, "", "/join#token=invite-token-value-0123456789");
    stubPreviewApi({
      "GET /api/me": unauthorized,
      "POST /api/invitations/inspect": { error: "too_many_attempts", __status: 429 },
    });
    renderAt("/join", true);
    expect(await screen.findByRole("heading", { level: 2, name: "시도가 너무 많았어요. 10분 뒤에 다시 해 주세요." })).toBeInTheDocument();
    expect(screen.getByText("잠시 뒤에 이 링크를 다시 열어 주세요.")).toBeInTheDocument();
  });

  it("explains a rate limit when the learner presses start", async () => {
    window.history.replaceState(null, "", "/join#token=invite-token-value-0123456789");
    stubPreviewApi({
      "GET /api/me": unauthorized,
      "POST /api/invitations/inspect": { status: "ok", nickname: "알렉세이", dictLanguages: ["en"] },
      "POST /api/invitations/claim": { error: "too_many_attempts", __status: 429 },
    });
    renderAt("/join", true);
    fireEvent.click(await screen.findByRole("button", { name: "이 기기에서 시작하기" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("시도가 너무 많았어요. 10분 뒤에 다시 해 주세요.");
  });

  it("connects with the teacher's dictionary language when the picker is hidden", async () => {
    window.history.replaceState(null, "", "/join#token=invite-token-value-0123456789");
    stubPreviewApi({
      "GET /api/me": unauthorized,
      "POST /api/invitations/inspect": { status: "ok", nickname: "알렉세이", dictLanguages: ["en", "es"] },
      "POST /api/invitations/claim": me,
    });
    renderAt("/join", true);
    fireEvent.click(await screen.findByRole("button", { name: "이 기기에서 시작하기" }));
    const fetchMock = globalThis.fetch as unknown as { mock: { calls: Array<[unknown, RequestInit | undefined]> } };
    await vi.waitFor(() => expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/api/invitations/claim"))).toBe(true));
    const claim = fetchMock.mock.calls.find(([url]) => String(url).includes("/api/invitations/claim"))!;
    expect(JSON.parse(String(claim[1]?.body))).toMatchObject({ dictLanguages: ["en", "es"] });
  });

  it("lets the learner pick the screen style and dictionary language in settings", async () => {
    stubPreviewApi({ "GET /api/me": me });
    renderAt("/settings", true);
    expect(await screen.findByRole("heading", { level: 2, name: "설정" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "화면 넘기기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "한눈에" })).toHaveAttribute("aria-pressed", "true");
    const dict1 = screen.getByRole("group", { name: "사전 풀이 언어 · 사전 1" });
    expect(within(dict1).getAllByRole("button").map((button) => button.textContent)).toEqual(["Русский", "English", "Español", "Français"]);
    expect(within(dict1).getByRole("button", { name: "Русский" })).toHaveAttribute("aria-pressed", "true");
    const dict2 = screen.getByRole("group", { name: "사전 풀이 언어 · 사전 2" });
    expect(within(dict2).getAllByRole("button").map((button) => button.textContent)).toEqual(["없음", "English", "Español", "Français"]);
    expect(within(dict2).getByRole("button", { name: "없음" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "이 기기에서 나가기" })).toBeInTheDocument();
    expect(screen.queryByText(/브라우저 음성/)).not.toBeInTheDocument();
  });

  it("adds a dictionary tab right away when the learner picks dictionary 2 in settings", async () => {
    const gicha = {
      ...previewWord,
      dict: {
        status: "approved" as const,
        krdict: {
          targetCode: 60632,
          pos: "명사",
          grade: "초급",
          definition: "사람이나 물건을 싣고 연료의 힘으로 철도 위를 달리는, 길이가 긴 차.",
          example: null,
          translations: { ru: { word: "поезд", definition: "" }, en: { word: "train", definition: "" } },
        },
        stdict: null,
      },
    };
    const canvasMe: MeView = { ...me, settings: { ...me.settings, style: "canvas", items: "word" } };
    stubPreviewApi({
      "GET /api/me": canvasMe,
      "POST /api/me/settings": { ...canvasMe, settings: { ...canvasMe.settings, dictLanguages: ["ru", "es"] } },
      "GET /api/learn/words": { words: [gicha] },
    });
    renderAt("/settings", true);
    const dict2 = await screen.findByRole("group", { name: "사전 풀이 언어 · 사전 2" });
    fireEvent.click(within(dict2).getByRole("button", { name: "Español" }));
    expect(within(dict2).getByRole("button", { name: "Español" })).toHaveAttribute("aria-pressed", "true");
    const fetchMock = globalThis.fetch as unknown as { mock: { calls: Array<[unknown, RequestInit | undefined]> } };
    const save = fetchMock.mock.calls.find(([url]) => String(url).includes("/api/me/settings"))!;
    expect(JSON.parse(String(save[1]?.body))).toEqual({ dictLanguages: ["ru", "es"] });

    fireEvent.click(screen.getAllByRole("link", { name: "내 말" })[0]!);
    const toggle = await screen.findByRole("button", { name: /사전 풀이/ });
    fireEvent.click(toggle);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["한국어기초사전", "Русский", "Español"]);
  });

  it("clears dictionary 2 when dictionary 1 is changed to the same language", async () => {
    stubPreviewApi({
      "GET /api/me": { ...me, settings: { ...me.settings, dictLanguages: ["ru", "en"] } },
      "POST /api/me/settings": { ...me, settings: { ...me.settings, dictLanguages: ["en"] } },
    });
    renderAt("/settings", true);
    const dict1 = await screen.findByRole("group", { name: "사전 풀이 언어 · 사전 1" });
    fireEvent.click(within(dict1).getByRole("button", { name: "English" }));
    const fetchMock = globalThis.fetch as unknown as { mock: { calls: Array<[unknown, RequestInit | undefined]> } };
    const save = fetchMock.mock.calls.find(([url]) => String(url).includes("/api/me/settings"))!;
    expect(JSON.parse(String(save[1]?.body))).toEqual({ dictLanguages: ["en"] });
    const dict2 = screen.getByRole("group", { name: "사전 풀이 언어 · 사전 2" });
    expect(within(dict2).getByRole("button", { name: "없음" })).toHaveAttribute("aria-pressed", "true");
    expect(within(dict2).queryByRole("button", { name: "English" })).not.toBeInTheDocument();
  });

  it("keeps the dictionary source and license note at the bottom of learner settings", async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    stubPreviewApi({ "GET /api/me": me });
    const { container } = renderAt("/settings#dict-license", true);
    const section = within(await screen.findByRole("region", { name: "사전 자료 출처" }));
    const box = container.querySelector("#dict-license");
    expect(box).not.toBeNull();
    expect(box).toHaveTextContent("사전 풀이는 국립국어원 한국어기초사전과 표준국어대사전에서 옮겼어요.");
    expect(box).toHaveTextContent("크리에이티브 커먼즈 저작자표시-동일조건변경허락 2.0 대한민국 라이선스(CC BY-SA 2.0 KR)를 따라요.");
    const links = [
      ["라이선스 전문 보기", "https://creativecommons.org/licenses/by-sa/2.0/kr/"],
      ["한국어기초사전", "https://krdict.korean.go.kr/"],
      ["표준국어대사전", "https://stdict.korean.go.kr/"],
    ] as const;
    for (const [name, href] of links) {
      const link = section.getByRole("link", { name });
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(box?.parentElement?.lastElementChild).toBe(box);
    expect(scrolled).toHaveBeenCalled();
  });

  it("shows the canvas word card with the compare line and dictionary tabs", async () => {
    const gicha: WordView = {
      ...previewWord,
      id: "jcj-807",
      word: "기차",
      consonant: "ㅊ",
      pos: "명",
      gloss: "철길 위를 달리며 사람이나 짐을 실어 나르는 탈것.",
      stepLabel: "기준점 잡기",
      pairGroupId: "P-029",
      partners: [{ consonant: "ㅈ", word: "기자", audioRef: null }],
      dict: {
        status: "draft",
        krdict: {
          targetCode: 60632,
          pos: "명사",
          grade: "초급",
          definition: "사람이나 물건을 싣고 연료의 힘으로 철도 위를 달리는, 길이가 긴 차.",
          example: null,
          translations: { ru: { word: "поезд", definition: "" }, en: { word: "train", definition: "" } },
        },
        stdict: null,
      },
    };
    stubPreviewApi({ "GET /api/me": { ...me, settings: { ...me.settings, style: "canvas" } }, "GET /api/learn/words": { words: [gicha] } });
    renderAt("/dictionary", true);
    const heading = await screen.findByRole("heading", { level: 2, name: "기차" });
    const card = within(heading.closest("article") as HTMLElement);
    expect(heading.nextElementSibling).toHaveTextContent(/^모음 사이 ㅊ$/);
    expect(card.getByText("비교해 보세요.")).toBeInTheDocument();
    expect(card.queryByText(/비교해 들을 말|기준점 잡기|P-029/)).not.toBeInTheDocument();
    expect(card.getByRole("group", { name: "기차와 비교해 들을 말" })).toHaveTextContent("ㅈ 기자");
    fireEvent.click(card.getByRole("button", { name: /사전 풀이/ }));
    expect(card.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["한국어기초사전", "Русский"]);
    expect(card.getByText("명사")).toHaveClass("dict-tabs-pos");
    expect(card.queryByText(/검수 전/)).not.toBeInTheDocument();
  });

  it("shows a quiet dictionary empty state when the word has no approved entry", async () => {
    stubPreviewApi({ "GET /api/me": me, "GET /api/learn/words": { words: [previewWord] } });
    renderAt("/dictionary", true);
    expect(await screen.findByRole("heading", { level: 2, name: "모자" })).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: /사전 풀이/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("이 낱말의 사전 풀이는 아직 준비하고 있어요.")).toBeInTheDocument();
    const panel = within(toggle.closest("section") as HTMLElement);
    expect(panel.queryByText(/검수 전/)).not.toBeInTheDocument();
    expect(panel.getAllByRole("link").map((link) => link.getAttribute("aria-label"))).toEqual(["네이버 사전 새 창으로 열기"]);
  });

  it("opens the comparison, finish, and dictionary placeholders", () => {
    renderAt("/compare", false);
    expect(screen.getByRole("heading", { level: 2, name: "X는 어느 쪽과 같나요?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "A 듣기 · 준비 중" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "A와 같아요" }));
    expect(screen.getByRole("status").textContent).toContain("자음 식별 기록과도 합치지 않습니다");

    cleanup();
    renderAt("/finish", false);
    expect(screen.getByRole("heading", { level: 2, name: /아직 집계하지 않아요/ })).toBeInTheDocument();
    expect(screen.queryByText(/정답/)).not.toBeInTheDocument();

    cleanup();
    renderAt("/dictionary", false);
    expect(screen.getByRole("heading", { level: 2, name: "단어 자리" })).toBeInTheDocument();
    expect(screen.getByText("검수 전이라 뜻을 표시하지 않습니다.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "내 단어에 담기 · 준비 중" })).toBeDisabled();
  });

  it("asks a teacher to log in and shows only the teacher's learners", async () => {
    renderAt("/teach", false);
    expect(screen.getByRole("heading", { level: 2, name: "교사 인증 전" })).toBeInTheDocument();

    cleanup();
    stubPreviewApi({ "GET /api/me": unauthorized, "GET /api/teacher/learners": { ...unauthorized, error: "teacher_login_required" } });
    renderAt("/teach", true);
    expect(await screen.findByRole("heading", { level: 2, name: "교사 로그인" })).toBeInTheDocument();
    expect(screen.getByLabelText("비밀번호")).toHaveAttribute("type", "password");

    cleanup();
    stubPreviewApi({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": teacherView,
      "GET /api/teacher/learners/learner-1": { detail: previewDetail },
      "GET /api/teacher/learners/learner-1/notes": { notes: [{ id: "note-1", body: "ㅈ·ㅊ 헷갈림", createdAt: "2026-12-08T09:00:00Z", updatedAt: "2026-12-08T09:00:00Z" }] },
    });
    renderAt("/teach/detail?learner=learner-1", true);
    expect(await screen.findByRole("heading", { level: 2, name: "알렉세이" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "개발 미리보기 역할" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 3, name: "살펴볼 점" })).toBeInTheDocument();
    // 단어 카드 갈래가 먼저 열린다: 단계 다섯 칸, 낱말 지도, 누르면 자세히.
    expect(screen.getByRole("button", { name: /단어 카드/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("heading", { level: 3, name: /단계별 본 카드/ })).toBeInTheDocument();
    // 처음에는 덜 본 첫 단계(2단계)가 열려 있다.
    expect(screen.getByRole("group", { name: "2단계 낱말" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "1단계 26/26" }));
    const map = screen.getByRole("group", { name: "1단계 낱말" });
    const firstCard = previewDetail.words.cards[0]!;
    fireEvent.click(within(map).getByRole("button", { name: new RegExp(`^${firstCard.word},`) }));
    expect(screen.getByRole("heading", { level: 4, name: firstCard.word })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "모음 맥락" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /듣고 고르기/ }));
    expect(screen.getByRole("group", { name: "모음 맥락" })).toBeInTheDocument();
    const table = screen.getByRole("table", { name: /듣고 세 소리 고르기 · 모음 사이/ });
    expect(table.querySelectorAll("td")).toHaveLength(9);
    expect(screen.getByText("김해온 선생님")).toBeInTheDocument();
    expect(await screen.findByText("ㅈ·ㅊ 헷갈림")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "메모 추가" })).toBeEnabled();
  });

  it("lets the teacher add learners and make invitation links", async () => {
    stubPreviewApi({ "GET /api/me": unauthorized, "GET /api/teacher/learners": teacherView });
    renderAt("/teach", true);
    expect(await screen.findByRole("heading", { level: 3, name: "학습자 관리" })).toBeInTheDocument();
    expect(screen.getByRole("form", { name: "학습자 추가" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "링크 새로 만들기" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "알렉세이 관리" }));
    expect(screen.getByRole("menuitem", { name: "링크 새로 만들기" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "기기 연결 끊기" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "담당 학습자와 초대 상태" })).toHaveTextContent("연결됨");
    expect(screen.queryByText(/종료한 학습자/)).not.toBeInTheDocument();
  });

  it("groups row actions under one ⋯ manage menu, in order of risk and by learner status", async () => {
    stubPreviewApi({ "GET /api/me": unauthorized, "GET /api/teacher/learners": lifecycleView });
    renderAt("/teach", true);
    expect(await screen.findByRole("heading", { level: 3, name: "학습자 관리" })).toBeInTheDocument();
    const names = (menu: HTMLElement) => within(menu).getAllByRole("menuitem").map((item) => item.textContent);

    const toggle = screen.getByRole("button", { name: "알렉세이 관리" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-haspopup", "menu");
    // '기록 보기'는 펼침 밖에 그대로 있다.
    const active = screen.getByRole("table", { name: "담당 학습자와 초대 상태" });
    expect(within(active).getAllByRole("link", { name: "기록 보기" })).toHaveLength(2);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const menu = screen.getByRole("menu", { name: "알렉세이 관리" });
    expect(names(menu)).toEqual(["링크 새로 만들기", "기기 연결 끊기", "종료"]);
    // 되돌리기 어려운 일은 칸막이 아래에 묶인다.
    expect(within(menu).getByRole("separator")).toBeInTheDocument();
    expect(within(menu).getByText("되돌리기 어려운 일")).toBeInTheDocument();
    expect(within(menu).getAllByRole("menuitem")[0]).toHaveFocus();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu", { name: "알렉세이 관리" })).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(screen.getByRole("button", { name: "시험 마리아 관리" }));
    const busiest = screen.getByRole("menu", { name: "시험 마리아 관리" });
    expect(names(busiest)).toEqual(["링크 새로 만들기", "링크 폐기", "종료", "삭제"]);
    expect(within(busiest).getByRole("menuitem", { name: "삭제" })).toHaveClass("danger");
    fireEvent.keyDown(busiest, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "시험 마리아 관리" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "시험 마리아 관리" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "보리스 관리" }));
    expect(names(screen.getByRole("menu", { name: "보리스 관리" }))).toEqual(["다시 열기", "삭제"]);
    const archivedMenu = screen.getByRole("menu", { name: "보리스 관리" });
    const [reopen, remove] = within(archivedMenu).getAllByRole("menuitem");
    expect(reopen).toHaveFocus();
    fireEvent.keyDown(archivedMenu, { key: "ArrowDown" });
    expect(remove).toHaveFocus();
    fireEvent.keyDown(archivedMenu, { key: "ArrowDown" });
    expect(reopen).toHaveFocus();
    fireEvent.keyDown(archivedMenu, { key: "ArrowUp" });
    expect(remove).toHaveFocus();
  });

  it("shows archived learners in a separate fold and keeps them out of the observation list", async () => {
    stubPreviewApi({ "GET /api/me": unauthorized, "GET /api/teacher/learners": lifecycleView });
    renderAt("/teach", true);
    expect(await screen.findByRole("heading", { level: 3, name: "학습자 관리" })).toBeInTheDocument();
    const active = screen.getByRole("table", { name: "담당 학습자와 초대 상태" });
    expect(active).not.toHaveTextContent("보리스");

    const fold = screen.getByText("종료한 학습자 1명");
    expect(fold.tagName).toBe("SUMMARY");
    const details = fold.closest("details")!;
    expect(details).not.toHaveAttribute("open");
    const archived = within(details).getByRole("table", { name: "종료한 학습자" });
    expect(archived).toHaveTextContent("보리스");
    expect(archived).toHaveTextContent("종료함");
    expect(within(archived).getByRole("link", { name: "기록 보기" })).toHaveAttribute("href", "/teach/detail?learner=learner-3");
    expect(within(archived).getByRole("combobox", { name: "보리스 사전 1" })).toBeDisabled();
    expect(within(archived).getByRole("combobox", { name: "보리스 사전 2" })).toBeDisabled();
  });

  it("archives after confirming and deletes only when the alias is typed exactly", async () => {
    const calls: string[] = [];
    stubPreviewApi({ "GET /api/me": unauthorized, "GET /api/teacher/learners": lifecycleView });
    const base = globalThis.fetch;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        const key = `${(init?.method ?? "GET").toUpperCase()} ${url.pathname}`;
        if (key.startsWith("POST /api/teacher/learners/") || key.startsWith("DELETE /api/teacher/learners/")) {
          calls.push(key);
          return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return base(input, init);
      }),
    );
    const confirm = vi.fn(() => true);
    const prompt = vi.fn(() => "시험 마리");
    vi.stubGlobal("confirm", confirm);
    vi.stubGlobal("prompt", prompt);
    renderAt("/teach", true);
    expect(await screen.findByRole("heading", { level: 3, name: "학습자 관리" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "알렉세이 관리" }));
    fireEvent.click(within(screen.getByRole("menu", { name: "알렉세이 관리" })).getByRole("menuitem", { name: "종료" }));
    expect(confirm).toHaveBeenCalledWith(
      "알렉세이 님의 학습을 종료할까요? 링크와 기기 연결이 모두 끊기고, 기록은 남아요. 나중에 다시 열 수 있어요.",
    );
    await vi.waitFor(() => expect(calls).toContain("POST /api/teacher/learners/learner-1/archive"));

    fireEvent.click(screen.getByRole("button", { name: "시험 마리아 관리" }));
    fireEvent.click(within(screen.getByRole("menu", { name: "시험 마리아 관리" })).getByRole("menuitem", { name: "삭제" }));
    expect(prompt).toHaveBeenCalledWith(
      "시험 마리아 님과 모든 학습 기록을 지워요. 되돌릴 수 없어요. 지우려면 별칭을 그대로 입력해 주세요.",
    );
    expect(await screen.findByText("별칭이 맞지 않아 지우지 않았어요.")).toBeInTheDocument();
    expect(calls.some((call) => call.startsWith("DELETE"))).toBe(false);

    prompt.mockReturnValue("시험 마리아");
    fireEvent.click(screen.getByRole("button", { name: "시험 마리아 관리" }));
    fireEvent.click(within(screen.getByRole("menu", { name: "시험 마리아 관리" })).getByRole("menuitem", { name: "삭제" }));
    await vi.waitFor(() => expect(calls).toContain("DELETE /api/teacher/learners/learner-2"));
  });

  it("tells the teacher to reopen first when the server refuses a link for an archived learner", async () => {
    stubPreviewApi({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": teacherView,
      "POST /api/teacher/learners/learner-1/invitations": { __status: 409, error: "learner_archived" },
    });
    renderAt("/teach", true);
    fireEvent.click(await screen.findByRole("button", { name: "알렉세이 관리" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "링크 새로 만들기" }));
    expect(await screen.findByText("다시 연 뒤에 링크를 만들 수 있어요.")).toBeInTheDocument();
  });
});
