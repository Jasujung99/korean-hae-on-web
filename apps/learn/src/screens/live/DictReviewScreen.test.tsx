// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DictReviewRowView, DictReviewView, TeacherView, TtsUsageView } from "../../../server/preview/contract.ts";
import { LearnRoutes } from "../../App";
import { PreviewSettingsProvider } from "../../preview/settings";
import type { LearnRuntime } from "../../runtime";
import { Shell } from "../../shell";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const teacherView: TeacherView = { teacher: { displayName: "김해온" }, inviteOrigin: "http://127.0.0.1:4174", learners: [] };
const usageView: TtsUsageView = {
  quotaDay: "2026-12-02",
  limit: 100,
  used: 0,
  remaining: 100,
  bySource: { ui_single: 0, pc_batch: 0 },
  ttsReady: false,
};

const pendingRow: DictReviewRowView = {
  itemId: "item-gaji",
  word: "가지",
  groupId: "g_k_kk",
  groupLabel: "ㄱ · ㅋ · ㄲ",
  stageLabel: "Stage 2",
  itemStatus: "approved",
  pos: "명",
  gloss: "나무의 원줄기에서 갈라져 나간 줄기",
  scene: "장보기와 요리할 때",
  examples: ["나무에 가지가 많아요."],
  state: "pending",
  published: false,
  reviewNote: "우리 뜻에 두 뜻이 함께 적혀 있어 어느 뜻을 보일지 정해야 해요.",
  krdict: {
    targetCode: 63806,
    headword: "가지2",
    senseOrder: 1,
    senseLabel: "1번 뜻",
    senseCount: 1,
    pos: "명사",
    grade: "초급",
    origin: "",
    definition: "검은 자주색의 긴 원통 모양 채소.",
    examples: ["가지를 볶았다.", "가지로 나물을 했다."],
    translations: { ru: { word: "баклажан", definition: "" }, en: { word: "eggplant", definition: "" } },
    href: "https://krdict.korean.go.kr/kor/dicSearch/SearchView?ParaWordNo=63806",
  },
  stdict: {
    targetCode: 390194,
    headword: "가지03",
    senseOrder: 2,
    senseLabel: "2번 뜻",
    senseCount: 2,
    pos: "명사",
    grade: "",
    origin: "",
    definition: "‘「1」’의 열매.",
    examples: [],
    translations: null,
    href: "https://stdict.korean.go.kr/search/searchView.do?word_no=390194&searchKeywordTo=3",
  },
  decidedAt: null,
  candidatesKey: "가지",
};

function makeView(): DictReviewView {
  return {
    writable: true,
    rows: [pendingRow],
    missing: [],
    counts: { pending: 1, approvedUnpublished: 0, approvedPublished: 0, alreadyVisible: 285, missing: 0 },
    candidates: {
      가지: {
        krdict: [
          {
            targetCode: 59919,
            headword: "가지1",
            pos: "명사",
            grade: "중급",
            origin: "",
            senseCount: 2,
            href: "https://krdict.korean.go.kr/kor/dicSearch/SearchView?ParaWordNo=59919",
            senses: [
              { order: 1, label: "1번 뜻", pos: "명사", definition: "나무나 풀의 큰 줄기에서 갈라져 나간 작은 줄기.", examples: ["가지를 꺾다."], translations: { ru: null, en: { word: "branch", definition: "" } } },
              { order: 2, label: "2번 뜻", pos: "명사", definition: "근본이 되는 어떤 것에서 다시 갈라져 나온 것.", examples: [], translations: { ru: null, en: null } },
            ],
          },
          {
            targetCode: 63806,
            headword: "가지2",
            pos: "명사",
            grade: "초급",
            origin: "",
            senseCount: 1,
            href: "https://krdict.korean.go.kr/kor/dicSearch/SearchView?ParaWordNo=63806",
            senses: [{ order: 1, label: "1번 뜻", pos: "명사", definition: "검은 자주색의 긴 원통 모양 채소.", examples: ["가지를 볶았다."], translations: { ru: null, en: { word: "eggplant", definition: "" } } }],
          },
        ],
        stdict: [
          {
            targetCode: 6051,
            headword: "가지01",
            pos: "명사",
            grade: "",
            origin: "",
            senseCount: 3,
            href: "https://stdict.korean.go.kr/search/searchView.do?word_no=6051&searchKeywordTo=3",
            senses: [{ order: 1, label: "1번 뜻", pos: "명사", definition: "나무나 풀의 원줄기에서 뻗어 나온 줄기.", examples: [], translations: null }],
          },
          {
            targetCode: 390194,
            headword: "가지03",
            pos: "명사",
            grade: "",
            origin: "",
            senseCount: 2,
            href: "https://stdict.korean.go.kr/search/searchView.do?word_no=390194&searchKeywordTo=3",
            senses: [{ order: 2, label: "2번 뜻", pos: "명사", definition: "‘「1」’의 열매.", examples: [], translations: null }],
          },
        ],
      },
    },
    release: {
      latestSeq: 3,
      latestReleasedAt: "2026-12-02T05:01:00.000Z",
      latestNote: null,
      pendingReviewCount: 0,
      draftItemCount: 0,
      draftAudioCount: 0,
      staleAudioCount: 0,
      unpublishedApprovedCount: 0,
      nextItemCount: 325,
      nextAudioCount: 3080,
      nextDictCount: 0,
      dictUnpublishedCount: 0,
    },
  };
}

