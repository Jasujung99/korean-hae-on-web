import { describe, expect, it } from "vitest";
import { DICT_CANDIDATES, dictCandidates, stdictSenseOf, validateDictCandidates, type DictCandidatesFile } from "../../content/dict-candidates.ts";
import { DICT_FILE, type DictEntry, type DictFile, type KrdictEntry, type StdictEntry } from "../../content/dict.ts";
import { buildReleaseSnapshot, type ReleaseCandidateItem } from "../../content/snapshot.ts";
import { createLearnApp } from "../app.ts";
import { memoryTeacherAuth } from "../accounts/auth.ts";
import { createMemoryRepo } from "../accounts/memory-repo.ts";
import { DEVICE_COOKIE, TEACHER_COOKIE } from "../accounts/routes.ts";
import { cookieFrom, TEST_ORIGIN, type TestApp } from "../accounts/test-kit.ts";
import type { LearnConfig } from "../config.ts";
import { publishedDictView, wordDictView } from "../learn/dict-view.ts";
import { createFixtureAudio } from "../preview/audio.ts";
import type { ContentReleaseStatusView, DictReviewView, WordView } from "../preview/contract.ts";
import { createMemoryAudioStore } from "./audio-store.ts";
import { buildDictReviewView, parseDictApproveInput, resolveDictCard, stableJson } from "./dict-review.ts";
import { createMemoryContentRepo, seedMemoryContentRepo } from "./memory-repo.ts";
import type { ContentItemRow } from "./repo.ts";
import { createSnapshotCache } from "./runtime.ts";

const kr = (code: number, sense: number, definition: string): KrdictEntry => ({
  target_code: code,
  sup_no: 1,
  pos: "명사",
  grade: "중급",
  origin: "",
  pronunciation: "가지",
  sense_order: sense,
  definition,
  translations: { ru: { word: "ветка", definition: "" }, en: { word: "branch", definition: "" } },
  examples: ["나무에 가지가 많다."],
});

const st = (code: number, definition: string): StdictEntry => ({
  target_code: code,
  sup_no: 1,
  origin: "",
  pos: "명사",
  pronunciation: "가지",
  definition,
  examples: [],
});

const entry = (status: DictEntry["status"], word = "가지"): DictEntry => ({
  word,
  status,
  reviewNote: status === "approved" ? "" : "우리 뜻에 두 뜻이 함께 적혀 있어요.",
  krdict: kr(100, 1, "나무의 줄기에서 갈라져 나간 줄기."),
  stdict: st(200, "나무나 풀의 원줄기에서 뻗어 나온 줄기."),
});

const fakeFile = (entries: Record<string, DictEntry>): DictFile => ({ ...DICT_FILE, entries });

const fakeCandidates: DictCandidatesFile = {
  schemaVersion: 1,
  generatedAt: "2026-12-02T00:00:00.000Z",
  note: "",
  words: {
    가지: {
      krdict: [
        {
          targetCode: 100,
          supNo: 1,
          pos: "명사",
          grade: "중급",
          origin: "",
          pronunciation: "가지",
          senseCount: 2,
          senses: [
            { order: 1, definition: "나무의 줄기에서 갈라져 나간 줄기.", translations: { ru: null, en: { word: "branch", definition: "" } }, examples: ["나무에 가지가 많다."] },
            { order: 2, definition: "근본에서 갈라져 나온 것.", translations: { ru: null, en: null }, examples: [] },
          ],
        },
        {
          targetCode: 101,
          supNo: 2,
          pos: "명사",
          grade: "초급",
          origin: "",
          pronunciation: "가지",
          senseCount: 1,
          senses: [{ order: 1, definition: "검은 자주색의 긴 원통 모양 채소.", translations: { ru: null, en: { word: "eggplant", definition: "" } }, examples: ["가지를 볶았다."] }],
        },
      ],
      stdict: [
        {
          targetCode: 200,
          supNo: 1,
          origin: "",
          pronunciation: "가지",
          senseCount: 3,
          senses: [
            { order: 1, pos: "명사", posOrder: 1, definition: "나무나 풀의 원줄기에서 뻗어 나온 줄기.", examples: ["가지를 치다."] },
            { order: 2, pos: "명사", posOrder: 2, definition: "근본에서 갈라져 나온 것.", examples: [] },
            { order: 3, pos: "의존 명사", posOrder: 1, definition: "사물을 종류별로 헤아리는 말.", examples: [] },
          ],
        },
      ],
    },
  },
};

