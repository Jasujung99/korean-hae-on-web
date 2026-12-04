import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { memoryTeacherAuth } from "./auth.ts";
import { createMemoryRepo } from "./memory-repo.ts";
import { DEVICE_COOKIE, TEACHER_COOKIE } from "./routes.ts";
import { cookieFrom, createTestAccounts, TEST_ORIGIN, type TestApp } from "./test-kit.ts";
import { createLearnApp } from "../app.ts";
import type { LearnConfig } from "../config.ts";
import { createMemoryAudioStore } from "../content/audio-store.ts";
import { createMemoryContentRepo, seedMemoryContentRepo } from "../content/memory-repo.ts";
import { createSnapshotCache } from "../content/runtime.ts";
import { createFixtureAudio } from "../preview/audio.ts";

// #16: 게시본에 없는 음원(초안·거절)은 학습자에게 나가지 않는다. 교사는 검수용으로 계속 받는다.
const SECRET = "test-session-secret-0123456789abcdef-0123456789";
const wav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
const PUBLISHED = "word-1871-모자--erinome";
const DRAFT = "word-draft-only--erinome";
// 게시본 음원 ref 규칙: HMAC-SHA256(secret, "audio:<id>") 앞 20자
const publishedRef = createHmac("sha256", SECRET).update(`audio:${PUBLISHED}`).digest("hex").slice(0, 20);
// 기본 음원(R2 전체 목록 자리): 초안 음원이 들어 있다. 시험용 ref는 ref-0.
const draftRef = "ref-0";

async function createKit() {
  const accountsRepo = createMemoryRepo({ teachers: [{ userId: "teacher-1", displayName: "김해온" }] });
  const auth = memoryTeacherAuth([{ email: "teacher@example.test", password: "correct horse", userId: "teacher-1" }]);
  const contentRepo = createMemoryContentRepo();
  await seedMemoryContentRepo(contentRepo, [PUBLISHED], { storage: "r2", releasedAt: "2026-11-19T10:00:00.000Z" });
  const audioStore = createMemoryAudioStore({ [`${PUBLISHED}.wav`]: wav });
  const defaultAudio = createFixtureAudio({ [DRAFT]: wav });
  expect(defaultAudio.refFor(DRAFT)).toBe(draftRef);
  const config: LearnConfig = { origin: TEST_ORIGIN, screenPreview: false, host: "127.0.0.1", port: 4174 };
  const app = createLearnApp(
    config,
    { readDistribution: (id) => (id === "approved-take" ? wav : null) },
    {
      repo: accountsRepo,
      auth,
      sessionSecret: SECRET,
      audio: defaultAudio,
      contentRepo,
      audioStore,
      snapshotCache: createSnapshotCache(contentRepo, 60_000),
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
  const sendJson = (target: TestApp, path: string, body: unknown) =>
    target.request(path, {
      method: "POST",
      headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const login = await sendJson(client(null), "/api/teacher/login", { email: "teacher@example.test", password: "correct horse" });
  const teacherCookie = `${TEACHER_COOKIE}=${cookieFrom(login, TEACHER_COOKIE)}`;
  const teacher = client(teacherCookie);
  const learnerId = ((await (await sendJson(teacher, "/api/teacher/learners", { nickname: "학습자", dictLanguages: ["ru"] })).json()) as { id: string }).id;
  const inv = (await (await sendJson(teacher, `/api/teacher/learners/${learnerId}/invitations`, {})).json()) as { url: string };
  const claim = await sendJson(client(null), "/api/invitations/claim", {
    token: new URL(inv.url).hash.replace("#token=", ""),
    claimKey: crypto.randomUUID(),
  });
  const learnerCookie = `${DEVICE_COOKIE}=${cookieFrom(claim, DEVICE_COOKIE)}`;
  return {
    teacher,
    learner: client(learnerCookie),
    both: client(`${learnerCookie}; ${teacherCookie}`),
    anon: client(null),
  };
}

describe("GET /api/sound/:ref — 게시본에 없는 음원", () => {
  it("학습자는 게시본에 없는 ref(초안 음원)를 404로 받고, 교사는 같은 ref를 200으로 받는다", async () => {
    const kit = await createKit();
    const asLearner = await kit.learner.request(`/api/sound/${draftRef}`);
    expect(asLearner.status).toBe(404);
    expect(await asLearner.json()).toEqual({ error: "audio_not_ready", display: "아직 준비 중" });

    const asTeacher = await kit.teacher.request(`/api/sound/${draftRef}`);
    expect(asTeacher.status).toBe(200);
    expect(asTeacher.headers.get("content-type")).toBe("audio/wav");
  });

  it("학습자 쿠키와 교사 쿠키가 함께 있으면 교사로 본다", async () => {
    const kit = await createKit();
    expect((await kit.both.request(`/api/sound/${draftRef}`)).status).toBe(200);
  });

  it("게시본에 있는 ref는 학습자도 200으로 받는다", async () => {
    const kit = await createKit();
    const learner = await kit.learner.request(`/api/sound/${publishedRef}`);
    expect(learner.status).toBe(200);
    expect((await kit.teacher.request(`/api/sound/${publishedRef}`)).status).toBe(200);
  });

  it("연결되지 않은 요청은 401이다", async () => {
    const kit = await createKit();
    expect((await kit.anon.request(`/api/sound/${draftRef}`)).status).toBe(401);
    expect((await kit.anon.request(`/api/sound/${publishedRef}`)).status).toBe(401);
  });

  it("게시본이 없어 참고 JSON으로 대신 쓰는 앱(기본 음원과 같은 목록)은 학습자도 예전처럼 받는다", async () => {
    const k = await createTestAccounts({ audio: createFixtureAudio({ [DRAFT]: wav }) });
    const learner = await k.addConnectedLearner("마리아");
    const response = await k.client(`${DEVICE_COOKIE}=${learner.cookie}`).request(`/api/sound/${draftRef}`);
    expect(response.status).toBe(200);
  });
});

describe("GET /api/audio/:id — 계정이 설정된 앱", () => {
  it("쿠키가 없으면 401 not_connected다", async () => {
    const kit = await createKit();
    const response = await kit.anon.request("/api/audio/approved-take");
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "not_connected" });
  });

  it("연결된 학습자와 로그인한 교사는 배포본 음원을 받는다", async () => {
    const kit = await createKit();
    for (const who of [kit.learner, kit.teacher]) {
      const response = await who.request("/api/audio/approved-take");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("audio/wav");
      expect((await who.request("/api/audio/not-recorded")).status).toBe(404);
    }
  });
});

describe("GET /api/audio/:id — 계정이 없는 로컬 미리보기", () => {
  it("지금처럼 쿠키 없이 받는다", async () => {
    const config: LearnConfig = { origin: TEST_ORIGIN, screenPreview: false, host: "127.0.0.1", port: 4174 };
    const app = createLearnApp(config, { readDistribution: (id) => (id === "approved-take" ? wav : null) });
    expect((await app.request("/api/audio/approved-take")).status).toBe(200);
    expect((await app.request("/api/audio/not-recorded")).status).toBe(404);
  });
});