function stubFetch(view: DictReviewView) {
  const calls: Array<{ method: string; path: string; body?: unknown }> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174");
      const method = (init?.method ?? "GET").toUpperCase();
      calls.push({ method, path: url.pathname, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
      if (url.pathname === "/api/me") return json({ error: "not_connected" }, 401);
      if (url.pathname === "/api/teacher/learners") return json(teacherView);
      if (url.pathname === "/api/teacher/content/usage") return json(usageView);
      if (url.pathname === "/api/teacher/content/dict") return json(view);
      if (url.pathname.endsWith("/approve")) return json({ review: { itemId: "item-gaji", word: "가지", decidedAt: "2026-12-02T06:00:00.000Z" } });
      return json({ error: "not_found" }, 404);
    }),
  );
  return calls;
}

function renderTeacher(path: string) {
  const runtime: LearnRuntime = { ready: true, api: "ok", origin: null, screenPreview: true, accounts: true };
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

describe("dictionary review screen: Spanish and French", () => {
  it("hides Spanish and French when the data has none, and shows them when it does", async () => {
    stubFetch(makeView());
    const first = renderTeacher("/teach/dict");
    await screen.findByRole("heading", { name: /가지/, level: 4 });
    expect(first.container.textContent).toContain("러시아어");
    expect(first.container.textContent).not.toContain("스페인어");
    expect(first.container.textContent).not.toContain("프랑스어");
    cleanup();

    const view = makeView();
    const row = view.rows[0]!;
    view.rows[0] = {
      ...row,
      krdict: row.krdict ? { ...row.krdict, translations: { ru: null, en: { word: "eggplant", definition: "" }, es: { word: "berenjena", definition: "" }, fr: { word: "aubergine", definition: "" } } } : null,
    };
    stubFetch(view);
    const second = renderTeacher("/teach/dict");
    await screen.findByRole("heading", { name: /가지/, level: 4 });
    const item = screen.getByRole("heading", { name: /가지/, level: 4 }).closest("li")!;
    expect(item).toHaveTextContent("스페인어");
    expect(item).toHaveTextContent("berenjena");
    expect(item).toHaveTextContent("프랑스어");
    expect(item).toHaveTextContent("aubergine");
    expect(second.container.textContent).toContain("eggplant");
  });
});

describe("dictionary review screen", () => {
  it("shows which sense each dictionary gave, with examples, next to the content tab", async () => {
    stubFetch(makeView());
    const { container } = renderTeacher("/teach/dict");
    expect(await screen.findByRole("heading", { name: "사전 검수" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "사전 검수" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("heading", { name: /가지/, level: 4 })).toBeInTheDocument();
    expect(container.querySelector(".dr-counts")).toHaveTextContent("검수 대기 1 · 승인했지만 아직 안 나간 것 0 · 승인해서 나간 것 0 · 이미 학습자에게 보이는 것 285");

    const item = screen.getByRole("heading", { name: /가지/, level: 4 }).closest("li")!;
    const table = within(item).getByRole("table");
    const krRow = within(table).getByRole("row", { name: /한국어기초사전/ });
    expect(krRow).toHaveTextContent("가지2 · 1번 뜻 (1개 중)");
    expect(krRow).toHaveTextContent("가지를 볶았다.카드에 보임");
    expect(krRow).toHaveTextContent("eggplant");
    const stRow = within(table).getByRole("row", { name: /표준국어대사전/ });
    expect(stRow).toHaveTextContent("가지03 · 2번 뜻 (2개 중)");
    expect(stRow).toHaveTextContent("사전 예문 없음");
    expect(within(item).getByText(/두 뜻이 함께/)).toBeInTheDocument();
  });

  it("approves the current senses or a sense picked from the candidates", async () => {
    const calls = stubFetch(makeView());
    renderTeacher("/teach/dict");
    fireEvent.click(await screen.findByRole("button", { name: "이대로 승인" }));
    await waitFor(() => expect(calls.some((call) => call.method === "POST" && call.path === "/api/teacher/content/dict/item-gaji/approve")).toBe(true));
    expect(calls.find((call) => call.method === "POST")?.body).toEqual({ krdict: { code: 63806, sense: 1 }, stdict: { code: 390194, sense: 2 } });
    expect(await screen.findByText(/'가지' 사전 풀이를 승인했어요/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "다른 뜻 고르기" }));
    const chooser = screen.getByRole("region", { name: "가지 다른 뜻 고르기" });
    fireEvent.click(within(chooser).getByRole("radio", { name: /나무나 풀의 큰 줄기에서 갈라져 나간 작은 줄기/ }));
    fireEvent.click(within(chooser).getByRole("radio", { name: /나무나 풀의 원줄기에서 뻗어 나온 줄기/ }));
    expect(chooser).toHaveTextContent("고른 뜻: 한국어기초사전 가지1 1번 뜻 · 표준국어대사전 가지01 1번 뜻");
    fireEvent.click(within(chooser).getByRole("button", { name: "고른 뜻으로 승인" }));
    await waitFor(() => expect(calls.filter((call) => call.method === "POST")).toHaveLength(2));
    expect(calls.filter((call) => call.method === "POST")[1]?.body).toEqual({ krdict: { code: 59919, sense: 1 }, stdict: { code: 6051, sense: 1 } });
  });
});