const item = (id: string, word: string, legacyId: string | null, status: ContentItemRow["status"] = "approved"): ContentItemRow => ({
  id,
  legacyId,
  groupId: "j_ch_jj",
  stage: "Stage 2",
  substage: null,
  consonant: "ㅈ",
  word,
  entryId: null,
  pos: "명",
  gloss: "나무의 줄기",
  scene: "산책할 때",
  example: "나무에 가지가 많아요.",
  extraExamples: [],
  related: "",
  note: "",
  sortOrder: 1,
  source: "roadmap_seed",
  status,
  createdBy: null,
  createdAt: "2026-11-20T00:00:00.000Z",
  updatedAt: "2026-11-20T00:00:00.000Z",
});

describe("dictionary review data", () => {
  it("candidates.json is valid and covers every pending entry's current picks", () => {
    expect(validateDictCandidates(DICT_CANDIDATES)).toEqual([]);
    for (const [id, row] of Object.entries(DICT_FILE.entries)) {
      if (row.status === "approved") continue;
      const candidates = dictCandidates(row.word);
      expect(candidates, `${id} ${row.word}`).not.toBeNull();
      if (row.krdict) {
        const head = candidates?.krdict.find((h) => h.targetCode === row.krdict?.target_code);
        expect(head?.senses.find((s) => s.order === row.krdict?.sense_order)?.definition, `${id} krdict`).toBe(row.krdict.definition);
      }
      if (row.stdict) expect(stdictSenseOf(candidates, row.stdict), `${id} stdict`).not.toBeNull();
    }
  });

  it("lists pending entries with the sense numbers taken from each dictionary", () => {
    const file = fakeFile({ a: entry("needs_review"), b: entry("approved", "가방") });
    const view = buildDictReviewView({
      items: [item("i-1", "가지", "a"), item("i-2", "가방", "b"), item("i-3", "새말", null), item("i-4", "숨김", null, "hidden")],
      reviews: [],
      latestSnapshot: null,
      release: null,
      writable: true,
      file,
      candidatesFile: fakeCandidates,
    });
    expect(view.counts).toEqual({ pending: 1, approvedUnpublished: 0, approvedPublished: 0, alreadyVisible: 1, missing: 1 });
    expect(view.missing).toEqual([expect.objectContaining({ itemId: "i-3", word: "새말", reason: "이 낱말은 사전 자료를 아직 받지 않았어요." })]);
    const row = view.rows[0]!;
    expect(row).toMatchObject({ itemId: "i-1", state: "pending", candidatesKey: "가지", examples: ["나무에 가지가 많아요."] });
    expect(row.krdict).toMatchObject({ headword: "가지1", senseOrder: 1, senseLabel: "1번 뜻", senseCount: 2, examples: ["나무에 가지가 많다."] });
    expect(row.stdict).toMatchObject({ headword: "가지01", senseOrder: 1, senseLabel: "명사 1번 뜻", senseCount: 3 });
    expect(view.candidates["가지"]?.stdict[0]?.senses.map((s) => s.label)).toEqual(["명사 1번 뜻", "명사 2번 뜻", "의존 명사 1번 뜻"]);
  });

  it("lists a word made in the content screen when candidates exist, with nothing picked yet", () => {
    const view = buildDictReviewView({
      items: [item("i-5", "가지", null)],
      reviews: [],
      latestSnapshot: null,
      release: null,
      writable: true,
      file: fakeFile({}),
      candidatesFile: fakeCandidates,
    });
    expect(view.rows[0]).toMatchObject({ state: "pending", krdict: null, stdict: null, candidatesKey: "가지" });
    expect(view.rows[0]?.reviewNote).toContain("후보에서 골라");
  });

  it("marks an approval stale when the word changed after approval", () => {
    const card = { krdict: kr(100, 1, "나무의 줄기에서 갈라져 나간 줄기."), stdict: null };
    const view = buildDictReviewView({
      items: [item("i-1", "가지런히", "a")],
      reviews: [{ itemId: "i-1", word: "가지", krdictCode: 100, krdictSense: 1, stdictCode: null, stdictSense: null, card, decidedBy: null, decidedAt: "2026-12-02T00:00:00.000Z" }],
      latestSnapshot: null,
      release: null,
      writable: true,
      file: fakeFile({ a: entry("needs_review") }),
      candidatesFile: fakeCandidates,
    });
    expect(view.rows[0]).toMatchObject({ state: "stale", krdict: { headword: "가지1" }, candidatesKey: null });
    expect(view.counts.pending).toBe(1);
  });

  it("treats a static entry whose word no longer matches as missing", () => {
    const view = buildDictReviewView({
      items: [item("i-1", "가지런히", "a")],
      reviews: [],
      latestSnapshot: null,
      release: null,
      writable: true,
      file: fakeFile({ a: entry("approved") }),
      candidatesFile: fakeCandidates,
    });
    expect(view.missing[0]?.reason).toContain("낱말이 바뀌어");
    expect(wordDictView("a", false, fakeFile({ a: entry("approved") }), "가지런히")).toBeNull();
    expect(wordDictView("a", false, fakeFile({ a: entry("approved") }), "가지")?.status).toBe("approved");
  });

  it("builds an approval card only from known senses", () => {
    const file = fakeFile({ a: entry("needs_review") });
    const target = item("i-1", "가지", "a");
    const ok = resolveDictCard(target, { krdict: { code: 101, sense: 1 }, stdict: { code: 200, sense: 3 } }, file, fakeCandidates);
    expect(ok).toMatchObject({
      ok: true,
      card: { krdict: { target_code: 101, sup_no: 2, sense_order: 1, definition: "검은 자주색의 긴 원통 모양 채소." }, stdict: { target_code: 200, sense_order: 3, pos: "의존 명사" } },
    });
    expect(resolveDictCard(target, { krdict: { code: 101, sense: 2 }, stdict: null }, file, fakeCandidates)).toEqual({ ok: false, error: "unknown_krdict_sense" });
    expect(resolveDictCard(target, { krdict: null, stdict: { code: 999, sense: 1 } }, file, fakeCandidates)).toEqual({ ok: false, error: "unknown_stdict_sense" });
    expect(resolveDictCard(target, { krdict: null, stdict: null }, file, fakeCandidates)).toEqual({ ok: false, error: "pick_required" });
    // 후보가 없으면 정적 자료의 지금 뜻(같은 번호)만 쓸 수 있다.
    const noCandidates: DictCandidatesFile = { ...fakeCandidates, words: {} };
    expect(resolveDictCard(target, { krdict: { code: 100, sense: 1 }, stdict: { code: 200, sense: 1 } }, file, noCandidates)).toMatchObject({
      ok: true,
      card: { krdict: { target_code: 100 }, stdict: { target_code: 200 } },
    });
    expect(resolveDictCard(target, { krdict: { code: 100, sense: 2 }, stdict: null }, file, noCandidates)).toEqual({ ok: false, error: "unknown_krdict_sense" });
  });

  it("parses approve bodies strictly", () => {
    expect(parseDictApproveInput({ krdict: { code: 1, sense: 2 }, stdict: null })).toEqual({ krdict: { code: 1, sense: 2 }, stdict: null });
    expect(parseDictApproveInput({ krdict: { code: "1", sense: 2 }, stdict: null })).toBeNull();
    expect(parseDictApproveInput({ krdict: { code: 1, sense: 0 }, stdict: null })).toBeNull();
    expect(parseDictApproveInput({ krdict: null })).toBeNull();
    expect(parseDictApproveInput(null)).toBeNull();
  });

  it("puts approvals into the release snapshot only while the word is unchanged", () => {
    const card = { krdict: kr(100, 1, "나무의 줄기에서 갈라져 나간 줄기."), stdict: null };
    const items = [item("i-1", "가지", "a"), item("i-2", "가방", null), item("i-3", "가위", null, "draft")] as ReleaseCandidateItem[];
    const built = buildReleaseSnapshot(items, [], [], 2, "2026-12-02T00:00:00.000Z", [
      { itemId: "i-1", word: "가지", card },
      { itemId: "i-2", word: "가발", card },
      { itemId: "i-3", word: "가위", card },
    ]);
    expect(built.dictCount).toBe(1);
    expect(Object.keys(built.snapshot.dict ?? {})).toEqual(["a"]);
    expect(publishedDictView(built.snapshot, "a", "가지")).toMatchObject({ status: "approved", krdict: { targetCode: 100, example: "나무에 가지가 많다." }, stdict: null });
    expect(publishedDictView(built.snapshot, "a", "가지런히")).toBeNull();
    // 승인이 없으면 예전 모양 그대로(dict 칸 없음)
    expect("dict" in buildReleaseSnapshot(items, [], [], 2, "2026-12-02T00:00:00.000Z").snapshot).toBe(false);
  });

  it("compares cards regardless of key order", () => {
    expect(stableJson({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } })).toBe(stableJson({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }));
    expect(stableJson({ a: 1 })).not.toBe(stableJson({ a: 2 }));
  });
});

