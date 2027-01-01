// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TeacherContentView, TeacherView, TtsUsageView } from "../../../server/preview/contract.ts";
import { LearnRoutes } from "../../App";
import { PreviewSettingsProvider } from "../../preview/settings";
import type { LearnRuntime } from "../../runtime";
import { Shell } from "../../shell";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const teacherView: TeacherView = {
  teacher: { displayName: "김해온" },
  inviteOrigin: "http://127.0.0.1:4174",
  learners: [],
};

const usageView: TtsUsageView = {
  quotaDay: "2026-11-19",
  limit: 100,
  used: 12,
  remaining: 88,
  bySource: { ui_single: 2, pc_batch: 10 },
  ttsReady: false,
};

function makeContentView(groupId: string): TeacherContentView {
  const isJcj = groupId === "j_ch_jj";
  const stageKey = isJcj ? "Stage 1-A" : "Stage 1";
  const word = isJcj ? "모자" : "사과";
  const consonant = isJcj ? "ㅈ" : "ㅅ";
  return {
    groups: [
      { id: "j_ch_jj", label: "ㅈ · ㅊ · ㅉ", choices: ["ㅈ", "ㅊ", "ㅉ"], count: 103 },
      { id: "s_ss", label: "ㅅ · ㅆ", choices: ["ㅅ", "ㅆ"], count: 42 },
      { id: "g_k_kk", label: "ㄱ · ㅋ · ㄲ", choices: ["ㄱ", "ㅋ", "ㄲ"], count: 61 },
      { id: "b_p_pp", label: "ㅂ · ㅍ · ㅃ", choices: ["ㅂ", "ㅍ", "ㅃ"], count: 59 },
      { id: "d_t_tt", label: "ㄷ · ㅌ · ㄸ", choices: ["ㄷ", "ㅌ", "ㄸ"], count: 60 },
    ],
    group: {
      id: groupId,
      label: isJcj ? "ㅈ · ㅊ · ㅉ" : "ㅅ · ㅆ",
      choices: isJcj ? ["ㅈ", "ㅊ", "ㅉ"] : ["ㅅ", "ㅆ"],
    },
    stage0: [
      {
        id: "p1",
        groupId,
        kind: "pseudoword",
        consonant,
        stimulus: isJcj ? "아자" : "아사",
        word: null,
        context: "medial_vcv",
        audio: {
          erinome: { state: "approved", assetId: null, audioId: "a1", playUrl: "/api/sound/r1", durationMs: 600, generatedAt: null, source: "import" },
          sulafat: { state: "missing", assetId: null, audioId: "a2", playUrl: null, durationMs: null, generatedAt: null, source: null },
          charon: { state: "missing", assetId: null, audioId: "a3", playUrl: null, durationMs: null, generatedAt: null, source: null },
        },
      },
    ],
    stages: [
      {
        key: stageKey,
        title: "모음 사이",
        totalCount: 1,
        approvedCount: 1,
        draftCount: 0,
        draftAudios: [],
        items: [
          {
            id: "item-1",
            legacyId: "legacy-1",
            groupId,
            stage: "Stage 1",
            substage: isJcj ? "1-A" : null,
            consonant,
            word,
            entryId: 100,
            pos: "명",
            gloss: "뜻",
            scene: "장면",
            example: "예문이에요.",
            related: "",
            note: "",
            sortOrder: 1,
            source: "roadmap_seed",
            status: "approved",
            wordAudio: {
              erinome: { state: "approved", assetId: null, audioId: "w1", playUrl: "/api/sound/w1", durationMs: 700, generatedAt: null, source: "import" },
              sulafat: { state: "draft", assetId: "d1", audioId: "w2", playUrl: "/api/sound/w2", durationMs: 720, generatedAt: null, source: "ui_single" },
              charon: { state: "missing", assetId: null, audioId: "w3", playUrl: null, durationMs: null, generatedAt: null, source: null },
            },
            exampleAudio: {
              erinome: { state: "missing", assetId: null, audioId: "s1", playUrl: null, durationMs: null, generatedAt: null, source: null },
              sulafat: { state: "missing", assetId: null, audioId: "s2", playUrl: null, durationMs: null, generatedAt: null, source: null },
              charon: { state: "missing", assetId: null, audioId: "s3", playUrl: null, durationMs: null, generatedAt: null, source: null },
            },
            turnsAudio: null,
          },
        ],
      },
      {
        key: "Stage 2",
        title: "받침·비음 뒤",
        totalCount: 1,
        approvedCount: 1,
        draftCount: 0,
        draftAudios: [],
        items: [
          {
            id: "item-2",
            legacyId: "legacy-2",
            groupId,
            stage: "Stage 2",
            substage: null,
            consonant,
            word: isJcj ? "산책" : "인사",
            entryId: 101,
            pos: "명",
            gloss: "둘째 뜻",
            scene: "",
            example: "",
            related: "",
            note: "",
            sortOrder: 1,
            source: "roadmap_seed",
            status: "approved",
            wordAudio: {
              erinome: { state: "missing", assetId: null, audioId: "w4", playUrl: null, durationMs: null, generatedAt: null, source: null },
              sulafat: { state: "missing", assetId: null, audioId: "w5", playUrl: null, durationMs: null, generatedAt: null, source: null },
              charon: { state: "missing", assetId: null, audioId: "w6", playUrl: null, durationMs: null, generatedAt: null, source: null },
            },
            exampleAudio: null,
            turnsAudio: null,
          },
        ],
      },
    ],
    release: {
      latestSeq: null,
      latestReleasedAt: null,
      latestNote: null,
      pendingReviewCount: 0,
      draftItemCount: 0,
      draftAudioCount: 0,
      staleAudioCount: 0,
      unpublishedApprovedCount: 0,
      nextItemCount: 325,
      nextAudioCount: 0,
    },
    ttsReady: false,
    writable: false,
  };
}

function stubTeacherFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
      if (url.pathname === "/api/me") {
        return new Response(JSON.stringify({ error: "not_connected" }), { status: 401, headers: { "content-type": "application/json" } });
      }
      if (url.pathname === "/api/teacher/learners") {
        return new Response(JSON.stringify(teacherView), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.pathname === "/api/teacher/content/usage") {
        return new Response(JSON.stringify(usageView), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url.pathname === "/api/teacher/content") {
        const group = url.searchParams.get("group") || "j_ch_jj";
        return new Response(JSON.stringify(makeContentView(group)), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: { "content-type": "application/json" } });
    }),
  );
}

