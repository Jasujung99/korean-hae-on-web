import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { ContentSnapshot } from "../../content/snapshot.ts";
import { memoryTeacherAuth } from "../accounts/auth.ts";
import { createMemoryRepo } from "../accounts/memory-repo.ts";
import { DEVICE_COOKIE, TEACHER_COOKIE } from "../accounts/routes.ts";
import { cookieFrom, TEST_ORIGIN, type TestApp } from "../accounts/test-kit.ts";
import { createLearnApp } from "../app.ts";
import type { LearnConfig } from "../config.ts";
import { createFixtureAudio } from "../preview/audio.ts";
import type { WordView } from "../preview/contract.ts";
import { createMemoryAudioStore } from "./audio-store.ts";
import { createMemoryContentRepo, seedMemoryContentRepo } from "./memory-repo.ts";
import { createSnapshotAudio, createSnapshotCache, type CachedRelease, type SnapshotCache } from "./runtime.ts";

const SECRET = "test-session-secret-0123456789abcdef-0123456789";
const wav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
const WORD_AUDIO = "word-1871-모자--erinome";
const OTHER_AUDIO = "word-65-가족--erinome";

// 고치기 전과 같은 HMAC 규칙(이 시험이 따로 계산한다): 게시본 음원 ref = HMAC-SHA256(secret, "audio:<id>") 앞 20자.
const expectedRef = (id: string) => createHmac("sha256", SECRET).update(`audio:${id}`).digest("hex").slice(0, 20);

async function createKit() {
  const accountsRepo = createMemoryRepo({ teachers: [{ userId: "teacher-1", displayName: "김해온" }] });
  const auth = memoryTeacherAuth([{ email: "teacher@example.test", password: "correct horse", userId: "teacher-1" }]);
  const contentRepo = createMemoryContentRepo();
  const audioStore = createMemoryAudioStore({
    [`${WORD_AUDIO}.wav`]: wav,
    "sentence-1871-모자--erinome.wav": wav,
    [`${OTHER_AUDIO}.wav`]: wav,
  });
  await seedMemoryContentRepo(contentRepo, ["pw-아자--erinome", WORD_AUDIO, "sentence-1871-모자--erinome", OTHER_AUDIO], {
    storage: "r2",
    releasedAt: "2026-11-19T10:00:00.000Z",
  });
  const realCache = createSnapshotCache(contentRepo, 60_000);
  const first = await realCache.get();
  expect(first.fromRelease).toBe(true);

  // 게시본을 바꿔 끼울 수 있는 캐시: invalidate()하면 음원 하나가 빠진 새 snapshot 객체를 준다.
  let current: CachedRelease = first;
  const snapshotCache: SnapshotCache = {
    get: async () => current,
    latestRelease: () => contentRepo.latestRelease(),
    invalidate() {
      const audio: ContentSnapshot["audio"] = { ...first.snapshot.audio };
      delete audio[WORD_AUDIO];
      current = { snapshot: { ...first.snapshot, audio }, fromRelease: true };
    },
  };

  const built: ContentSnapshot[] = [];
  const config: LearnConfig = { origin: TEST_ORIGIN, screenPreview: false, host: "127.0.0.1", port: 4174 };
  const app = createLearnApp(
    config,
    {},
    {
      repo: accountsRepo,
      auth,
      sessionSecret: SECRET,
      audio: createFixtureAudio({}),
      contentRepo,
      audioStore,
      snapshotCache,
      snapshotAudioFactory: (snapshot, secret, store) => {
        built.push(snapshot);
        return createSnapshotAudio(snapshot, secret, store);
      },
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
  const teacher = client(`${TEACHER_COOKIE}=${cookieFrom(login, TEACHER_COOKIE)}`);
  const learnerId = ((await (await sendJson(teacher, "/api/teacher/learners", { nickname: "학습자", dictLanguages: ["ru"] })).json()) as { id: string }).id;
  const inv = (await (await sendJson(teacher, `/api/teacher/learners/${learnerId}/invitations`, {})).json()) as { url: string };
  const claim = await sendJson(client(null), "/api/invitations/claim", {
    token: new URL(inv.url).hash.replace("#token=", ""),
    claimKey: crypto.randomUUID(),
  });
  const learner = client(`${DEVICE_COOKIE}=${cookieFrom(claim, DEVICE_COOKIE)}`);
  return { learner, snapshotCache, first, built };
}

async function wordRefs(learner: TestApp): Promise<Array<string | null>> {
  const { words } = (await (await learner.request("/api/learn/words")).json()) as { words: WordView[] };
  const moja = words.find((row) => row.word === "모자");
  expect(moja).toBeDefined();
  return [moja?.wordAudioRef ?? null, ...(moja?.voices ?? []).map((voice) => voice.wordRef)];
}

describe("게시본 음원 주소 계산은 판마다 한 번", () => {
  it("같은 게시본으로 학습자 요청을 여러 번 보내도 createSnapshotAudio는 한 번만 불린다", async () => {
    const kit = await createKit();
    // 시험 준비(교사 로그인·학습자 연결)에서 이미 요청이 여러 번 지나갔다. 그 모두를 합쳐도 한 번이다.
    await wordRefs(kit.learner);
    await wordRefs(kit.learner);
    expect((await kit.learner.request("/api/learn/course")).status).toBe(200);
    expect(kit.built).toHaveLength(1);
    expect(kit.built[0]).toBe(kit.first.snapshot);
  });

  it("새 판을 내보내 snapshotCache가 새 snapshot을 주면 새 음원 목록으로 다시 만든다", async () => {
    const kit = await createKit();
    const before = await wordRefs(kit.learner);
    expect(before).toContain(expectedRef(WORD_AUDIO));

    kit.snapshotCache.invalidate();
    const after = await wordRefs(kit.learner);
    expect(kit.built).toHaveLength(2);
    expect(kit.built[1]).not.toBe(kit.built[0]);
    expect(kit.built[1]?.audio[WORD_AUDIO]).toBeUndefined();
    // 새 목록에서 빠진 음원은 더 이상 ref가 나가지 않는다(옛 목록을 쓰고 있지 않다는 뜻).
    expect(after).not.toContain(expectedRef(WORD_AUDIO));

    // 새 판도 다시 요청하면 그 판의 주소를 그대로 쓴다.
    await wordRefs(kit.learner);
    expect(kit.built).toHaveLength(2);
  });

  it("같은 음원 id의 ref는 고치기 전과 같은 HMAC 값이다", async () => {
    const kit = await createKit();
    const refs = await wordRefs(kit.learner);
    expect(refs).toContain(expectedRef(WORD_AUDIO));
    const direct = createSnapshotAudio(kit.first.snapshot, SECRET, createMemoryAudioStore({}));
    expect(direct.refFor(WORD_AUDIO)).toBe(expectedRef(WORD_AUDIO));
    expect(direct.refFor(OTHER_AUDIO)).toBe(expectedRef(OTHER_AUDIO));
    // 재사용한 주소 계산기도 두 번째 요청에서 같은 ref를 낸다.
    expect(await wordRefs(kit.learner)).toEqual(refs);
  });
});