describe("dictionary review routes", () => {
  it("approves a dictionary sense, releases it to learners, and reopens it", async () => {
    const accountsRepo = createMemoryRepo({ teachers: [{ userId: "teacher-1", displayName: "김해온" }] });
    const auth = memoryTeacherAuth([{ email: "teacher@example.test", password: "correct horse", userId: "teacher-1" }]);
    const contentRepo = createMemoryContentRepo();
    await seedMemoryContentRepo(contentRepo, [], { storage: "r2", releasedAt: "2026-11-19T10:00:00.000Z" });
    const config: LearnConfig = { origin: TEST_ORIGIN, screenPreview: false, host: "127.0.0.1", port: 4174, ttsApiKey: null };
    const app = createLearnApp(
      config,
      {},
      {
        repo: accountsRepo,
        auth,
        sessionSecret: "test-session-secret-0123456789abcdef-0123456789",
        audio: createFixtureAudio({}),
        contentRepo,
        audioStore: createMemoryAudioStore({}),
        snapshotCache: createSnapshotCache(contentRepo, 60_000),
        ttsApiKey: null,
        now: () => new Date(),
        inviteOrigin: TEST_ORIGIN,
        secureCookies: false,
      },
    );
    const client = (cookie: string | null): TestApp => ({
      request(path, init = {}) {
        const headers = new Headers(init.headers);
        if (cookie) headers.set("cookie", cookie);
        return Promise.resolve(app.request(path, { ...init, headers }));
      },
    });
    const post = (target: TestApp, path: string, body: unknown) =>
      target.request(path, { method: "POST", headers: { origin: TEST_ORIGIN, "content-type": "application/json" }, body: JSON.stringify(body) });

    const loginRes = await post(client(null), "/api/teacher/login", { email: "teacher@example.test", password: "correct horse" });
    const teacher = client(`${TEACHER_COOKIE}=${cookieFrom(loginRes, TEACHER_COOKIE)}`);
    const learnerId = ((await (await post(teacher, "/api/teacher/learners", { nickname: "학습자", dictLanguages: ["en"] })).json()) as { id: string }).id;
    const inv = (await (await post(teacher, `/api/teacher/learners/${learnerId}/invitations`, {})).json()) as { url: string };
    const claimRes = await post(client(null), "/api/invitations/claim", {
      token: new URL(inv.url).hash.replace("#token=", ""),
      claimKey: crypto.randomUUID(),
    });
    const learner = client(`${DEVICE_COOKIE}=${cookieFrom(claimRes, DEVICE_COOKIE)}`);
    const dictView = async () => (await (await teacher.request("/api/teacher/content/dict")).json()) as DictReviewView;
    const releaseStatus = async () => (await (await teacher.request("/api/teacher/content/release-status")).json()) as ContentReleaseStatusView;
    const learnerWord = async (word: string) =>
      ((await (await learner.request("/api/learn/words")).json()) as { words: WordView[] }).words.find((row) => row.word === word);

    // 정적 자료에서 승인 전인 '가지'는 학습자 카드에 사전 풀이가 없고, 검수 대기에 두 사전의 뜻 번호와 함께 나온다.
    expect((await learner.request("/api/teacher/content/dict")).status).toBe(401);
    let view = await dictView();
    expect(view.writable).toBe(true);
    expect(view.counts.pending).toBe(Object.values(DICT_FILE.entries).filter((e) => e.status !== "approved").length);
    const row = view.rows.find((r) => r.word === "가지")!;
    const itemId = row.itemId;
    expect(row.state).toBe("pending");
    expect(row.krdict?.headword).toMatch(/^가지\d$/);
    expect(row.krdict?.senseLabel).toMatch(/^\d+번 뜻$/);
    expect(row.stdict?.headword).toMatch(/^가지\d\d$/);
    expect((await learnerWord("가지"))?.dict).toBeNull();
    const krHead = view.candidates["가지"]!.krdict.find((h) => h.headword === "가지1")!;
    const stHead = view.candidates["가지"]!.stdict.find((h) => h.headword === "가지01")!;
    expect(krHead.senses[0]!.label).toBe("1번 뜻");

    expect((await post(teacher, `/api/teacher/content/dict/${itemId}/approve`, { krdict: null, stdict: null })).status).toBe(400);
    expect((await post(teacher, `/api/teacher/content/dict/${itemId}/approve`, { krdict: { code: krHead.targetCode, sense: 99 }, stdict: null })).status).toBe(400);
    expect((await post(teacher, "/api/teacher/content/dict/00000000-0000-4000-8000-000000000000/approve", { krdict: { code: krHead.targetCode, sense: 1 }, stdict: null })).status).toBe(404);
    const approveRes = await post(teacher, `/api/teacher/content/dict/${itemId}/approve`, {
      krdict: { code: krHead.targetCode, sense: 1 },
      stdict: { code: stHead.targetCode, sense: 1 },
    });
    expect(approveRes.status).toBe(200);

    view = await dictView();
    expect(view.rows.find((r) => r.itemId === itemId)).toMatchObject({
      state: "approved",
      published: false,
      krdict: { headword: "가지1", senseLabel: "1번 뜻" },
      stdict: { headword: "가지01" },
    });
    expect(view.counts.approvedUnpublished).toBe(1);
    let status = await releaseStatus();
    expect(status).toMatchObject({ nextDictCount: 1, dictUnpublishedCount: 1, unpublishedApprovedCount: 1 });
    // 내보내기 전에는 학습자 카드가 그대로다.
    expect((await learnerWord("가지"))?.dict).toBeNull();

    // 내보내기 → 학습자 카드에 승인한 뜻이 보인다.
    const release = await post(teacher, "/api/teacher/content/releases", { note: "사전 풀이" });
    expect(release.status).toBe(201);
    expect(((await release.json()) as { status: ContentReleaseStatusView }).status).toMatchObject({ dictUnpublishedCount: 0, unpublishedApprovedCount: 0 });
    const shown = await learnerWord("가지");
    expect(shown?.dict).toMatchObject({ status: "approved", krdict: { targetCode: krHead.targetCode, definition: krHead.senses[0]!.definition }, stdict: { targetCode: stHead.targetCode } });
    view = await dictView();
    expect(view.rows.find((r) => r.itemId === itemId)?.published).toBe(true);

    // 승인 취소 → 다음 내보내기에서 빠진다.
    expect(((await (await post(teacher, `/api/teacher/content/dict/${itemId}/reopen`, {})).json()) as { removed: number }).removed).toBe(1);
    status = await releaseStatus();
    expect(status).toMatchObject({ nextDictCount: 0, dictUnpublishedCount: 1 });
    expect((await learnerWord("가지"))?.dict?.status).toBe("approved");
    await post(teacher, "/api/teacher/content/releases", {});
    expect((await learnerWord("가지"))?.dict).toBeNull();
  });
});
