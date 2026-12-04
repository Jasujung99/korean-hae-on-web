import { describe, expect, it } from "vitest";
import { buildReleaseSnapshot, exampleSlots, snapshotSentenceAudioBase, snapshotWordAudioBase, type ReleaseCandidateAsset, type ReleaseCandidateItem } from "../../content/snapshot.ts";
import { voicedAudioId } from "../../content/practice-voices.ts";
import { createLearnApp } from "../app.ts";
import { memoryTeacherAuth } from "../accounts/auth.ts";
import { createMemoryRepo } from "../accounts/memory-repo.ts";
import { DEVICE_COOKIE, TEACHER_COOKIE } from "../accounts/routes.ts";
import { cookieFrom, TEST_ORIGIN, type TestApp } from "../accounts/test-kit.ts";
import type { LearnConfig } from "../config.ts";
import { createFixtureAudio } from "../preview/audio.ts";
import type { ContentReleaseStatusView, CourseView, TeacherContentView, WordView } from "../preview/contract.ts";
import { createMemoryAudioStore } from "./audio-store.ts";
import { createMemoryContentRepo, seedMemoryContentRepo } from "./memory-repo.ts";
import { createSnapshotCache } from "./runtime.ts";

const wav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);

async function createContentTestKit() {
  const accountsRepo = createMemoryRepo({
    teachers: [{ userId: "teacher-1", displayName: "김해온" }],
  });
  const auth = memoryTeacherAuth([{ email: "teacher@example.test", password: "correct horse", userId: "teacher-1" }]);
  const contentRepo = createMemoryContentRepo();
  const audioStore = createMemoryAudioStore({
    "word-1871-모자--erinome.wav": wav,
    "sentence-1871-모자--erinome.wav": wav,
    "word-65-가족--erinome.wav": wav,
  });
  await seedMemoryContentRepo(
    contentRepo,
    ["pw-아자--erinome", "word-1871-모자--erinome", "sentence-1871-모자--erinome", "word-65-가족--erinome"],
    { storage: "r2", releasedAt: "2026-11-19T10:00:00.000Z" },
  );
  const snapshotCache = createSnapshotCache(contentRepo, 60_000);
  const config: LearnConfig = { origin: TEST_ORIGIN, screenPreview: false, host: "127.0.0.1", port: 4174 };
  const app = createLearnApp(
    config,
    {},
    {
      repo: accountsRepo,
      auth,
      sessionSecret: "test-session-secret-0123456789abcdef-0123456789",
      audio: createFixtureAudio({}),
      contentRepo,
      audioStore,
      snapshotCache,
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
  const sendJson = (target: TestApp, method: "POST" | "PATCH", path: string, body: unknown) =>
    target.request(path, {
      method,
      headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  const loginRes = await sendJson(client(null), "POST", "/api/teacher/login", {
    email: "teacher@example.test",
    password: "correct horse",
  });
  const teacher = client(`${TEACHER_COOKIE}=${cookieFrom(loginRes, TEACHER_COOKIE)}`);

  const learnerId = (
    (await (await sendJson(teacher, "POST", "/api/teacher/learners", { nickname: "학습자", dictLanguages: ["ru"] })).json()) as {
      id: string;
    }
  ).id;
  const inv = (await (await sendJson(teacher, "POST", `/api/teacher/learners/${learnerId}/invitations`, {})).json()) as {
    url: string;
  };
  const token = new URL(inv.url).hash.replace("#token=", "");
  const claimRes = await sendJson(client(null), "POST", "/api/invitations/claim", {
    token,
    claimKey: crypto.randomUUID(),
  });
  const learner = client(`${DEVICE_COOKIE}=${cookieFrom(claimRes, DEVICE_COOKIE)}`);

  return { teacher, learner, anon: client(null), sendJson, contentRepo, snapshotCache };
}

describe("content CRUD, versioning, hiding, and stale tracking (stage 3)", () => {
  it("keeps newly added or approved words out of learner endpoints until a release is published", async () => {
    const kit = await createContentTestKit();

    const createdRes = await kit.sendJson(kit.teacher, "POST", "/api/teacher/content/items", {
      groupId: "j_ch_jj",
      stage: "Stage 1-A",
      consonant: "ㅈ",
      word: "새모자",
      gloss: "머리에 새로 쓰는 것",
      example: "새모자를 썼어요.",
    });
    expect(createdRes.status).toBe(201);
    const { item } = (await createdRes.json()) as { item: { id: string; status: string; source: string; entryId: number | null } };
    expect(item.status).toBe("draft");
    expect(item.source).toBe("teacher");
    expect(item.entryId).toBeNull();

    // 승인해도 내보내기 전에는 학습자 화면에 안 보인다.
    expect((await kit.sendJson(kit.teacher, "POST", `/api/teacher/content/items/${item.id}/approve`, {})).status).toBe(200);
    const beforeWords = ((await (await kit.learner.request("/api/learn/words")).json()) as { words: WordView[] }).words;
    expect(beforeWords.some((w) => w.word === "새모자")).toBe(false);
    const beforeCourse = (await (await kit.learner.request("/api/learn/course")).json()) as CourseView;
    const beforeStage1ACount = beforeCourse.groups[0]?.stages.find((s) => s.stage === "Stage 1-A")?.count;

    // 새 게시본 반영 후에는 학습자 화면에 보인다.
    const [allItems, stage0, assets] = await Promise.all([
      kit.contentRepo.listItems({ includeHidden: false }),
      kit.contentRepo.listStageZero(),
      kit.contentRepo.listAudioAssets(),
    ]);
    const built = buildReleaseSnapshot(
      allItems as ReleaseCandidateItem[],
      stage0,
      assets as ReleaseCandidateAsset[],
      2,
      new Date().toISOString(),
    );
    await kit.contentRepo.createRelease({
      releasedBy: "teacher-1",
      note: "새 단어 반영",
      snapshot: built.snapshot,
      itemCount: built.itemCount,
      audioCount: built.audioCount,
    });
    kit.snapshotCache.invalidate();

    const afterWords = ((await (await kit.learner.request("/api/learn/words")).json()) as { words: WordView[] }).words;
    expect(afterWords.some((w) => w.word === "새모자")).toBe(true);
    const afterCourse = (await (await kit.learner.request("/api/learn/course")).json()) as CourseView;
    const afterStage1ACount = afterCourse.groups[0]?.stages.find((s) => s.stage === "Stage 1-A")?.count;
    expect(afterStage1ACount).toBe((beforeStage1ACount ?? 0) + 1);
  });

  it("records version history on edits, marks audio stale without tainting shared group words, and hides without deleting", async () => {
    const kit = await createContentTestKit();
    const content = (await (await kit.teacher.request("/api/teacher/content?group=j_ch_jj")).json()) as TeacherContentView;
    const moja = content.stages[0]?.items.find((item) => item.word === "모자");
    const gajok = content.stages[0]?.items.find((item) => item.word === "가족");
    expect(moja).toBeDefined();
    expect(gajok).toBeDefined();

    // 다른 묶음의 자음은 거절한다.
    const badConsonant = await kit.sendJson(kit.teacher, "PATCH", `/api/teacher/content/items/${moja!.id}`, {
      consonant: "ㅅ",
    });
    expect(badConsonant.status).toBe(400);

    // 뜻만 고치면 음원은 stale 되지 않고 판만 쌓인다.
    const glossEdit = await kit.sendJson(kit.teacher, "PATCH", `/api/teacher/content/items/${moja!.id}`, {
      gloss: "햇볕을 가리는 물건.",
      reason: "뜻 다듬기",
    });
    expect(glossEdit.status).toBe(200);
    expect(await glossEdit.json()).toMatchObject({ changedFields: ["gloss"], staleMarked: 0 });

    // 예문을 고치면 예문 음원만 stale=true가 되고 단어 음원은 그대로 approved다.
    const exampleEdit = await kit.sendJson(kit.teacher, "PATCH", `/api/teacher/content/items/${moja!.id}`, {
      example: "밖에 나갈 때 모자를 썼어요.",
      reason: "예문 교체",
    });
    expect(exampleEdit.status).toBe(200);
    expect(await exampleEdit.json()).toMatchObject({ changedFields: ["example"], staleMarked: 1 });

    const afterMojaView = (await (await kit.teacher.request("/api/teacher/content?group=j_ch_jj")).json()) as TeacherContentView;
    const updatedMoja = afterMojaView.stages[0]?.items.find((item) => item.id === moja!.id);
    expect(updatedMoja?.wordAudio.erinome?.state).toBe("approved");
    expect(updatedMoja?.exampleAudio?.erinome?.state).toBe("stale");

    // 단어를 바꾸면 기존 단어 음원(word-1871-모자--erinome)이 item_id를 따라 stale 상태로 연결된다.
    const wordEdit = await kit.sendJson(kit.teacher, "PATCH", `/api/teacher/content/items/${moja!.id}`, {
      word: "모자들",
      reason: "복수형 시험",
    });
    expect(wordEdit.status).toBe(200);
    const afterRename = (await (await kit.teacher.request("/api/teacher/content?group=j_ch_jj")).json()) as TeacherContentView;
    const renamed = afterRename.stages[0]?.items.find((item) => item.id === moja!.id);
    expect(renamed?.wordAudio.erinome?.state).toBe("stale");

    // 판 기록 확인
    const versionsRes = await kit.teacher.request(`/api/teacher/content/items/${moja!.id}/versions`);
    const versions = ((await versionsRes.json()) as { versions: Array<{ version: number; changedFields: string[]; reason: string | null }> }).versions;
    expect(versions.map((v) => v.version)).toEqual([4, 3, 2, 1]);
    expect(versions[0]).toMatchObject({ changedFields: ["word"], reason: "복수형 시험" });

    // 2개 묶음이 공유하는 단어('가족') 한쪽을 고쳐도 다른 묶음(g_k_kk)의 공유 음원은 stale 처리되지 않는다.
    await kit.sendJson(kit.teacher, "PATCH", `/api/teacher/content/items/${gajok!.id}`, { word: "대가족" });
    const gkkView = (await (await kit.teacher.request("/api/teacher/content?group=g_k_kk")).json()) as TeacherContentView;
    const gkkGajok = gkkView.stages.flatMap((s) => s.items).find((item) => item.word === "가족");
    expect(gkkGajok?.wordAudio.erinome?.state).toBe("approved");
    expect(snapshotWordAudioBase(gkkGajok!)).toBe("word-65-가족");
    expect(snapshotSentenceAudioBase({ ...gkkGajok!, groupId: "g_k_kk" })).toBe("sentence-65-가족-g_k_kk");

    // 숨기기는 영구 삭제가 아니라 status='hidden' 처리한다.
    const hideRes = await kit.sendJson(kit.teacher, "POST", `/api/teacher/content/items/${moja!.id}/hide`, { reason: "보류" });
    expect(hideRes.status).toBe(200);
    const dbRow = await kit.contentRepo.getItem(moja!.id);
    expect(dbRow?.status).toBe("hidden");
    const afterHide = (await (await kit.teacher.request("/api/teacher/content?group=j_ch_jj")).json()) as TeacherContentView;
    expect(afterHide.groups.find((g) => g.id === "j_ch_jj")?.count).toBe(102);

    // 인증 없는 요청은 401
    expect((await kit.sendJson(kit.anon, "POST", "/api/teacher/content/items", { groupId: "j_ch_jj", stage: "Stage 1", consonant: "ㅈ", word: "가" })).status).toBe(401);
    expect((await kit.sendJson(kit.learner, "POST", "/api/teacher/content/items", { groupId: "j_ch_jj", stage: "Stage 1", consonant: "ㅈ", word: "가" })).status).toBe(401);
  });

  it("keeps up to five examples per word, each with its own audio cells, and rejects a sixth or duplicates", async () => {
    const kit = await createContentTestKit();
    const view = (await (await kit.teacher.request("/api/teacher/content?group=j_ch_jj")).json()) as TeacherContentView;
    const moja = view.stages.flatMap((s) => s.items).find((item) => item.word === "모자")!;
    const path = `/api/teacher/content/items/${moja.id}`;

    const tooMany = await kit.sendJson(kit.teacher, "PATCH", path, { extraExamples: ["가", "나", "다", "라", "마"] });
    expect(tooMany.status).toBe(400);
    const duplicate = await kit.sendJson(kit.teacher, "PATCH", path, { extraExamples: [moja.example] });
    expect(duplicate.status).toBe(400);

    const ok = await kit.sendJson(kit.teacher, "PATCH", path, { extraExamples: ["모자를 벗고 들어갔어요.", "", "새 모자를 샀어요."] });
    expect(ok.status).toBe(200);
    const after = (await (await kit.teacher.request("/api/teacher/content?group=j_ch_jj")).json()) as TeacherContentView;
    const item = after.stages.flatMap((s) => s.items).find((row) => row.id === moja.id)!;
    expect(item.extraExamples?.map((row) => [row.index, row.text])).toEqual([
      [2, "모자를 벗고 들어갔어요."],
      [3, "새 모자를 샀어요."],
    ]);
    // 2~5번 음원은 아직 없고, 1번 예문의 음원을 '다시 만들어야 함'으로 빌려 쓰지 않는다.
    expect(item.extraExamples?.[0]?.audio.erinome?.state).toBe("missing");
    expect(item.exampleAudio?.erinome?.state).toBe("approved");
    const versions = (await (await kit.teacher.request(`${path}/versions`)).json()) as { versions: Array<{ changedFields: string[] }> };
    expect(versions.versions.some((row) => row.changedFields.includes("extraExamples"))).toBe(true);
  });

  it("keeps an approved extra example when example 1 is edited and its new audio is approved", async () => {
    const kit = await createContentTestKit();
    const moja = (await kit.contentRepo.listItems()).find((item) => item.word === "모자" && item.groupId === "j_ch_jj");
    if (!moja) throw new Error("모자 항목이 없습니다");
    const extraText = "모자를 벗고 들어갔어요.";
    const saved = await kit.sendJson(kit.teacher, "PATCH", `/api/teacher/content/items/${moja.id}`, {
      extraExamples: [extraText],
    });
    expect(saved.status).toBe(200);

    const withExtra = await kit.contentRepo.getItem(moja.id);
    if (!withExtra) throw new Error("항목을 다시 읽지 못했습니다");
    const extraBase = exampleSlots(withExtra).find((slot) => slot.index === 2)?.audioBase;
    if (!extraBase) throw new Error("예문 2 음원 id가 없습니다");
    const example1Id = voicedAudioId(snapshotSentenceAudioBase(withExtra), "erinome");
    const extraId = voicedAudioId(extraBase, "erinome");
    const asset = (audioId: string, stale: boolean) =>
      kit.contentRepo.insertAudioAsset({
        audioId,
        itemId: moja.id,
        kind: "sentence",
        voiceKey: "erinome",
        storage: "r2",
        objectKey: `a/${audioId}-${stale ? "old" : "live"}.m4a`,
        mime: "audio/mp4",
        bytes: 100,
        durationMs: 500,
        sha256: stale ? "old" : "live",
        status: "approved",
        stale,
        source: "ui_single",
        model: "m",
        stylePrompt: null,
        text: extraText,
        generatedAt: stale ? "2026-11-20T00:00:00.000Z" : "2026-11-21T00:00:00.000Z",
      });
    const extraLive = await asset(extraId, false);
    const extraStale = await asset(extraId, true);

    const edited = await kit.sendJson(kit.teacher, "PATCH", `/api/teacher/content/items/${moja.id}`, {
      example: "밖에 나갈 때 모자를 썼어요.",
      reason: "예문 1만 교체",
    });
    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({ changedFields: ["example"], staleMarked: 1 });

    const beforeApprove = await kit.contentRepo.listAudioAssets();
    expect(beforeApprove.find((row) => row.audioId === example1Id && row.status === "approved")).toMatchObject({ stale: true });
    expect(beforeApprove.find((row) => row.id === extraLive.id)).toMatchObject({ status: "approved", stale: false });
    expect(beforeApprove.find((row) => row.id === extraStale.id)).toMatchObject({ status: "approved", stale: true });

    const fresh = await kit.contentRepo.insertAudioAsset({
      audioId: example1Id,
      itemId: moja.id,
      kind: "sentence",
      voiceKey: "erinome",
      storage: "r2",
      objectKey: "a/example1-fresh.m4a",
      mime: "audio/mp4",
      bytes: 120,
      durationMs: 600,
      sha256: "fresh",
      status: "draft",
      stale: false,
      source: "ui_single",
      model: "m",
      stylePrompt: null,
      text: "밖에 나갈 때 모자를 썼어요.",
      generatedAt: "2026-11-24T00:00:00.000Z",
    });
    expect((await kit.sendJson(kit.teacher, "POST", `/api/teacher/content/audio/${fresh.id}/approve`, {})).status).toBe(200);

    const afterApprove = await kit.contentRepo.listAudioAssets();
    expect(afterApprove.find((row) => row.id === extraLive.id)).toMatchObject({ status: "approved", stale: false });
    expect(afterApprove.find((row) => row.id === extraStale.id)).toMatchObject({ status: "approved", stale: true });
    expect(afterApprove.find((row) => row.id === fresh.id)).toMatchObject({ status: "approved", stale: false });

    const released = await kit.sendJson(kit.teacher, "POST", "/api/teacher/content/releases", { note: "예문 1 교체" });
    expect(released.status).toBe(201);
    const snapshot = (await kit.contentRepo.latestRelease())?.snapshot;
    expect(snapshot?.audio[extraId]?.assetId).toBe(extraLive.id);
    expect(snapshot?.audio[example1Id]?.assetId).toBe(fresh.id);
    expect(Object.values(snapshot?.audio ?? {}).some((entry) => entry.assetId === extraStale.id)).toBe(false);
  });

  it("leaves hidden-word audio out of the release and the pending counts without deleting the rows", async () => {
    const kit = await createContentTestKit();
    const status = async () => (await (await kit.teacher.request("/api/teacher/content/release-status")).json()) as ContentReleaseStatusView;
    const before = await status();
    const moja = (await kit.contentRepo.listItems()).find((item) => item.word === "모자" && item.groupId === "j_ch_jj");
    if (!moja) throw new Error("모자 항목이 없습니다");
    const wordAudioId = voicedAudioId(snapshotWordAudioBase(moja), "erinome");
    const sentenceAudioId = voicedAudioId(snapshotSentenceAudioBase(moja), "erinome");
    const draft = await kit.contentRepo.insertAudioAsset({
      audioId: voicedAudioId(snapshotWordAudioBase(moja), "charon"),
      itemId: moja.id,
      kind: "word",
      voiceKey: "charon",
      storage: "r2",
      objectKey: "a/moja-charon-draft.m4a",
      mime: "audio/mp4",
      bytes: 80,
      durationMs: 400,
      sha256: "draft",
      status: "draft",
      stale: false,
      source: "ui_single",
      model: "m",
      stylePrompt: "flat",
      text: moja.word,
      generatedAt: "2026-11-23T00:00:00.000Z",
    });
    const stale = await kit.contentRepo.insertAudioAsset({
      audioId: voicedAudioId(snapshotWordAudioBase(moja), "sulafat"),
      itemId: moja.id,
      kind: "word",
      voiceKey: "sulafat",
      storage: "r2",
      objectKey: "a/moja-sulafat-stale.m4a",
      mime: "audio/mp4",
      bytes: 80,
      durationMs: 400,
      sha256: "stale",
      status: "approved",
      stale: true,
      source: "ui_single",
      model: "m",
      stylePrompt: "flat",
      text: moja.word,
      generatedAt: "2026-11-23T00:00:00.000Z",
    });
    const withPending = await status();
    expect(withPending.draftAudioCount).toBe(before.draftAudioCount + 1);
    expect(withPending.staleAudioCount).toBe(before.staleAudioCount + 1);

    expect((await kit.sendJson(kit.teacher, "POST", `/api/teacher/content/items/${moja.id}/hide`, { reason: "보류" })).status).toBe(200);
    const hidden = await status();
    expect(hidden.draftAudioCount).toBe(before.draftAudioCount);
    expect(hidden.staleAudioCount).toBe(before.staleAudioCount);
    expect(await kit.contentRepo.getAudioAsset(draft.id)).toMatchObject({ status: "draft", stale: false });
    expect(await kit.contentRepo.getAudioAsset(stale.id)).toMatchObject({ status: "approved", stale: true });
    const keptWord = (await kit.contentRepo.listAudioAssets()).find((row) => row.audioId === wordAudioId && row.status === "approved");
    expect(keptWord).toMatchObject({ status: "approved", stale: false, itemId: moja.id });

    const stage0 = (await kit.contentRepo.listAudioAssets()).find((row) => row.audioId === "pw-아자--erinome");
    const shared = (await kit.contentRepo.listAudioAssets()).find((row) => row.audioId === "word-65-가족--erinome");
    expect(stage0?.itemId).toBeNull();
    expect(shared?.itemId).toBeNull();

    expect((await kit.sendJson(kit.teacher, "POST", "/api/teacher/content/releases", { note: "모자 숨김" })).status).toBe(201);
    const hiddenRelease = await kit.contentRepo.latestRelease();
    expect(hiddenRelease?.snapshot.audio[wordAudioId]).toBeUndefined();
    expect(hiddenRelease?.snapshot.audio[sentenceAudioId]).toBeUndefined();
    expect(hiddenRelease?.snapshot.audio["pw-아자--erinome"]).toBeDefined();
    expect(hiddenRelease?.snapshot.audio["word-65-가족--erinome"]).toBeDefined();
    expect(hiddenRelease?.audioCount).toBe(Object.keys(hiddenRelease?.snapshot.audio ?? {}).length);

    const created = await kit.sendJson(kit.teacher, "POST", "/api/teacher/content/items", {
      groupId: "j_ch_jj",
      stage: "Stage 1-A",
      consonant: "ㅈ",
      word: "초안말",
      gloss: "아직 초안",
      example: "초안 예문입니다.",
    });
    const draftItem = ((await created.json()) as { item: { id: string } }).item;
    const draftItemAudioId = "word-draft-only--erinome";
    await kit.contentRepo.insertAudioAsset({
      audioId: draftItemAudioId,
      itemId: draftItem.id,
      kind: "word",
      voiceKey: "erinome",
      storage: "r2",
      objectKey: "a/draft-item-approved.m4a",
      mime: "audio/mp4",
      bytes: 80,
      durationMs: 400,
      sha256: "draft-item",
      status: "approved",
      stale: false,
      source: "ui_single",
      model: "m",
      stylePrompt: "flat",
      text: "초안말",
      generatedAt: "2026-11-24T00:00:00.000Z",
    });
    await kit.contentRepo.insertAudioAsset({
      audioId: "word-draft-only--charon",
      itemId: draftItem.id,
      kind: "word",
      voiceKey: "charon",
      storage: "r2",
      objectKey: "a/draft-item-draft.m4a",
      mime: "audio/mp4",
      bytes: 80,
      durationMs: 400,
      sha256: "draft-item-draft",
      status: "draft",
      stale: false,
      source: "ui_single",
      model: "m",
      stylePrompt: "flat",
      text: "초안말",
      generatedAt: "2026-11-24T00:00:00.000Z",
    });
    const withDraftItem = await status();
    expect(withDraftItem.draftAudioCount).toBe(hidden.draftAudioCount + 1);
    expect((await kit.sendJson(kit.teacher, "POST", "/api/teacher/content/releases", { note: "초안 단어" })).status).toBe(201);
    const draftRelease = await kit.contentRepo.latestRelease();
    expect(draftRelease?.snapshot.audio[draftItemAudioId]).toBeUndefined();
    expect(draftRelease?.snapshot.audio["pw-아자--erinome"]).toBeDefined();

    await kit.contentRepo.updateItem(moja.id, { status: "approved" }, { changedFields: ["status"], reason: "다시 보이기", editedBy: "teacher-1" });
    const restored = await status();
    expect(restored.draftAudioCount).toBe(withDraftItem.draftAudioCount + 1);
    expect(restored.staleAudioCount).toBe(hidden.staleAudioCount + 1);
    expect((await kit.sendJson(kit.teacher, "POST", "/api/teacher/content/releases", { note: "모자 복귀" })).status).toBe(201);
    const back = await kit.contentRepo.latestRelease();
    expect(back?.snapshot.audio[wordAudioId]?.assetId).toBe(keptWord?.id);
    expect(back?.snapshot.audio[sentenceAudioId]).toBeDefined();
  });
});