function renderTeacher(path: string) {
  const runtime: LearnRuntime = {
    ready: true,
    api: "ok",
    origin: null,
    screenPreview: true,
    accounts: true,
  };
  return render(
    <MemoryRouter initialEntries={[path]}>
      <PreviewSettingsProvider enabled>
        <Shell runtime={runtime}>
          <LearnRoutes live />
        </Shell>
      </PreviewSettingsProvider>
    </MemoryRouter>,
  );
}

describe("teacher navigation and read-only content ops screen", () => {
  it("shows four common teacher tabs and TTS usage breakdown", async () => {
    stubTeacherFetch();
    renderTeacher("/teach/content");
    const nav = await screen.findByRole("navigation", { name: "교사 메뉴" });
    expect(nav).toHaveTextContent("학습자");
    expect(nav).toHaveTextContent("관찰");
    expect(nav).toHaveTextContent("콘텐츠");
    expect(nav).toHaveTextContent("목소리·음원");
    expect(screen.getByRole("link", { name: "콘텐츠" })).toHaveAttribute("aria-current", "page");

    const chip = await screen.findByRole("button", { name: /오늘 TTS 12 \/ 100/ });
    fireEvent.click(chip);
    const region = screen.getByRole("region", { name: "오늘 TTS 사용 내역" });
    expect(region).toHaveTextContent("화면 단건 2건");
    expect(region).toHaveTextContent("PC 묶음 10건");
  });

  it("guides the teacher to pick a learner when opening /teach/detail without learner param", async () => {
    stubTeacherFetch();
    renderTeacher("/teach/detail");
    expect(await screen.findByText("살펴볼 학습자를 먼저 골라 주세요.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "학습자 화면으로 가기" })).toHaveAttribute("href", "/teach");
  });

  it("renders group chips, Stage 0, first stage expanded, and switches groups", async () => {
    stubTeacherFetch();
    renderTeacher("/teach/content");
    expect(await screen.findByRole("button", { name: /ㅈ · ㅊ · ㅉ 103/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("모자")).toBeInTheDocument();
    expect(screen.queryByText("산책")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Erinome 모자 단어 음원, 승인, 재생" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Sulafat 모자 단어 음원, 초안, 재생" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Charon 모자 단어 음원, 없음, 생성 준비 안 됨" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Stage 2/ }));
    expect(screen.getByText("산책")).toBeInTheDocument();
    expect(screen.getByText("예문 없음")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /ㅅ · ㅆ 42/ }));
    expect(await screen.findByText("사과")).toBeInTheDocument();
  });

  it("supports inline edit, version history, add validation, and duplicate confirmation when writable", async () => {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push({ method, path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (url.pathname === "/api/me") return new Response(JSON.stringify({ error: "not_connected" }), { status: 401 });
        if (url.pathname === "/api/teacher/learners") return new Response(JSON.stringify(teacherView), { status: 200 });
        if (url.pathname === "/api/teacher/content/usage") return new Response(JSON.stringify(usageView), { status: 200 });
        if (url.pathname === "/api/teacher/content") return new Response(JSON.stringify(view), { status: 200 });
        if (method === "PATCH" && url.pathname === "/api/teacher/content/items/item-1") {
          return new Response(JSON.stringify({ item: view.stages[0]!.items[0], version: null, changedFields: ["gloss"], staleMarked: 0 }), { status: 200 });
        }
        if (method === "GET" && url.pathname === "/api/teacher/content/items/item-1/versions") {
          return new Response(
            JSON.stringify({
              versions: [{ version: 2, changedFields: ["gloss"], reason: "다듬기", editedBy: "t1", createdAt: "2026-11-19T12:00:00.000Z", snapshot: {} }],
            }),
            { status: 200 },
          );
        }
        if (method === "POST" && url.pathname === "/api/teacher/content/items") {
          return new Response(JSON.stringify({ item: { id: "new-item" } }), { status: 201 });
        }
        return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
      }),
    );

    renderTeacher("/teach/content");
    const wordBtn = await screen.findByRole("button", { name: "모자" });
    fireEvent.click(wordBtn);
    expect(screen.getByRole("form", { name: "모자 편집" })).toBeInTheDocument();
    const glossInput = screen.getByLabelText("쉬운 뜻");
    fireEvent.change(glossInput, { target: { value: "고친 뜻" } });
    fireEvent.change(screen.getByLabelText("고친 이유 (선택)"), { target: { value: "다듬기" } });
    fireEvent.click(screen.getByRole("button", { name: "저장" }));

    expect(await screen.findByRole("button", { name: "모자 기록" })).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PATCH" && c.path === "/api/teacher/content/items/item-1")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "모자 기록" }));
    expect(await screen.findByRole("region", { name: "모자 수정 기록" })).toHaveTextContent("v2");

    // 추가 줄 필수값 오류 및 중복 확인
    const addForm = screen.getByRole("form", { name: "Stage 1-A 새 단어 추가" });
    fireEvent.submit(addForm);
    expect(screen.getByText("새 단어를 써 주세요.")).toBeInTheDocument();
    expect(screen.getByText("자음을 골라 주세요.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Stage 1-A 새 단어"), { target: { value: "모자" } });
    fireEvent.change(screen.getByLabelText("Stage 1-A 자음 선택"), { target: { value: "ㅈ" } });
    fireEvent.submit(addForm);
    expect(screen.getByText("이미 있는 단어예요. 그래도 추가할까요?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "그래도 추가" }));
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/teacher/content/items")).toBe(true);
  });

  it("shows comparison partner words and makes a missing one in one click", async () => {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    view.ttsReady = true;
    const missing = { state: "missing" as const, assetId: null, audioId: "", playUrl: null, durationMs: null, generatedAt: null, source: null };
    view.partners = [
      {
        word: "아직",
        consonant: "ㅈ",
        usedBy: ["아침"],
        audio: {
          erinome: { state: "approved", assetId: "p1", audioId: "word-pair-아직--erinome", playUrl: "/api/teacher/content/audio/p1", durationMs: 600, generatedAt: null, source: "pc_batch" },
          sulafat: missing,
          charon: missing,
        },
      },
    ];
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push({ method, path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (url.pathname === "/api/me") return new Response(JSON.stringify({ error: "not_connected" }), { status: 401 });
        if (url.pathname === "/api/teacher/learners") return new Response(JSON.stringify(teacherView), { status: 200 });
        if (url.pathname === "/api/teacher/content/usage") return new Response(JSON.stringify(usageView), { status: 200 });
        if (url.pathname === "/api/teacher/content") return new Response(JSON.stringify(view), { status: 200 });
        if (url.pathname === "/api/teacher/content/replace-marks" && method === "GET") return new Response(JSON.stringify({ marks: [] }), { status: 200 });
        if (url.pathname === "/api/teacher/content/replace-marks" && method === "POST") return new Response(JSON.stringify({ ok: true }), { status: 200 });
        if (method === "POST" && url.pathname === "/api/teacher/content/partners/audio") {
          return new Response(
            JSON.stringify({ asset: { id: "p2", audioId: "word-pair-아직--charon", status: "draft", durationMs: 500, playUrl: "/api/teacher/content/audio/p2" }, usage: usageView }),
            { status: 201 },
          );
        }
        return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
      }),
    );

    renderTeacher("/teach/content");
    const table = await screen.findByRole("table", { name: "비교 낱말 목록" });
    expect(table).toHaveTextContent("아침");
    fireEvent.click(screen.getByRole("button", { name: "Charon 아직 비교 낱말 음원, 없음, 생성" }));
    await vi.waitFor(() => {
      const made = calls.find((c) => c.method === "POST" && c.path === "/api/teacher/content/partners/audio");
      expect(made?.body).toEqual({ word: "아직", voice: "charon" });
    });
    // 승인된 칸은 ⟳로 교체 표시한다(비교 낱말로 저장).
    fireEvent.click(screen.getByRole("button", { name: "Erinome 아직 비교 낱말 교체 표시" }));
    await vi.waitFor(() => {
      const marked = calls.find((c) => c.method === "POST" && c.path === "/api/teacher/content/replace-marks");
      expect(marked?.body).toEqual({ itemId: null, partnerWord: "아직", kind: "word", exampleIndex: 1, voiceKey: "erinome" });
    });
  });

  it("removes the line at once when approved, puts it back when saving fails, and keeps the comparison section open", async () => {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    view.ttsReady = true;
    const cell = { state: "missing" as const, assetId: null, audioId: "", playUrl: null, durationMs: null, generatedAt: null, source: null };
    view.partners = [
      { word: "아직", consonant: "ㅈ", usedBy: ["아침"], audio: { erinome: cell, sulafat: cell, charon: cell } },
    ] as unknown as NonNullable<typeof view.partners>;
    view.partnerDraftAudios = [
      {
        assetId: "p1",
        audioId: "word-pair-아직--erinome",
        itemId: null,
        partnerWord: "아직",
        word: "아직",
        kind: "word",
        voiceKey: "erinome",
        voiceLabel: "Erinome",
        durationMs: 500,
        generatedAt: new Date().toISOString(),
        playUrl: "/x",
      },
    ];
    let refuse = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
        if (url.pathname === "/api/me") return reply({ error: "not_connected" }, 401);
        if (url.pathname === "/api/teacher/learners") return reply(teacherView);
        if (url.pathname === "/api/teacher/content/usage") return reply(usageView);
        if (url.pathname === "/api/teacher/content") return reply(view);
        if (url.pathname === "/api/teacher/content/replace-marks") return reply({ marks: [] });
        if (init?.method === "POST" && url.pathname === "/api/teacher/content/audio/p1/approve") {
          if (refuse) return reply({ error: "server_error" }, 500);
          view.partnerDraftAudios = [];
          return reply({ asset: { id: "p1", status: "approved" } });
        }
        return reply({ error: "not_found" }, 404);
      }),
    );

    renderTeacher("/teach/content");
    const region = await screen.findByRole("region", { name: "음원 초안 검수" });
    const details = region.closest("details");
    expect(details).toHaveAttribute("open");
    // 누르면 서버 답을 기다리지 않고 바로 사라진다. 저장하지 못했으면 되돌아와 알린다.
    fireEvent.click(screen.getByRole("button", { name: "승인" }));
    expect(screen.queryByRole("region", { name: "음원 초안 검수" })).not.toBeInTheDocument();
    expect(await screen.findByText(/처리하지 못했어요/)).toBeInTheDocument();

    refuse = false;
    fireEvent.click(screen.getByRole("button", { name: "승인" }));
    expect(screen.queryByRole("region", { name: "음원 초안 검수" })).not.toBeInTheDocument();
    expect(screen.queryByText(/처리하지 못했어요/)).not.toBeInTheDocument();
    expect(details).toHaveAttribute("open");
  });

  describe("승인·제외를 이어서 누를 때", () => {
    /** 모자에 초안 네 개: 단어 S·C, 예문 E(승인본 있음), 또박또박 E */
    function reviewKit() {
      const view = makeContentView("j_ch_jj");
      view.writable = true;
      view.release = { ...view.release, pendingReviewCount: 4, draftAudioCount: 4, unpublishedApprovedCount: 10 };
      const stage = view.stages[0]!;
      const item = stage.items[0]!;
      const draft = (assetId: string) => ({
        state: "draft" as const, assetId, audioId: assetId, playUrl: `/a/${assetId}`, durationMs: 700, generatedAt: null, source: "ui_single",
      });
      item.wordAudio.sulafat = draft("d1");
      item.wordAudio.charon = draft("d2");
      item.exampleAudio!.erinome = draft("d3");
      item.turnsAudio = { erinome: { ready: true, state: "draft", playUrl: "/a/d4", assetId: "d4", durationMs: 900 } };
      const row = (assetId: string, kind: "word" | "sentence" | "sentence_turns", voiceKey: string, voiceLabel: string, previousPlayUrl: string | null = null) => ({
        assetId, audioId: assetId, itemId: item.id, word: item.word, kind, voiceKey, voiceLabel,
        durationMs: 700, generatedAt: new Date().toISOString(), playUrl: `/a/${assetId}`, previousPlayUrl,
      });
      stage.draftAudios = [
        row("d1", "word", "sulafat", "Sulafat"),
        row("d2", "word", "charon", "Charon"),
        row("d3", "sentence", "erinome", "Erinome", "/a/old"),
        row("d4", "sentence_turns", "erinome", "Erinome"),
      ];
      const state = { view, reads: 0, saved: [] as string[], failRead: false, refuse: new Set<string>() };
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
          const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
          if (url.pathname === "/api/me") return reply({ error: "not_connected" }, 401);
          if (url.pathname === "/api/teacher/learners") return reply(teacherView);
          if (url.pathname === "/api/teacher/content/usage") return reply(usageView);
          if (url.pathname === "/api/teacher/content/replace-marks") return reply({ marks: [] });
          if (url.pathname === "/api/teacher/content") {
            state.reads += 1;
            return state.failRead ? reply({ error: "internal" }, 500) : reply(state.view);
          }
          const decided = /^\/api\/teacher\/content\/audio\/(\w+)\/(approve|reject)$/.exec(url.pathname);
          if (init?.method === "POST" && decided) {
            if (state.refuse.has(decided[1]!)) return reply({ error: "internal" }, 500);
            state.saved.push(`${decided[1]} ${decided[2]}`);
            return reply({ asset: { id: decided[1], status: decided[2] === "approve" ? "approved" : "rejected" } });
          }
          return reply({ error: "not_found" }, 404);
        }),
      );
      return state;
    }
    const lines = () => screen.queryByRole("region", { name: "음원 초안 검수" })?.querySelectorAll("li") ?? [];
    const press = (index: number, name: "승인" | "제외", detail = 1) =>
      fireEvent.click([...lines()[index]!.querySelectorAll("button")].find((button) => button.textContent === name)!, { detail });

    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

    afterEach(() => vi.useRealTimers());

    it("누를 때마다 다시 읽지 않고, 다 누른 뒤 한 번만 읽는다", async () => {
      const kit = reviewKit();
      renderTeacher("/teach/content");
      await screen.findByRole("region", { name: "음원 초안 검수" });
      expect(kit.reads).toBe(1);
      vi.useFakeTimers();

      press(0, "승인");
      expect(lines()).toHaveLength(3);
      press(0, "승인");
      press(0, "제외");
      expect(lines()).toHaveLength(1);
      // 칸과 개수도 다시 읽기 전에 바뀐다.
      expect(screen.getByRole("button", { name: /Sulafat 모자.*승인/ })).toBeInTheDocument();
      expect(screen.getByText(/검수 대기 1 · 승인했지만 아직 안 나간 것 12/)).toBeInTheDocument();
      await pass(2000);
      expect(kit.reads).toBe(1);

      press(0, "승인");
      expect(lines()).toHaveLength(0);
      expect(kit.reads).toBe(1);
      kit.view = { ...kit.view, stages: kit.view.stages.map((stage) => ({ ...stage, draftAudios: [] })), release: { ...kit.view.release, pendingReviewCount: 0, unpublishedApprovedCount: 11 } };
      await pass(3000);
      expect(kit.saved).toEqual(["d1 approve", "d2 approve", "d3 reject", "d4 approve"]);
      expect(kit.reads).toBe(2);
      expect(screen.getByText(/검수 대기 0 · 승인했지만 아직 안 나간 것 11/)).toBeInTheDocument();
      await pass(10_000);
      expect(kit.reads).toBe(2);
    });

    it("두 번 누르기의 두 번째는 올라온 다음 줄을 처리하지 않는다", async () => {
      const kit = reviewKit();
      renderTeacher("/teach/content");
      await screen.findByRole("region", { name: "음원 초안 검수" });
      press(0, "승인", 1);
      press(0, "승인", 2);
      expect(lines()).toHaveLength(3);
      await vi.waitFor(() => expect(kit.saved).toEqual(["d1 approve"]));
    });

    it("저장하지 못한 줄만 되돌아오고, 맞춰 읽기에 실패해도 쓰던 화면은 그대로다", async () => {
      const kit = reviewKit();
      renderTeacher("/teach/content");
      await screen.findByRole("region", { name: "음원 초안 검수" });
      vi.useFakeTimers();
      kit.refuse = new Set(["d1", "d3"]);
      kit.failRead = true;
      press(0, "승인");
      press(0, "승인");
      press(0, "승인");
      expect(lines()).toHaveLength(1);
      await pass(3000);
      expect(kit.saved).toEqual(["d2 approve"]);
      expect(kit.reads).toBe(2);
      expect(lines()).toHaveLength(3);
      expect(screen.getAllByText(/처리하지 못했어요/)).toHaveLength(2);
      expect(screen.queryByText("불러오지 못했어요.")).not.toBeInTheDocument();
      expect(screen.getByRole("table", { name: /Stage 1-A/ })).toBeInTheDocument();
    });
  });

  it("marks a Stage 0 sound for replacement and makes it", async () => {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    view.ttsReady = true;
    view.stage0[0]!.audioBase = "pw-아자";
    view.stage0[0]!.itemId = null;
    let marks: Array<Record<string, unknown>> = [];
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        const method = (init?.method ?? "GET").toUpperCase();
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
        calls.push({ method, path: url.pathname, body });
        const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
        if (url.pathname === "/api/me") return reply({ error: "not_connected" }, 401);
        if (url.pathname === "/api/teacher/learners") return reply(teacherView);
        if (url.pathname === "/api/teacher/content/usage") return reply(usageView);
        if (url.pathname === "/api/teacher/content") return reply(view);
        if (url.pathname === "/api/teacher/content/replace-marks" && method === "GET") return reply({ marks });
        if (url.pathname === "/api/teacher/content/replace-marks") {
          marks = [{ ...body, stage0: true, word: "아자", voiceName: "Erinome" }];
          return reply({ ok: true });
        }
        if (url.pathname === "/api/teacher/content/stage0/audio") {
          marks = [];
          return reply({ asset: { id: "s9", audioId: "pw-아자--erinome", status: "draft", durationMs: 500, playUrl: "/x" }, usage: usageView }, 201);
        }
        return reply({ error: "not_found" }, 404);
      }),
    );

    renderTeacher("/teach/content");
    fireEvent.click(await screen.findByRole("button", { name: "Erinome 아자 교체 표시" }));
    expect(screen.getByRole("region", { name: "교체 예정 음성" })).toHaveTextContent("아자 E");
    expect(calls.find((c) => c.method === "POST" && c.path === "/api/teacher/content/replace-marks")?.body).toEqual({
      itemId: null,
      partnerWord: "pw-아자",
      kind: "word",
      exampleIndex: 1,
      voiceKey: "erinome",
    });
    fireEvent.click(screen.getByRole("button", { name: "Erinome 아자 지금 다시 만들기" }));
    await vi.waitFor(() => {
      expect(calls.find((c) => c.path === "/api/teacher/content/stage0/audio")?.body).toEqual({ audioBase: "pw-아자", voice: "erinome" });
      expect(screen.queryByRole("region", { name: "교체 예정 음성" })).toBeNull();
    });
  });

  it("marks an approved sound for replacement, makes all marked ones, and compares the draft with the old sound", async () => {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    view.ttsReady = true;
    view.stages[0]!.draftAudios = [
      {
        assetId: "d9",
        audioId: "w9",
        itemId: "item-1",
        word: "모자",
        kind: "word",
        voiceKey: "charon",
        voiceLabel: "Charon",
        durationMs: 900,
        generatedAt: new Date().toISOString(),
        playUrl: "/api/teacher/content/audio/d9",
        previousPlayUrl: "/api/teacher/content/audio/old9",
      },
    ];
    let marks: Array<Record<string, unknown>> = [];
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        const method = (init?.method ?? "GET").toUpperCase();
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
        calls.push({ method, path: url.pathname, body });
        if (url.pathname === "/api/me") return new Response(JSON.stringify({ error: "not_connected" }), { status: 401 });
        if (url.pathname === "/api/teacher/learners") return new Response(JSON.stringify(teacherView), { status: 200 });
        if (url.pathname === "/api/teacher/content/usage") return new Response(JSON.stringify(usageView), { status: 200 });
        if (url.pathname === "/api/teacher/content") return new Response(JSON.stringify(view), { status: 200 });
        if (url.pathname === "/api/teacher/content/replace-marks" && method === "GET") {
          return new Response(JSON.stringify({ marks }), { status: 200 });
        }
        if (url.pathname === "/api/teacher/content/replace-marks" && method === "POST") {
          marks = [{ ...body, word: "모자", voiceName: "Erinome" }];
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (method === "POST" && url.pathname === "/api/teacher/content/items/item-1/audio") {
          marks = [];
          return new Response(
            JSON.stringify({
              asset: { id: "d10", audioId: "w1", status: "draft", durationMs: 800, playUrl: "/api/teacher/content/audio/d10" },
              usage: usageView,
            }),
            { status: 201 },
          );
        }
        return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
      }),
    );

    renderTeacher("/teach/content");
    // 승인 칸의 ⟳은 바로 만들지 않고 표시만 한다(한도를 쓰지 않음).
    fireEvent.click(await screen.findByRole("button", { name: "Erinome 모자 단어 교체 표시" }));
    expect(calls.some((c) => c.method === "POST" && c.path === "/api/teacher/content/replace-marks")).toBe(true);
    expect(calls.some((c) => c.path.endsWith("/audio"))).toBe(false);
    const bar = await screen.findByRole("region", { name: "교체 예정 음성" });
    expect(bar).toHaveTextContent("교체 예정 1개");
    expect(screen.getByRole("button", { name: "Erinome 모자 단어 지금 다시 만들기" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "모두 만들기 (1건)" }));
    await vi.waitFor(() => {
      const made = calls.find((c) => c.method === "POST" && c.path === "/api/teacher/content/items/item-1/audio");
      expect(made?.body).toEqual({ kind: "word", voice: "erinome" });
    });
    await vi.waitFor(() => expect(screen.queryByRole("region", { name: "교체 예정 음성" })).not.toBeInTheDocument());

    // 초안 줄에서 기존 승인본과 새 초안을 나란히 듣는다.
    expect(screen.getByRole("button", { name: "모자 Charon 기존 승인본 듣기" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "▶ 새 초안" })).toBeInTheDocument();
  });

  it("supports inline single TTS confirmation, quota error display, and draft review approve/reject", async () => {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    view.ttsReady = true;
    view.stages[0]!.draftAudios = [
      {
        assetId: "d1",
        audioId: "w2",
        itemId: "item-1",
        word: "모자",
        kind: "word",
        voiceKey: "sulafat",
        voiceLabel: "Sulafat",
        durationMs: 1200,
        generatedAt: new Date().toISOString(),
        playUrl: "/api/teacher/content/audio/d1",
      },
      {
        assetId: "d9",
        audioId: "w2",
        itemId: "item-1",
        word: "모자",
        kind: "word",
        voiceKey: "charon",
        voiceLabel: "Charon",
        durationMs: 1200,
        generatedAt: new Date().toISOString(),
        playUrl: "/api/teacher/content/audio/d1",
      },
    ];
    let returnQuota409 = false;
    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const onUsageRefresh = vi.fn();
    window.addEventListener("haeon:tts-usage-refresh", onUsageRefresh);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        const method = (init?.method ?? "GET").toUpperCase();
        calls.push({ method, path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (url.pathname === "/api/me") return new Response(JSON.stringify({ error: "not_connected" }), { status: 401 });
        if (url.pathname === "/api/teacher/learners") return new Response(JSON.stringify(teacherView), { status: 200 });
        if (url.pathname === "/api/teacher/content/usage") return new Response(JSON.stringify(usageView), { status: 200 });
        if (url.pathname === "/api/teacher/content") return new Response(JSON.stringify(view), { status: 200 });
        if (method === "POST" && url.pathname === "/api/teacher/content/items/item-1/audio") {
          if (returnQuota409) {
            return new Response(
              JSON.stringify({
                error: "daily_quota_exceeded",
                message: "오늘 한도를 다 썼어요. 오후 5시에 다시 열려요.",
              }),
              { status: 409 },
            );
          }
          return new Response(
            JSON.stringify({
              asset: { id: "d2", audioId: "w3", status: "draft", durationMs: 800, playUrl: "/api/teacher/content/audio/d2" },
              usage: usageView,
            }),
            { status: 201 },
          );
        }
        if (method === "POST" && url.pathname === "/api/teacher/content/audio/d1/approve") {
          return new Response(JSON.stringify({ asset: { id: "d1", status: "approved" } }), { status: 200 });
        }
        if (method === "POST" && url.pathname === "/api/teacher/content/audio/d9/reject") {
          return new Response(JSON.stringify({ asset: { id: "d9", status: "rejected" } }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
      }),
    );

    try {
      renderTeacher("/teach/content");
      const genBtn = await screen.findByRole("button", { name: "Charon 모자 단어 음원, 없음, 생성" });
      // 없는 칸은 확인 줄 없이 한 번에 만든다.
      fireEvent.click(genBtn);
      expect(screen.queryByText("1건 사용")).not.toBeInTheDocument();
      await screen.findByRole("region", { name: "음원 초안 검수" });
      expect(calls.some((c) => c.method === "POST" && c.path === "/api/teacher/content/items/item-1/audio")).toBe(true);
      expect(onUsageRefresh).toHaveBeenCalled();

      // 409 한도 초과 메시지 확인
      returnQuota409 = true;
      fireEvent.click(await screen.findByRole("button", { name: "Charon 모자 단어 음원, 없음, 생성" }));
      expect(await screen.findByText("오늘 한도를 다 썼어요. 오후 5시에 다시 열려요.")).toBeInTheDocument();

      // 초안 검수 줄: 길이·승인·제외
      const draftRegion = screen.getByRole("region", { name: "음원 초안 검수" });
      expect(draftRegion).toHaveTextContent("1.2초");
      expect(draftRegion).toHaveTextContent("Sulafat");
      fireEvent.click(screen.getAllByRole("button", { name: "승인" })[0]!);
      await vi.waitFor(() => {
        expect(calls.some((c) => c.method === "POST" && c.path === "/api/teacher/content/audio/d1/approve")).toBe(true);
      });
      expect(draftRegion).not.toHaveTextContent("Sulafat");

      fireEvent.click(screen.getByRole("button", { name: "제외" }));
      await vi.waitFor(() => {
        expect(calls.some((c) => c.method === "POST" && c.path === "/api/teacher/content/audio/d9/reject")).toBe(true);
      });
    } finally {
      window.removeEventListener("haeon:tts-usage-refresh", onUsageRefresh);
    }
  });

  it("disables missing audio cells as not ready when writable is true but ttsReady is false", async () => {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    view.ttsReady = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        if (url.pathname === "/api/me") return new Response(JSON.stringify({ error: "not_connected" }), { status: 401 });
        if (url.pathname === "/api/teacher/learners") return new Response(JSON.stringify(teacherView), { status: 200 });
        if (url.pathname === "/api/teacher/content/usage") return new Response(JSON.stringify(usageView), { status: 200 });
        if (url.pathname === "/api/teacher/content") return new Response(JSON.stringify(view), { status: 200 });
        return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
      }),
    );

    renderTeacher("/teach/content");
    expect(await screen.findByRole("button", { name: "Charon 모자 단어 음원, 없음, 생성 준비 안 됨" })).toBeDisabled();
  });

  it("renders bottom release bar, opens inline confirmation with counts, and publishes a release", async () => {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    view.release = {
      latestSeq: 1,
      latestReleasedAt: "2026-11-19T10:00:00.000Z",
      latestNote: "초기",
      pendingReviewCount: 2,
      draftItemCount: 1,
      draftAudioCount: 1,
      staleAudioCount: 0,
      unpublishedApprovedCount: 3,
      nextItemCount: 326,
      nextAudioCount: 845,
    };
    const releasePosts: Array<{ note?: string }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        const method = (init?.method ?? "GET").toUpperCase();
        if (url.pathname === "/api/me") return new Response(JSON.stringify({ error: "not_connected" }), { status: 401 });
        if (url.pathname === "/api/teacher/learners") return new Response(JSON.stringify(teacherView), { status: 200 });
        if (url.pathname === "/api/teacher/content/usage") return new Response(JSON.stringify(usageView), { status: 200 });
        if (url.pathname === "/api/teacher/content") return new Response(JSON.stringify(view), { status: 200 });
        if (method === "POST" && url.pathname === "/api/teacher/content/releases") {
          releasePosts.push(init?.body ? (JSON.parse(String(init.body)) as { note?: string }) : {});
          return new Response(
            JSON.stringify({
              release: { seq: 2, releasedAt: "2026-11-20T00:00:00.000Z", note: "1차 반영", itemCount: 326, audioCount: 845 },
              status: { ...view.release, latestSeq: 2, unpublishedApprovedCount: 0 },
            }),
            { status: 201 },
          );
        }
        return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
      }),
    );

    renderTeacher("/teach/content");
    const bar = await screen.findByRole("region", { name: "학습자에게 내보내기" });
    expect(bar).toHaveTextContent("검수 대기 2 · 승인했지만 아직 안 나간 것 3");
    expect(bar).toHaveTextContent("제1판");

    fireEvent.click(screen.getByRole("button", { name: "학습자에게 내보내기" }));
    expect(screen.getByText("단어 326개, 음원 845개가 학습자 화면에 반영돼요.")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("내보내기 메모 (선택)"), { target: { value: "1차 반영" } });
    fireEvent.click(screen.getByRole("button", { name: "지금 내보내기" }));

    expect(await screen.findByText("제2판으로 내보냈어요.")).toBeInTheDocument();
    expect(releasePosts).toEqual([{ note: "1차 반영" }]);
  });

  it("never shows AI proposal text, counts, filters, or apply buttons even when the API returns a pending proposal", async () => {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    view.groups[0]!.proposalCount = 1;
    view.totalProposalCount = 1;
    const targetItem = view.stages[0]!.items[0]!;
    targetItem.gloss = "";
    targetItem.scene = "";
    targetItem.example = "";
    targetItem.proposal = {
      id: "prop-1",
      itemId: targetItem.id,
      kind: "fill",
      fields: { gloss: "맑은 공기를 마시며 천천히 걷는 일.", example: "주말 오후에 공원에서 가볍게 산책해요." },
      sense: "산책(散策)",
      flags: ["동음이의어 확인"],
      source: "ai_draft",
      model: "model-test",
      promptVersion: "fill-v1",
      status: "pending",
      createdAt: "2026-11-21T00:00:00.000Z",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
        if (url.pathname === "/api/me") return new Response(JSON.stringify({ error: "not_connected" }), { status: 401 });
        if (url.pathname === "/api/teacher/learners") return new Response(JSON.stringify(teacherView), { status: 200 });
        if (url.pathname === "/api/teacher/content/usage") return new Response(JSON.stringify(usageView), { status: 200 });
        if (url.pathname === "/api/teacher/content") return new Response(JSON.stringify(view), { status: 200 });
        return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
      }),
    );

    renderTeacher("/teach/content");
    expect(await screen.findByRole("button", { name: targetItem.word })).toBeInTheDocument();
    expect(screen.queryByText(/AI 제안/)).not.toBeInTheDocument();
    expect(screen.queryByText("맑은 공기를 마시며 천천히 걷는 일.")).not.toBeInTheDocument();
    expect(screen.queryByText("주말 오후에 공원에서 가볍게 산책해요.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "제안만 보기" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: targetItem.word }));
    expect(screen.getByLabelText("쉬운 뜻")).toHaveValue("");
    expect(screen.queryByRole("button", { name: "적용" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "버리기" })).not.toBeInTheDocument();
  });
});

