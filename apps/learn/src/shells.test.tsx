// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
      usesSori: true,
      invite: { status: "used", expiresAt: null, createdAt: null },
      devices: [{ label: "iPhone · Safari", connectedAt: "2026-12-03T03:00:00.000Z", lastOpenedAt: "2026-12-05T03:00:00.000Z", recent: true }],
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
      usesSori: true,
      invite: { status: "open", expiresAt: "2026-11-25T00:00:00.000Z", createdAt: "2026-11-22T00:00:00.000Z" },
      devices: [],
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
      usesSori: true,
      invite: { status: "revoked", expiresAt: null, createdAt: null },
      devices: [],
      summary: { ...previewDetail.learner, id: "learner-3", name: "보리스" },
    },
    {
      id: "learner-4",
      nickname: "먼지",
      classLabel: "동료",
      homeLanguage: null,
      dictLanguages: ["ru"],
      isTest: false,
      status: "active",
      usesSori: false,
      invite: { status: "none", expiresAt: null, createdAt: null },
      devices: [],
      summary: { ...previewDetail.learner, id: "learner-4", name: "먼지", lastActive: null, days: 0 },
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

  it("tells the learner when the teacher cuts the connection in the middle of a question", async () => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockRejectedValue(new Error("no sound here"));
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const routes: Record<string, unknown> = {
      "GET /api/me": { ...me, settings: { ...me.settings, style: "canvas" } },
      "GET /api/learn/sessions/current": { session: previewSession },
      "POST /api/learn/answers": unauthorized,
    };
    stubPreviewApi(routes);
    renderAt("/practice", true);
    fireEvent.click(await screen.findByRole("button", { name: "들려주기" }));
    const piece = within(screen.getByRole("group", { name: "소리 조각 고르기" })).getAllByRole("button")[1]!;
    await vi.waitFor(() => expect(piece).toBeEnabled());
    routes["GET /api/me"] = unauthorized;
    fireEvent.click(piece);
    expect(await screen.findByRole("heading", { level: 2, name: "연결된 연습이 없어요." })).toBeInTheDocument();
    vi.restoreAllMocks();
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
      "휴대폰과 컴퓨터에서 모두 이 링크로 열 수 있어요.",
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

  it("goes straight to practice on a device that is already connected to the same learner", async () => {
    window.history.replaceState(null, "", "/join#token=invite-token-value-0123456789");
    stubPreviewApi({
      "GET /api/me": me,
      "POST /api/invitations/inspect": { status: "ok", nickname: "알렉세이", dictLanguages: ["ru"], connected: true },
    });
    renderAt("/join", true);
    await vi.waitFor(() => expect(screen.queryByText("링크를 확인하고 있어요…")).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "이 기기에서 시작하기" })).not.toBeInTheDocument();
    expect(screen.queryByText("개인 초대")).not.toBeInTheDocument();
    const calls = (globalThis.fetch as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((call) => String(call[0]));
    expect(calls.some((url) => url.includes("/api/invitations/claim"))).toBe(false);
  });

  it("still asks on a device that is connected to another learner", async () => {
    window.history.replaceState(null, "", "/join#token=invite-token-value-0123456789");
    stubPreviewApi({
      "GET /api/me": { ...me, learner: { id: "learner-2", nickname: "마리아" } },
      "POST /api/invitations/inspect": { status: "ok", nickname: "알렉세이", dictLanguages: ["ru"], connected: false },
    });
    renderAt("/join", true);
    expect(await screen.findByRole("heading", { level: 2, name: "알렉세이 님" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "이 기기에서 시작하기" })).toBeEnabled();
  });

  it("does not send a dictionary language when connecting, so a stale page cannot overwrite the setting", async () => {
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
    expect(Object.keys(JSON.parse(String(claim[1]?.body)) as object).sort()).toEqual(["claimKey", "token"]);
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
    // 새 링크를 달라고 하면 다른 기기까지 끊기므로, 받은 링크로 다시 오라고 안내한다.
    expect(screen.getByText(/받은 링크로 다시 들어올 수 있어요/)).toBeInTheDocument();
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

  const totals = { dailyRequests: 90, monthlyChars: 100_000, assignedDaily: 55, assignedMonthly: 65_000, usedToday: 13, usedMonth: 3_240 };
  const listenView = {
    enabled: true,
    month: "2026-12",
    totals,
    invites: [
      {
        id: "listen-1",
        learnerId: "learner-1",
        label: "알렉세이",
        status: "active",
        createdAt: "2026-12-17T08:00:00.000Z",
        lastUsedAt: "2026-12-18T08:00:00.000Z",
        dailyRequests: 50,
        monthlyChars: 60_000,
        usedToday: 13,
        usedChars: 3_240,
      },
      {
        id: "listen-4",
        learnerId: "learner-4",
        label: "먼지",
        status: "active",
        createdAt: "2026-12-17T08:48:00.000Z",
        lastUsedAt: null,
        dailyRequests: 5,
        monthlyChars: 5_000,
        usedToday: 0,
        usedChars: 0,
      },
    ],
  };
  const noListen = {
    enabled: true,
    month: "2026-12",
    totals: { ...totals, assignedDaily: 0, assignedMonthly: 0, usedToday: 0, usedMonth: 0 },
    invites: [],
  };

  /** 요청을 적어 두면서 정해 둔 응답을 돌려준다. */
  function stubRecorded(routes: Record<string, unknown>) {
    const calls: Array<{ key: string; body: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        const key = `${(init?.method ?? "GET").toUpperCase()} ${url.pathname}`;
        calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : null });
        if (!(key in routes)) return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
        const body = routes[key] as Record<string, unknown>;
        const status = typeof body?.__status === "number" ? body.__status : 200;
        return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
      }),
    );
    return calls;
  }

  it("shows people as cards with the apps each one uses, and observes only sori users", async () => {
    stubPreviewApi({ "GET /api/me": unauthorized, "GET /api/teacher/learners": lifecycleView, "GET /api/teacher/listen-invites": listenView });
    renderAt("/teach", true);
    expect(await screen.findByRole("heading", { level: 2, name: "학습자" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "학습자" })).toHaveAttribute("aria-current", "page");
    const active = screen.getByRole("list", { name: "진행 중인 사람" });

    const alexei = within(active).getByRole("article", { name: "알렉세이" });
    expect(alexei).toHaveTextContent(/연결됨/);
    expect(within(alexei).getByRole("button", { name: "알렉세이 접속 기기: iPhone · Safari · 12월 5일" })).toHaveAttribute("aria-expanded", "false");
    expect(await within(alexei).findByText("3,240 / 60,000자")).toBeInTheDocument();
    expect(within(alexei).getByRole("link", { name: "기록 보기" })).toHaveAttribute("href", "/teach/detail?learner=learner-1");

    const mungi = within(active).getByRole("article", { name: "먼지" });
    expect(mungi).toHaveTextContent("소리 앱 안 씀");
    expect(mungi).toHaveTextContent("0 / 5,000자");
    expect(mungi).toHaveTextContent("아직 안 썼어요.");
    const strip = screen.getByRole("region", { name: "해온 듣기에 나눠 준 분량" });
    expect(strip).toHaveTextContent("55 / 90회");
    expect(strip).toHaveTextContent("안 나눠 준 몫 35,000자");
    expect(within(mungi).queryByRole("link", { name: "기록 보기" })).not.toBeInTheDocument();
    expect(within(mungi).getByRole("button", { name: "먼지 소리 앱 열기" })).toBeEnabled();

    const maria = within(active).getByRole("article", { name: /^시험 마리아/ });
    expect(maria).toHaveTextContent(/링크 전달 대기 · 11월 25일까지/);
    expect(maria).toHaveTextContent("해온 듣기 안 씀");
    expect(within(maria).getByRole("button", { name: "시험 마리아 해온 듣기 열기" })).toBeEnabled();

    // 학습 관찰 목록에는 소리 앱을 쓰는 진행 중인 사람만 들어간다.
    const observe = screen.getByRole("table", { name: "학습자 2명의 기록" });
    expect(observe).toHaveTextContent("알렉세이");
    expect(observe).not.toHaveTextContent("먼지");
    expect(observe).not.toHaveTextContent("보리스");
  });

  it("starts the add form with only the sori app and adds a listen-only person with one link", async () => {
    const calls = stubRecorded({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": teacherView,
      "GET /api/teacher/listen-invites": noListen,
      "POST /api/teacher/learners": { id: "learner-9" },
      "POST /api/teacher/listen-invites": { id: "listen-9", url: "https://listen.example.test/#k=TOKEN" },
    });
    renderAt("/teach", true);
    const form = await screen.findByRole("form", { name: "사람 추가" });
    const sori = within(form).getByRole("checkbox", { name: "소리 앱" });
    const listen = within(form).getByRole("checkbox", { name: /해온 듣기/ });
    expect(sori).toBeChecked();
    await vi.waitFor(() => expect(listen).toBeEnabled());
    expect(listen).not.toBeChecked();
    expect(within(form).getByRole("combobox", { name: "사전 1" })).toBeInTheDocument();

    fireEvent.change(within(form).getByRole("textbox", { name: "이름이나 별칭" }), { target: { value: "먼지" } });
    fireEvent.click(sori);
    expect(within(form).queryByRole("combobox", { name: "사전 1" })).not.toBeInTheDocument();
    fireEvent.click(within(form).getByRole("button", { name: "추가하고 링크 받기" }));
    expect(await within(form).findByRole("alert")).toHaveTextContent("쓸 앱을 하나 이상 골라 주세요.");
    fireEvent.click(listen);
    // 처음 몫은 하루 10회·한 달 10,000자, 남은 몫을 넘으면 보내지 않는다.
    expect(within(form).getByRole("textbox", { name: "하루 횟수 (90회까지)" })).toHaveValue("10");
    const monthly = within(form).getByRole("textbox", { name: "한 달 글자 (100,000자까지)" });
    expect(monthly).toHaveValue("10,000");
    fireEvent.change(monthly, { target: { value: "100001" } });
    fireEvent.click(within(form).getByRole("button", { name: "추가하고 링크 받기" }));
    expect(within(form).getByRole("alert")).toHaveTextContent("남은 몫을 넘어요.");
    fireEvent.change(monthly, { target: { value: "20000" } });
    fireEvent.click(within(form).getByRole("button", { name: "추가하고 링크 받기" }));

    const panel = await screen.findByRole("status", { name: "먼지 님에게 보낼 링크" });
    expect(within(panel).getByRole("textbox", { name: "해온 듣기 링크" })).toHaveValue("https://listen.example.test/#k=TOKEN");
    expect(within(panel).queryByRole("textbox", { name: "소리 앱 링크" })).not.toBeInTheDocument();
    expect(calls.find((call) => call.key === "POST /api/teacher/learners")?.body).toMatchObject({ nickname: "먼지", usesSori: false, isTest: false });
    expect(calls.find((call) => call.key === "POST /api/teacher/listen-invites")?.body).toEqual({
      learnerId: "learner-9",
      dailyRequests: 10,
      monthlyChars: 20_000,
    });
    expect(calls.some((call) => call.key.endsWith("/invitations"))).toBe(false);

    // 링크가 하나면 번호 없이 안내 글을 복사한다.
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    try {
      fireEvent.click(within(panel).getByRole("button", { name: "안내 글과 함께 복사" }));
      await vi.waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(
          "먼지 님, 해온 한국어에서 보내는 링크예요.\n\n해온 듣기\nhttps://listen.example.test/#k=TOKEN\n글을 넣으면 이어서 읽어 줘요. 한 달에 20,000자까지 들을 수 있어요.",
        ),
      );
    } finally {
      delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it("adds a sori user with both links and numbers them in the notice", async () => {
    stubRecorded({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": teacherView,
      "GET /api/teacher/listen-invites": noListen,
      "POST /api/teacher/learners": { id: "learner-9" },
      "POST /api/teacher/learners/learner-9/invitations": { url: "http://127.0.0.1:4174/join#token=SORI" },
      "POST /api/teacher/listen-invites": { id: "listen-9", url: "https://listen.example.test/#k=LISTEN" },
    });
    renderAt("/teach", true);
    const form = await screen.findByRole("form", { name: "사람 추가" });
    const listen = within(form).getByRole("checkbox", { name: /해온 듣기/ });
    await vi.waitFor(() => expect(listen).toBeEnabled());
    fireEvent.change(within(form).getByRole("textbox", { name: "이름이나 별칭" }), { target: { value: "나탈리아" } });
    fireEvent.click(listen);
    fireEvent.click(within(form).getByRole("button", { name: "추가하고 링크 받기" }));
    const panel = await screen.findByRole("status", { name: "나탈리아 님에게 보낼 링크" });
    expect(within(panel).getByRole("textbox", { name: "소리 앱 링크" })).toHaveValue("http://127.0.0.1:4174/join#token=SORI");
    expect(within(panel).getByRole("textbox", { name: "해온 듣기 링크" })).toHaveValue("https://listen.example.test/#k=LISTEN");
    const notice = panel.querySelector("pre")?.textContent ?? "";
    expect(panel).toHaveTextContent("소리 앱 끊기 전까지 여러 기기에서 열 수 있어요");
    expect(notice).toContain(
      "1. 소리 앱 연습\nhttp://127.0.0.1:4174/join#token=SORI\n휴대폰과 컴퓨터에서 모두 열 수 있어요. 내 이름으로 기록이 쌓이니 다른 사람에게는 보내지 마세요.",
    );
    expect(notice).toContain("2. 해온 듣기\nhttps://listen.example.test/#k=LISTEN\n");
  });

  it("opens the sori app from a listen-only card with dictionary languages", async () => {
    const calls = stubRecorded({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": lifecycleView,
      "GET /api/teacher/listen-invites": listenView,
      "POST /api/teacher/learners/learner-4/sori": { url: "http://127.0.0.1:4174/join#token=OPEN" },
    });
    renderAt("/teach", true);
    fireEvent.click(await screen.findByRole("button", { name: "먼지 소리 앱 열기" }));
    const form = screen.getByRole("form", { name: "먼지 소리 앱 열기" });
    expect(within(form).getByRole("combobox", { name: "사전 1" })).toHaveFocus();
    fireEvent.change(within(form).getByRole("combobox", { name: "사전 1" }), { target: { value: "en" } });
    fireEvent.click(within(form).getByRole("button", { name: "열고 링크 받기" }));
    const card = screen.getByRole("article", { name: "먼지" });
    const panel = await within(card).findByRole("status", { name: "먼지 님에게 보낼 링크" });
    expect(within(panel).getByRole("textbox", { name: "소리 앱 링크" })).toHaveValue("http://127.0.0.1:4174/join#token=OPEN");
    expect(calls.find((call) => call.key === "POST /api/teacher/learners/learner-4/sori")?.body).toEqual({ dictLanguages: ["en"], homeLanguage: null });
  });

  it("groups card actions under one ⋯ manage menu, in order of risk and by status", async () => {
    stubPreviewApi({ "GET /api/me": unauthorized, "GET /api/teacher/learners": lifecycleView, "GET /api/teacher/listen-invites": listenView });
    renderAt("/teach", true);
    const active = await screen.findByRole("list", { name: "진행 중인 사람" });
    await within(active).findByText("3,240 / 60,000자");
    const names = (menu: HTMLElement) => within(menu).getAllByRole("menuitem").map((item) => item.textContent);

    const toggle = screen.getByRole("button", { name: "알렉세이 관리" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-haspopup", "menu");
    // '기록 보기'는 펼침 밖에 그대로 있다(소리 앱을 쓰는 사람만).
    expect(within(active).getAllByRole("link", { name: "기록 보기" })).toHaveLength(2);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const menu = screen.getByRole("menu", { name: "알렉세이 관리" });
    expect(names(menu)).toEqual(["소리 앱 새 링크", "소리 앱 끊기", "듣기 새 링크", "듣기 끊기", "정보 고치기", "종료"]);
    // 앱마다 칸막이로 나누고, 되돌리기 어려운 일은 맨 아래 칸막이 밑에 묶인다.
    expect(within(menu).getAllByRole("separator")).toHaveLength(3);
    expect(within(menu).getByText("되돌리기 어려운 일")).toBeInTheDocument();
    expect(within(menu).getAllByRole("menuitem")[0]).toHaveFocus();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu", { name: "알렉세이 관리" })).not.toBeInTheDocument();
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(screen.getByRole("button", { name: "시험 마리아 관리" }));
    const busiest = screen.getByRole("menu", { name: "시험 마리아 관리" });
    expect(names(busiest)).toEqual(["소리 앱 새 링크", "소리 앱 끊기", "정보 고치기", "종료", "삭제"]);
    expect(within(busiest).getByRole("menuitem", { name: "삭제" })).toHaveClass("danger");
    fireEvent.keyDown(busiest, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "시험 마리아 관리" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "시험 마리아 관리" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "먼지 관리" }));
    expect(names(screen.getByRole("menu", { name: "먼지 관리" }))).toEqual(["듣기 새 링크", "듣기 끊기", "정보 고치기", "종료"]);
    fireEvent.keyDown(screen.getByRole("menu", { name: "먼지 관리" }), { key: "Escape" });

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

  it("shows ended people in a separate fold without open buttons", async () => {
    stubPreviewApi({ "GET /api/me": unauthorized, "GET /api/teacher/learners": lifecycleView, "GET /api/teacher/listen-invites": listenView });
    renderAt("/teach", true);
    const active = await screen.findByRole("list", { name: "진행 중인 사람" });
    expect(active).not.toHaveTextContent("보리스");

    const fold = screen.getByText("종료한 사람 1명");
    expect(fold.tagName).toBe("SUMMARY");
    const details = fold.closest("details")!;
    expect(details).not.toHaveAttribute("open");
    const archived = within(details).getByRole("list", { name: "종료한 사람" });
    expect(archived).toHaveTextContent("보리스");
    expect(archived).toHaveTextContent("종료함");
    expect(within(archived).getByRole("link", { name: "기록 보기" })).toHaveAttribute("href", "/teach/detail?learner=learner-3");
    expect(within(archived).queryByRole("button", { name: /열기/ })).not.toBeInTheDocument();
  });

  it("asks inside the card: ending cuts the listen link by default, deleting needs the exact name", async () => {
    const calls = stubRecorded({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": lifecycleView,
      "GET /api/teacher/listen-invites": listenView,
      "POST /api/teacher/learners/learner-1/archive": { status: "archived", revokedInvitations: 0, revokedDevices: 1, revokedListen: true },
      "POST /api/teacher/learners/learner-4/archive": { status: "archived", revokedInvitations: 0, revokedDevices: 0, revokedListen: false },
      "DELETE /api/teacher/learners/learner-2": { deleted: true },
    });
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    renderAt("/teach", true);
    await screen.findByText("3,240 / 60,000자");

    fireEvent.click(screen.getByRole("button", { name: "알렉세이 관리" }));
    fireEvent.click(within(screen.getByRole("menu", { name: "알렉세이 관리" })).getByRole("menuitem", { name: "종료" }));
    const ask = screen.getByRole("group", { name: "알렉세이 종료 확인" });
    expect(ask).toHaveTextContent("알렉세이 님의 학습을 종료할까요?");
    expect(within(ask).getByRole("button", { name: "취소" })).toHaveFocus();
    expect(within(ask).getByRole("checkbox", { name: /해온 듣기 링크도 끊기/ })).toBeChecked();
    expect(ask).toHaveTextContent("이번 달 3,240자 썼어요.");
    fireEvent.click(within(ask).getByRole("button", { name: "종료" }));
    await vi.waitFor(() =>
      expect(calls.find((call) => call.key === "POST /api/teacher/learners/learner-1/archive")?.body).toEqual({ listen: true }),
    );

    fireEvent.click(screen.getByRole("button", { name: "먼지 관리" }));
    fireEvent.click(within(screen.getByRole("menu", { name: "먼지 관리" })).getByRole("menuitem", { name: "종료" }));
    const mungi = screen.getByRole("group", { name: "먼지 종료 확인" });
    expect(mungi).toHaveTextContent("먼지 님을 종료할까요?");
    fireEvent.click(within(mungi).getByRole("checkbox", { name: /해온 듣기 링크도 끊기/ }));
    fireEvent.click(within(mungi).getByRole("button", { name: "종료" }));
    await vi.waitFor(() =>
      expect(calls.find((call) => call.key === "POST /api/teacher/learners/learner-4/archive")?.body).toEqual({ listen: false }),
    );

    fireEvent.click(screen.getByRole("button", { name: "시험 마리아 관리" }));
    fireEvent.click(within(screen.getByRole("menu", { name: "시험 마리아 관리" })).getByRole("menuitem", { name: "삭제" }));
    const remove = screen.getByRole("group", { name: "시험 마리아 삭제 확인" });
    expect(remove).toHaveTextContent("소리 앱 학습 기록도 함께 지워져요.");
    const typed = within(remove).getByRole("textbox", { name: "지우려면 이름을 그대로 적어 주세요" });
    expect(typed).toHaveFocus();
    const go = within(remove).getByRole("button", { name: "지우기" });
    expect(go).toBeDisabled();
    fireEvent.change(typed, { target: { value: "시험 마리" } });
    expect(go).toBeDisabled();
    fireEvent.change(typed, { target: { value: "시험 마리아" } });
    expect(go).toBeEnabled();
    fireEvent.click(go);
    await vi.waitFor(() => expect(calls.map((call) => call.key)).toContain("DELETE /api/teacher/learners/learner-2"));
    // 브라우저 기본 확인 창은 쓰지 않는다.
    expect(confirm).not.toHaveBeenCalled();
  });

  it("sets one person's daily and monthly share inside the card", async () => {
    const calls = stubRecorded({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": lifecycleView,
      "GET /api/teacher/listen-invites": listenView,
      "POST /api/teacher/listen-invites/listen-1/quota": { ok: true },
    });
    renderAt("/teach", true);
    fireEvent.click(await screen.findByRole("button", { name: "알렉세이 듣기 분량 정하기" }));
    const form = screen.getByRole("form", { name: "알렉세이 듣기 분량 정하기" });
    const day = within(form).getByRole("textbox", { name: "하루에 만들 수 있는 횟수" });
    const month = within(form).getByRole("textbox", { name: "한 달에 만들 수 있는 글자" });
    const save = within(form).getByRole("button", { name: "저장" });
    expect(day).toHaveFocus();
    // 쉼표 붙는 칸의 가운데를 고쳐도 커서가 끝으로 튀지 않는다.
    const chars = within(form).getByLabelText<HTMLInputElement>("한 달에 만들 수 있는 글자");
    const before = chars.value;
    act(() => chars.focus());
    fireEvent.change(chars, { target: { value: "10,000" } });
    fireEvent.change(chars, { target: { value: "120,000", selectionStart: 2, selectionEnd: 2 } });
    expect([chars.value, chars.selectionStart]).toEqual(["120,000", 2]);
    fireEvent.change(chars, { target: { value: "120000", selectionStart: 3, selectionEnd: 3 } });
    expect([chars.value, chars.selectionStart]).toEqual(["120,000", 3]);
    fireEvent.change(chars, { target: { value: before } });
    expect(form).toHaveTextContent("85회까지 줄 수 있어요.");
    expect(form).toHaveTextContent("저장하면 하루 35회, 한 달 35,000자가 안 나눠 준 몫으로 남아요.");

    fireEvent.change(day, { target: { value: "90" } });
    expect(form).toHaveTextContent("전체 90회를 넘어요. 85회까지 줄 수 있어요.");
    expect(save).toBeDisabled();
    fireEvent.submit(form);
    expect(calls.some((call) => call.key.endsWith("/quota"))).toBe(false);

    fireEvent.change(day, { target: { value: "13" } });
    expect(form).toHaveTextContent("오늘 이미 13회를 썼어요.");
    fireEvent.click(within(form).getByRole("button", { name: "하루에 만들 수 있는 횟수 5회 늘리기" }));
    expect(day).toHaveValue("18");
    fireEvent.change(month, { target: { value: "3,000" } });
    expect(form).toHaveTextContent("이번 달에 이미 3,240자를 썼어요.");
    fireEvent.click(save);
    await vi.waitFor(() => expect(screen.queryByRole("form", { name: "알렉세이 듣기 분량 정하기" })).not.toBeInTheDocument());
    expect(calls.find((call) => call.key.endsWith("/quota"))?.body).toEqual({ dailyRequests: 18, monthlyChars: 3_000 });
  });

  it("asks for a share before opening listen from a card", async () => {
    const calls = stubRecorded({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": lifecycleView,
      "GET /api/teacher/listen-invites": listenView,
      "POST /api/teacher/listen-invites": { id: "listen-9", url: "https://listen.example.test/#k=OPEN" },
    });
    renderAt("/teach", true);
    fireEvent.click(await screen.findByRole("button", { name: "시험 마리아 해온 듣기 열기" }));
    const form = screen.getByRole("form", { name: "시험 마리아 해온 듣기 열기" });
    expect(within(form).getByRole("textbox", { name: "하루에 만들 수 있는 횟수" })).toHaveValue("10");
    expect(calls.some((call) => call.key === "POST /api/teacher/listen-invites")).toBe(false);
    fireEvent.click(within(form).getByRole("button", { name: "열고 링크 받기" }));
    expect(await screen.findByRole("textbox", { name: "해온 듣기 링크" })).toHaveValue("https://listen.example.test/#k=OPEN");
    expect(calls.find((call) => call.key === "POST /api/teacher/listen-invites")?.body).toMatchObject({ dailyRequests: 10, monthlyChars: 10_000 });
  });

  it("asks before a new listen link and shows it inside the card", async () => {
    const calls = stubRecorded({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": lifecycleView,
      "GET /api/teacher/listen-invites": listenView,
      "POST /api/teacher/listen-invites/listen-1/rotate": { id: "listen-1", url: "https://listen.example.test/#k=NEW" },
    });
    renderAt("/teach", true);
    await screen.findByText("3,240 / 60,000자");
    fireEvent.click(screen.getByRole("button", { name: "알렉세이 관리" }));
    fireEvent.click(within(screen.getByRole("menu", { name: "알렉세이 관리" })).getByRole("menuitem", { name: "듣기 새 링크" }));
    const ask = screen.getByRole("group", { name: "알렉세이 듣기 새 링크 확인" });
    fireEvent.keyDown(ask, { key: "Escape" });
    expect(screen.queryByRole("group", { name: "알렉세이 듣기 새 링크 확인" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "알렉세이 관리" })).toHaveFocus();
    expect(calls.some((call) => call.key.endsWith("/rotate"))).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "알렉세이 관리" }));
    fireEvent.click(within(screen.getByRole("menu", { name: "알렉세이 관리" })).getByRole("menuitem", { name: "듣기 새 링크" }));
    fireEvent.click(within(screen.getByRole("group", { name: "알렉세이 듣기 새 링크 확인" })).getByRole("button", { name: "새 링크 만들기" }));
    const card = screen.getByRole("article", { name: "알렉세이" });
    const panel = await within(card).findByRole("status", { name: "알렉세이 님에게 보낼 링크" });
    expect(within(panel).getByRole("textbox", { name: "해온 듣기 링크" })).toHaveValue("https://listen.example.test/#k=NEW");
    expect(panel).toHaveTextContent("예전 링크와 그 링크로 연 기기는 이제 끊겼어요.");
  });

  it("asks before a new sori link or a cut, and leaves the listen link alone", async () => {
    const calls = stubRecorded({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": lifecycleView,
      "GET /api/teacher/listen-invites": listenView,
      "POST /api/teacher/learners/learner-1/invitations": { url: "http://127.0.0.1:4174/join#token=NEW" },
      "POST /api/teacher/learners/learner-1/sori/revoke": { revokedInvitations: 1, revokedDevices: 1 },
    });
    renderAt("/teach", true);
    await screen.findByText("3,240 / 60,000자");
    const pick = (label: string) => {
      fireEvent.click(screen.getByRole("button", { name: "알렉세이 관리" }));
      fireEvent.click(within(screen.getByRole("menu", { name: "알렉세이 관리" })).getByRole("menuitem", { name: label }));
    };
    const posts = () => calls.filter((call) => call.key.startsWith("POST /api/teacher")).map((call) => call.key);

    pick("소리 앱 새 링크");
    const rotate = screen.getByRole("group", { name: "알렉세이 소리 앱 새 링크 확인" });
    expect(rotate).toHaveTextContent("예전 링크와 연결된 기기가 끊겨요. 학습 기록은 그대로예요.");
    expect(within(rotate).getByRole("button", { name: "취소" })).toHaveFocus();
    expect(posts()).toEqual([]);
    fireEvent.click(within(rotate).getByRole("button", { name: "새 링크 만들기" }));
    const card = screen.getByRole("article", { name: "알렉세이" });
    const panel = await within(card).findByRole("status", { name: "알렉세이 님에게 보낼 링크" });
    expect(within(panel).getByRole("textbox", { name: "소리 앱 링크" })).toHaveValue("http://127.0.0.1:4174/join#token=NEW");
    expect(panel).toHaveTextContent("예전 링크와 연결된 기기는 이제 끊겼어요.");
    await vi.waitFor(() => expect(screen.queryByRole("group", { name: "알렉세이 소리 앱 새 링크 확인" })).not.toBeInTheDocument());

    await vi.waitFor(() => expect(screen.getByRole("button", { name: "알렉세이 관리" })).toBeEnabled());
    pick("소리 앱 끊기");
    const cut = screen.getByRole("group", { name: "알렉세이 소리 앱 끊기 확인" });
    expect(cut).toHaveTextContent("알렉세이 님의 소리 앱을 끊을까요?");
    fireEvent.click(within(cut).getByRole("button", { name: "끊기" }));
    await vi.waitFor(() =>
      expect(posts()).toEqual(["POST /api/teacher/learners/learner-1/invitations", "POST /api/teacher/learners/learner-1/sori/revoke"]),
    );
  });

  it("marks devices that are still on an old 72-hour link, and makes a new link without asking when nothing is open", async () => {
    const twoDevices = [
      { label: "iPhone · Safari", connectedAt: "2026-12-03T03:00:00.000Z", lastOpenedAt: new Date().toISOString(), recent: true },
      { label: "Windows · Edge", connectedAt: "2026-11-01T03:00:00.000Z", lastOpenedAt: "2026-11-02T03:00:00.000Z", recent: false },
    ];
    const row = teacherView.learners[0]!;
    const calls = stubRecorded({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": {
        ...teacherView,
        learners: [
          { ...row, invite: { status: "expired", expiresAt: "2026-12-20T00:00:00.000Z", createdAt: null }, devices: twoDevices },
          { ...row, id: "learner-5", nickname: "끊은 사람", invite: { status: "revoked", expiresAt: null, createdAt: null }, devices: [], summary: { ...row.summary, id: "learner-5" } },
        ],
      },
      "GET /api/teacher/listen-invites": noListen,
      "POST /api/teacher/learners/learner-5/invitations": { url: "http://127.0.0.1:4174/join#token=BACK" },
    });
    renderAt("/teach", true);
    expect(await screen.findByRole("article", { name: "알렉세이" })).toHaveTextContent("예전 링크로 연결됨");
    const toggle = screen.getByRole("button", { name: "알렉세이 접속 기기: iPhone · Safari 외 1대 · 오늘" });
    expect(screen.queryByRole("list", { name: "알렉세이 접속 기기" })).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveTextContent("기기 2대");
    const items = within(screen.getByRole("list", { name: "알렉세이 접속 기기" })).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent(/^iPhone · Safari오늘 \d{1,2}:\d{2}12월 3일 연결$/);
    // 30일 넘게 쓰지 않은 기기는 흐리게 보인다.
    expect(items[1]).toHaveTextContent("Windows · Edge11월 2일11월 1일 연결");
    expect(items[1]).toHaveClass("is-old");
    fireEvent.click(toggle);
    expect(screen.queryByRole("list", { name: "알렉세이 접속 기기" })).not.toBeInTheDocument();
    const cut = screen.getByRole("article", { name: "끊은 사람" });
    expect(cut).toHaveTextContent("소리 앱끊음");
    fireEvent.click(screen.getByRole("button", { name: "끊은 사람 관리" }));
    expect(screen.queryByRole("menuitem", { name: "소리 앱 끊기" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "소리 앱 새 링크" }));
    expect(await within(cut).findByRole("textbox", { name: "소리 앱 링크" })).toHaveValue("http://127.0.0.1:4174/join#token=BACK");
    expect(calls.some((call) => call.key === "POST /api/teacher/learners/learner-5/invitations")).toBe(true);
  });

  it("tells the teacher to reopen first when the server refuses a link for an archived learner", async () => {
    stubPreviewApi({
      "GET /api/me": unauthorized,
      "GET /api/teacher/learners": teacherView,
      "GET /api/teacher/listen-invites": noListen,
      "POST /api/teacher/learners/learner-1/invitations": { __status: 409, error: "learner_archived" },
    });
    renderAt("/teach", true);
    fireEvent.click(await screen.findByRole("button", { name: "알렉세이 관리" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "소리 앱 새 링크" }));
    fireEvent.click(screen.getByRole("button", { name: "새 링크 만들기" }));
    expect(await screen.findByText("다시 연 뒤에 링크를 만들 수 있어요.")).toBeInTheDocument();
  });
});