describe("실제 발음 칸", () => {
  function openContent(change: (view: TeacherContentView) => void = () => undefined, saveReply = () => new Response("{}", { status: 200 })) {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    view.readingsReady = true;
    const cell = view.stage0[0]!;
    cell.audioBase = "pw-아자";
    const shared = (stimulus: string) => ({ ...cell, id: `c-${stimulus}`, kind: "cell" as const, stimulus, word: stimulus, audioBase: `word-9-${stimulus}`, itemId: "item-1" });
    view.stage0.push(shared("시간"), shared("바다"));
    view.partners = [{ word: "신다", consonant: "ㅅ", usedBy: ["씻다"], audioBase: "word-pair-신다", reading: "신따", audio: cell.audio }];
    change(view);
    const saves: Array<{ method: string; path: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const { pathname } = new URL(String(input), "http://127.0.0.1:4174");
        if (init?.method === "PATCH" || pathname === "/api/teacher/content/readings") {
          saves.push({ method: String(init?.method), path: pathname, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
          return saveReply();
        }
        const data: Record<string, unknown> = {
          "/api/teacher/learners": teacherView,
          "/api/teacher/content/usage": usageView,
          "/api/teacher/content": view,
          "/api/teacher/content/replace-marks": { marks: [] },
        };
        return new Response(JSON.stringify(data[pathname] ?? { error: "not_found" }), { status: data[pathname] ? 200 : 404 });
      }),
    );
    renderTeacher("/teach/content");
    return saves;
  }
  const open = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
  const reading = () => screen.getByLabelText<HTMLInputElement>("실제 발음");
  const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

  it("1~5단계: 처음에는 단어와 같고, 고친 발음을 단어와 함께 저장한다. 단어를 고치면 새 단어에서 다시 시작한다", async () => {
    const saves = openContent();
    await open("모자");
    expect(reading()).toHaveValue("모자");
    type(reading(), "모ː자");
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await vi.waitFor(() => expect(screen.queryByRole("form", { name: "모자 편집" })).toBeNull());
    expect(saves).toMatchObject([{ method: "PATCH", path: "/api/teacher/content/items/item-1", body: { word: "모자", reading: "모ː자" } }]);

    await open("모자");
    type(reading(), "모ː자");
    type(screen.getByLabelText("단어"), "모기");
    expect(reading()).toHaveValue("모기");
    type(reading(), "모기, 모기");
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(screen.getByRole("alert")).toHaveTextContent("실제 발음은 한글로만 써 주세요.");
    expect(saves).toHaveLength(1);
  });

  it("예문마다 실제 발음을 고쳐 함께 저장한다. 빈 예문에는 칸이 없고, 예문을 고치면 새 예문에서 다시 시작한다", async () => {
    const saves = openContent((view) => {
      const item = view.stages.flatMap((stage) => stage.items).find((row) => row.word === "모자")!;
      Object.assign(item, { example: "모자를 써요.", exampleReading: "모자를 써여.", extraExamples: [{ index: 2, text: "모자가 커요.", audio: {}, turnsAudio: {} }] });
    });
    expect(await screen.findByText("읽기 모자를 써여.")).toBeInTheDocument();
    await open("모자");
    const field = (number: number) => screen.getByLabelText<HTMLTextAreaElement>(`예문 ${number} 실제 발음`);
    expect([field(1).value, field(2).value]).toEqual(["모자를 써여.", "모자가 커요."]);
    expect(screen.queryByLabelText("예문 3 실제 발음")).toBeNull();

    type(screen.getByLabelText("예문 4"), "같이 가요.");
    expect(field(4)).toHaveValue("같이 가요.");
    type(field(4), "<가치>");
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    expect(screen.getByRole("alert")).toHaveTextContent("예문 4: 예문의 실제 발음은 한글로");
    expect(saves).toEqual([]);

    type(field(4), "가치 가요.");
    type(screen.getByLabelText("예문 1 (대표, 직접 작성)"), "모자를 벗어요.");
    expect(field(1)).toHaveValue("모자를 벗어요.");
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await vi.waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]!.body).toMatchObject({
      example: "모자를 벗어요.",
      extraExamples: ["모자가 커요.", "같이 가요."],
      exampleReadings: ["모자를 벗어요.", "모자가 커요.", "가치 가요."],
    });
  });

  it("비교 낱말: 다르게 읽는 낱말만 옆에 보이고, 누르면 발음만 고치는 칸이 열린다", async () => {
    const saves = openContent();
    const table = await screen.findByRole("table", { name: "비교 낱말 목록" });
    expect(table).toHaveTextContent("신다읽기 신따");
    expect(screen.getByRole("table", { name: "Stage 0 의사단어와 첫 듣기 칸 목록" })).not.toHaveTextContent("읽기");

    await open("신다");
    expect(reading()).toHaveValue("신따");
    expect(screen.queryByLabelText("단어")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "취소" }));
    expect(screen.queryByLabelText("실제 발음")).toBeNull();

    await open("신다");
    type(reading(), "");
    fireEvent.submit(screen.getByRole("form", { name: "신다 실제 발음" }));
    await vi.waitFor(() => expect(screen.queryByLabelText("실제 발음")).toBeNull());
    expect(saves).toEqual([{ method: "POST", path: "/api/teacher/content/readings", body: { audioBase: "word-pair-신다", reading: "" } }]);
  });

  it("0단계: 1~5단계와 음성을 함께 쓰는 칸은 알려 주고 그 단어에 저장한다", async () => {
    const saves = openContent();
    await open("아자");
    expect(screen.queryByText(/같은 음성이에요/)).toBeNull();
    type(reading(), "아ː자");
    fireEvent.submit(screen.getByRole("form", { name: "아자 실제 발음" }));
    await vi.waitFor(() => expect(screen.queryByLabelText("실제 발음")).toBeNull());

    await open("바다");
    expect(screen.getByText("1~5단계 '바다'와 같은 음성이에요. 고치면 함께 바뀌어요.")).toBeInTheDocument();
    await open("시간");
    expect(screen.getByText("1~5단계 '시간'과 같은 음성이에요. 고치면 함께 바뀌어요.")).toBeInTheDocument();
    type(reading(), "시깐");
    fireEvent.submit(screen.getByRole("form", { name: "시간 실제 발음" }));
    await vi.waitFor(() => expect(saves).toHaveLength(2));
    expect(saves).toEqual([
      { method: "POST", path: "/api/teacher/content/readings", body: { audioBase: "pw-아자", reading: "아ː자" } },
      { method: "PATCH", path: "/api/teacher/content/items/item-1", body: { reading: "시깐" } },
    ]);
  });

  it("저장하지 못하면 칸을 닫지 않고 서버가 알려 준 까닭을 보여 준다", async () => {
    openContent(undefined, () => new Response(JSON.stringify({ error: "readings_not_ready", message: "아직 준비되지 않았어요." }), { status: 503 }));
    await open("신다");
    fireEvent.submit(screen.getByRole("form", { name: "신다 실제 발음" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("아직 준비되지 않았어요.");
    expect(reading()).toBeInTheDocument();
  });

  it("저장할 표가 아직 없으면 지금 화면 그대로다", async () => {
    const saves = openContent((view) => {
      view.readingsReady = false;
    });
    await open("모자");
    expect(screen.queryByLabelText("실제 발음")).toBeNull();
    expect(screen.queryByRole("button", { name: "신다" })).toBeNull();
    expect(screen.queryByRole("button", { name: "아자" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "저장" }));
    await vi.waitFor(() => expect(saves).toHaveLength(1));
    expect(saves[0]!.body).not.toHaveProperty("reading");
    expect(saves[0]!.body).not.toHaveProperty("exampleReadings");
  });
});

describe("예문을 고친 뒤 음성 한 벌 만들기", () => {
  function openKit(failAt = 0) {
    const view = makeContentView("j_ch_jj");
    view.writable = true;
    view.ttsReady = true;
    view.readingsReady = true;
    const item = view.stages[0]!.items[0]!;
    item.extraExamples = ["모자가 커요.", "모자를 샀어요."].map((text, i) => ({ index: i + 2, text, audio: {}, turnsAudio: {} }));
    const kit = { made: [] as string[], marked: [] as string[], patches: 0, reads: 0 };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const { pathname } = new URL(String(input), "http://127.0.0.1:4174");
        const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
        const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
        const line = `${body.exampleIndex} ${body.kind} ${body.voice ?? body.voiceKey}`;
        if (init?.method === "PATCH") {
          kit.patches += 1;
          return reply({});
        }
        if (init?.method === "POST" && pathname === "/api/teacher/content/items/item-1/audio") {
          if (kit.made.length + 1 === failAt) return reply({ error: "daily_quota_exceeded", message: "오늘 한도를 다 썼어요." }, 409);
          kit.made.push(line);
          await new Promise((resolve) => setTimeout(resolve, 20));
          return reply({ asset: {}, usage: usageView }, 201);
        }
        if (init?.method === "POST" && pathname === "/api/teacher/content/replace-marks") {
          kit.marked.push(line);
          return reply({ ok: true });
        }
        if (pathname === "/api/teacher/learners") return reply(teacherView);
        if (pathname === "/api/teacher/content/usage") return reply(usageView);
        if (pathname === "/api/teacher/content/replace-marks") return reply({ marks: [] });
        if (pathname === "/api/teacher/content") {
          kit.reads += 1;
          return reply(view);
        }
        return reply({ error: "not_found" }, 404);
      }),
    );
    renderTeacher("/teach/content");
    return kit;
  }
  const open = async () => fireEvent.click(await screen.findByRole("button", { name: "모자" }));
  const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const save = () => fireEvent.click(screen.getByRole("button", { name: "저장" }));
  const check = () => screen.queryByRole("checkbox", { name: /바뀐 예문 음성/ });
  const set = (index: number) =>
    ["sentence", "sentence_turns"].flatMap((kind) => ["erinome", "sulafat", "charon"].map((voice) => `${index} ${kind} ${voice}`));

  it("바뀐 예문만 두 가지 읽기 × 세 목소리를 차례로 만들고 마지막에 한 번 다시 읽는다", async () => {
    const kit = openKit();
    await open();
    expect(check()).toBeNull();
    type("예문 1 (대표, 직접 작성)", "모자를 써요.");
    expect(check()).toBeChecked();
    expect(screen.getByText(/음성 6개 만들기 · 오늘 남은 한도 88건/)).toBeInTheDocument();
    type("예문 4", "모자를 벗어요.");
    expect(screen.getByText(/음성 12개 만들기/)).toBeInTheDocument();
    save();
    expect(await screen.findByRole("status", { name: "예문 음성 만들기" })).toHaveTextContent("/12");
    await vi.waitFor(() => expect(screen.queryByRole("status", { name: "예문 음성 만들기" })).toBeNull());
    expect(kit.made).toEqual([...set(1), ...set(4)]);
    expect(kit.marked).toEqual([]);
    expect(kit.reads).toBe(3); // 처음, 저장한 뒤, 다 만든 뒤
  });

  it("체크를 끄거나, 발음만 고치거나, 2~5번 순서만 바꾸면 만들지 않는다", async () => {
    const kit = openKit();
    await open();
    type("예문 1 실제 발음", "예무니에요.");
    expect(check()).toBeNull();
    type("예문 2", "모자를 샀어요.");
    type("예문 3", "모자가 커요.");
    expect(check()).toBeNull();
    type("예문 1 (대표, 직접 작성)", "모자를 써요.");
    fireEvent.click(check()!);
    save();
    await vi.waitFor(() => expect(kit.reads).toBe(2));
    expect(kit.patches).toBe(1);
    expect(kit.made).toEqual([]);
  });

  it("중간에 실패하면 멈추고 남은 것을 교체 예정으로 표시한다", async () => {
    const kit = openKit(3);
    await open();
    type("예문 1 (대표, 직접 작성)", "모자를 써요.");
    save();
    expect(await screen.findByRole("button", { name: "모두 만들기 (4건)" })).toBeInTheDocument();
    await vi.waitFor(() => expect(kit.marked).toEqual(set(1).slice(2)));
    expect(kit.made).toEqual(set(1).slice(0, 2));
    expect(screen.getByText("모자 Charon: 오늘 한도를 다 썼어요.")).toBeInTheDocument();
  });
});
