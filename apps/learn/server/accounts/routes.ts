// 개인 초대·기기 세션·교사 API. 문서: docs/adult-phoneme-app/02-invitation-and-device-session.md
// - 초대 링크는 끊을 때까지 여러 기기에서 연다. 여는 것(GET)이나 확인(inspect)만으로는 연결하지 않고, '이 기기에서 시작하기'(claim)로만 연결한다.
// - 새 링크·끊기·종료는 이미 연 초대와 기기를 저장소에서 한 번에 끊는다(phoneme_issue_invitation·phoneme_cut_sori).
// - 학습자는 HttpOnly 기기 쿠키로, 교사는 HttpOnly 교사 쿠키로 서버가 정한다. 화면이 보낸 id를 권한 근거로 쓰지 않는다.
// - 토큰 원문은 저장하거나 기록하지 않는다. 초대 원문은 발급 응답에서 한 번만 돌려준다.
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { FLASH_TTS_MODEL, FLAT_READING_STYLE } from "../../content/tts/pipeline.ts";
import { DEFAULT_PRACTICE_VOICE, PRACTICE_VOICES, isPracticeVoiceKey, voicedAudioId } from "../../content/practice-voices.ts";
import { PRACTICE_ITEMS } from "../../content/practice.ts";
import { snapshotFromReferenceJson, type ContentSnapshot } from "../../content/snapshot.ts";
import { AUDITION_TEXT, AUDITION_VOICES, auditionAudioId, flatAuditionAudioId } from "../../content/voices.ts";
import type { AudioObjectStore } from "../content/audio-store.ts";
import type { ContentRepo } from "../content/repo.ts";
import { createListeningTestRoutes } from "../content/listening-tests.ts";
import { createContentRoutes } from "../content/routes.ts";
import { createExamActivityRoutes, type ExamDb } from "../exam-activity.ts";
import { createListenInviteRoutes, type ListenInviteRepo } from "../listen-invites.ts";
import { createAssetsInventoryAudio, createSnapshotAudio, createSnapshotCache, type SnapshotCache } from "../content/runtime.ts";
import { isMissingContentTableError } from "../content/supabase-repo.ts";
import { audioPicker, createPracticeRoutes, readJson, serveAudio, type LearnVars } from "../learn/practice.ts";
import type { PreviewAudio } from "../preview/audio.ts";
import type {
  InviteInspectView,
  InviteIssued,
  InviteStatus,
  LearnerSettings,
  MeView,
  PracticeVoiceView,
  TeacherDevice,
  TeacherLearnerRow,
  TeacherNoteView,
  TeacherView,
  VoicesView,
} from "../preview/contract.ts";
import { exampleDetail, EXAMPLE_LEARNER } from "../preview/example.ts";
import { buildInventory } from "../preview/inventory.ts";
import { detail, firstAnswers, summarize } from "../preview/observe.ts";
import { wordActivity } from "../preview/observe-words.ts";
import { createSharedAttemptLimiter, deviceTokenFor, makeHasher, randomToken, type TeacherAuth } from "./auth.ts";
import { createEventCache } from "./events.ts";
import { isLive, parseDictLanguages, type AccountsRepo, type DeviceRow, type InvitationRow, type LearnerNoteRow, type LearnerRow } from "./repo.ts";

export const DEVICE_COOKIE = "learn_device";
export const TEACHER_COOKIE = "learn_teacher";
/** 해온 듣기(apps/listen)의 기기 쿠키와 같은 기간. 끝나면 같은 링크를 다시 열면 된다. */
const DEVICE_TTL_MS = 180 * 24 * 60 * 60_000;
/** 교사 카드에서 '최근에 쓴 기기'로 보는 기간 */
const DEVICE_RECENT_MS = 30 * 24 * 60 * 60_000;
const TEACHER_TTL_MS = 12 * 60 * 60_000;
const TOKEN = /^[A-Za-z0-9_-]{20,128}$/;
const CLAIM_KEY = /^[A-Za-z0-9-]{16,64}$/;
const NOTE_MAX = 2000;
const DICT_LABEL = { ru: "Русский", en: "English", es: "Español", fr: "Français" } as const;

export type AccountsDeps = {
  repo: AccountsRepo;
  auth: TeacherAuth;
  sessionSecret: string;
  audio: PreviewAudio;
  /** 초대 링크에 쓰는 주소. 비우면 요청이 들어온 주소를 쓴다. */
  inviteOrigin: string | null;
  /** https 주소에서만 쿠키에 Secure를 붙인다(로컬·같은 와이파이 HTTP 시험용). */
  secureCookies: boolean;
  /** 개발 미리보기: 검수 전 사전 풀이도 '검수 전' 표시와 함께 보낸다. 운영에서는 끈다. */
  dictReview?: boolean;
  /** 단건 TTS 생성 키. 비어 있으면 생성 준비 안 됨 상태 */
  ttsApiKey?: string | null;
  contentRepo?: ContentRepo;
  audioStore?: AudioObjectStore;
  snapshotCache?: SnapshotCache;
  /** 게시본 음원 주소 계산기. 시험에서 부른 횟수를 세려고 바꿀 수 있다. 운영은 createSnapshotAudio를 쓴다. */
  snapshotAudioFactory?: typeof createSnapshotAudio;
  ttsFetcher?: typeof fetch;
  now?: () => Date;
  /** 학습 기록을 읽을 때마다 캐시를 비운다. 운영 워커가 앱을 재사용할 때 쓴다. */
  reloadEventCache?: boolean;
  /** 해온 듣기 초대 링크 저장소와 듣기 앱 주소. 둘 다 있어야 사람 카드에서 듣기 링크를 연다. */
  listenInvites?: ListenInviteRepo | null;
  listenOrigin?: string | null;
  /** 공개 시험 활동 기록(D1 haeon-exam). 읽기만 한다. */
  examDb?: ExamDb | null;
};

type TeacherVars = { Variables: { teacherId: string } };

function inviteStatus(row: InvitationRow | undefined, now: Date): InviteStatus {
  if (!row) return "none";
  if (row.revokedAt) return "revoked";
  // 만료가 있는 옛 초대는 한 번만 쓴다.
  if (row.expiresAt && (row.consumedAt || Date.parse(row.expiresAt) <= now.getTime())) return "expired";
  return row.consumedAt ? "used" : "open";
}

const closedInvite = (status: "invalid" | "revoked" | "expired"): InviteInspectView => ({
  status,
  nickname: null,
  dictLanguages: null,
  connected: false,
});

function settingsOf(learner: LearnerRow): LearnerSettings {
  return {
    style: learner.uiStyle,
    items: learner.itemKind,
    dictLanguages: [...learner.dictLanguages],
    practiceVoice: isPracticeVoiceKey(learner.practiceVoice) ? learner.practiceVoice : DEFAULT_PRACTICE_VOICE,
    exampleReading: learner.exampleReading === "turns" ? "turns" : "spoken",
  };
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return text.length >= 1 && text.length <= max ? text : null;
}

/** 모어: 비우면 null, 1~40자. undefined는 틀린 값. */
/** 짝 없는 서로게이트(깨진 UTF-16)는 DB가 받지 못하므로 미리 거른다. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function homeLanguageInput(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string" || LONE_SURROGATE.test(value)) return undefined;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!text) return null;
  return text.length <= 40 ? text : undefined;
}

/** 메모 본문: 줄바꿈은 살리고 다른 제어 문자는 뺀다. 1~2000자. */
function noteText(value: unknown): string | null {
  if (typeof value !== "string" || LONE_SURROGATE.test(value)) return null;
  const text = value.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").trim();
  return text.length >= 1 && text.length <= NOTE_MAX ? text : null;
}

/** 운영은 Cloudflare가 넣는 주소, 로컬 Node는 프록시 헤더나 "local". */
function clientAddress(c: Context): string {
  const connecting = c.req.header("cf-connecting-ip")?.trim();
  if (connecting) return connecting;
  const forwarded = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || "local";
}

/** 마지막으로 연 때가 최근인 기기부터. 아직 다시 열지 않은 기기는 연결한 때로 본다. */
function devicesOf(learnerId: string, rows: DeviceRow[], now: Date): TeacherDevice[] {
  return rows
    .filter((row) => row.learnerId === learnerId)
    .map((row) => {
      const lastOpenedAt = row.lastSeenAt ?? row.createdAt;
      return {
        label: row.label,
        connectedAt: row.createdAt,
        lastOpenedAt,
        recent: Date.parse(lastOpenedAt) > now.getTime() - DEVICE_RECENT_MS,
      };
    })
    .sort((a, b) => Date.parse(b.lastOpenedAt) - Date.parse(a.lastOpenedAt));
}

function deviceLabel(userAgent: string | undefined): string {
  const ua = userAgent ?? "";
  const os = /Android/i.test(ua) ? "Android" : /iPad/i.test(ua) ? "iPad" : /iPhone/i.test(ua) ? "iPhone" : /Windows/i.test(ua) ? "Windows" : /Mac OS/i.test(ua) ? "Mac" : "기기";
  const app = /KAKAOTALK/i.test(ua)
    ? "카카오톡"
    : /Line\//i.test(ua)
      ? "LINE"
      : /Telegram/i.test(ua)
        ? "Telegram"
        : /SamsungBrowser/i.test(ua)
          ? "Samsung Internet"
          : /Edg\//i.test(ua)
            ? "Edge"
            : /CriOS|Chrome/i.test(ua)
              ? "Chrome"
              : /Safari/i.test(ua)
                ? "Safari"
                : "브라우저";
  return `${os} · ${app}`;
}

/**
 * 응답이 나간 뒤에도 끝까지 돌아야 하는 작업(예: 기기 최근 접속 시각 갱신)을 등록한다. 실패는 삼키고 응답을 기다리게 하지 않는다.
 * Cloudflare 워커에서는 executionCtx.waitUntil에 올려야 응답 뒤에 요청이 취소되지 않는다.
 * 로컬 Node·시험에서는 executionCtx가 없어 Hono가 getter에서 예외를 던지므로, 그때는 예전처럼 띄워만 둔다.
 */
function runInBackground(c: Context, work: Promise<unknown>): void {
  const settled = work.catch(() => {});
  try {
    c.executionCtx.waitUntil(settled);
  } catch {
    void settled;
  }
}

export function createAccountRoutes(deps: AccountsDeps) {
  const { repo, auth, audio } = deps;
  const now = deps.now ?? (() => new Date());
  const hash = makeHasher(deps.sessionSecret);
  const cache = createEventCache(repo);
  const learnerStore = async (learnerId: string) => {
    // 워커는 앱을 재사용한다. 기록은 요청마다 DB에서 다시 읽어, 다른 isolate가 넣은 진행이 옛 메모리에 가려지지 않게 한다.
    if (deps.reloadEventCache) cache.forget(learnerId);
    return cache.forLearner(learnerId);
  };
  const limitLogin = createSharedAttemptLimiter({ scope: "login", store: repo, hash });
  const limitInvite = createSharedAttemptLimiter({ scope: "invite", store: repo, hash, limit: 30 });
  const snapshotCache = deps.contentRepo ? (deps.snapshotCache ?? createSnapshotCache(deps.contentRepo)) : null;
  let refFallback: ContentSnapshot | null = null;
  // 게시본 음원 주소(PreviewAudio)는 만들 때 음원마다 HMAC을 계산해서(약 4,900번) 비싸다. 같은 게시본이면 다시 쓴다.
  // 열쇠는 snapshot 객체다. snapshotCache는 캐시가 살아 있는 동안 같은 객체를 주고, 새 판을 내보내거나(invalidate)
  // 60초가 지나 다시 읽으면 새 객체를 주므로, 그때는 새로 만든다. 같은 판이라도 새 객체면 다시 만드는 쪽이 안전하다.
  // sessionSecret과 audioStore는 앱을 만들 때 정해져 바뀌지 않으므로 열쇠에 넣지 않는다. 앱 하나 안에서만 이 캐시를 쓴다.
  // ref 문자열의 계산 방식은 createSnapshotAudio가 그대로 정한다(여러 isolate가 같은 ref를 같은 음원으로 읽어야 한다).
  const makeSnapshotAudio = deps.snapshotAudioFactory ?? createSnapshotAudio;
  const snapshotAudios = new WeakMap<ContentSnapshot, PreviewAudio>();
  const resolveContent = async (): Promise<{ snapshot: ContentSnapshot; audio: PreviewAudio }> => {
    if (snapshotCache) {
      const { snapshot, fromRelease } = await snapshotCache.get();
      if (fromRelease && deps.audioStore) {
        let snapshotAudio = snapshotAudios.get(snapshot);
        if (!snapshotAudio) {
          snapshotAudio = makeSnapshotAudio(snapshot, deps.sessionSecret, deps.audioStore);
          snapshotAudios.set(snapshot, snapshotAudio);
        }
        return { snapshot, audio: snapshotAudio };
      }
      return { snapshot, audio };
    }
    if (!refFallback) refFallback = snapshotFromReferenceJson();
    return { snapshot: refFallback, audio };
  };
  const app = new Hono();

  const cookieOptions = (maxAgeMs: number) => ({
    httpOnly: true,
    secure: deps.secureCookies,
    sameSite: "Lax" as const,
    path: "/",
    maxAge: Math.floor(maxAgeMs / 1000),
  });

  async function currentLearner(c: Context): Promise<{ learner: LearnerRow; sessionId: string } | null> {
    const token = getCookie(c, DEVICE_COOKIE);
    if (!token || !TOKEN.test(token)) return null;
    const session = await repo.deviceSession(hash("device", token));
    if (!session || !isLive(session, now())) return null;
    const learner = await repo.learner(session.ownerId);
    if (!learner || learner.status !== "active") {
      // 종료했거나 지운 학습자의 기기: 로그인 안 된 것과 같게 보고 쿠키도 지운다.
      deleteCookie(c, DEVICE_COOKIE, { path: "/", secure: deps.secureCookies });
      return null;
    }
    return { learner, sessionId: session.id };
  }

  async function currentTeacher(c: Context): Promise<string | null> {
    const token = getCookie(c, TEACHER_COOKIE);
    if (!token || !TOKEN.test(token)) return null;
    const session = await repo.teacherSession(hash("teacher", token));
    if (!session || !isLive(session, now())) return null;
    return (await repo.teacher(session.ownerId)) ? session.ownerId : null;
  }

  const requireLearner: MiddlewareHandler<LearnVars> = async (c, next) => {
    const found = await currentLearner(c);
    if (!found) return c.json({ error: "not_connected" }, 401);
    c.set("learner", found.learner);
    c.set("store", await learnerStore(found.learner.id));
    await next();
  };

  const requireTeacher: MiddlewareHandler<TeacherVars> = async (c, next) => {
    const teacherId = await currentTeacher(c);
    if (!teacherId) return c.json({ error: "teacher_login_required" }, 401);
    c.set("teacherId", teacherId);
    await next();
  };

  /** 이 교사에게 배정된 학습자만 찾는다. 종료한 학습자도 찾는다(기록 보기·다시 열기·삭제). */
  async function ownLearner(teacherId: string, id: string): Promise<LearnerRow | null> {
    const learner = await repo.learner(id);
    return learner && learner.teacherId === teacherId ? learner : null;
  }

  /** 소리 앱 초대 링크를 만든다. 같은 사람의 이전 초대와 연결된 기기는 모두 끊는다. 원문은 이 응답에서 한 번만 돌려준다. */
  async function issueInvitation(c: Context<TeacherVars>, learner: LearnerRow): Promise<InviteIssued> {
    const token = randomToken();
    await repo.createInvitation(learner.id, c.get("teacherId"), hash("invite", token));
    return { url: `${inviteOrigin(c)}/join#token=${token}` };
  }

  /** 이 사람의 해온 듣기 링크를 끊는다. 듣기 저장소가 없거나 열린 링크가 없으면 false */
  async function revokeListenOf(teacherId: string, learnerId: string): Promise<boolean> {
    const listen = deps.listenInvites;
    if (!listen || !deps.listenOrigin) return false;
    const row = await listen.forLearner(teacherId, learnerId);
    return row?.status === "active" ? listen.revoke(teacherId, row.id) : false;
  }

  const practiceVoicesView = (resolvedAudio: PreviewAudio): PracticeVoiceView[] =>
    PRACTICE_VOICES.map((row) => ({
      key: row.key,
      voice: row.voice,
      label: row.label,
      note: row.note,
      ready: PRACTICE_ITEMS.filter((item) => resolvedAudio.refFor(voicedAudioId(item.audioId, row.key))).length,
      total: PRACTICE_ITEMS.length,
      sampleRef: resolvedAudio.refFor(voicedAudioId(PRACTICE_ITEMS[0]?.audioId ?? "", row.key)),
    }));

  const meView = async (learner: LearnerRow): Promise<MeView> => {
    const { audio: resolvedAudio } = await resolveContent();
    return {
      learner: { id: learner.id, nickname: learner.nickname },
      settings: settingsOf(learner),
      practiceVoices: practiceVoicesView(resolvedAudio),
    };
  };

  // ── 첫 연결 ──────────────────────────────────────────────
  app.post("/invitations/inspect", async (c) => {
    if (!(await limitInvite(clientAddress(c)))) return c.json({ error: "too_many_attempts" }, 429);
    const body = await readJson(c);
    const token = body?.token;
    if (typeof token !== "string" || !TOKEN.test(token)) {
      return c.json<InviteInspectView>(closedInvite("invalid"));
    }
    const invitation = await repo.invitationByHash(hash("invite", token));
    const status = inviteStatus(invitation ?? undefined, now());
    if (status === "revoked" || status === "expired") return c.json<InviteInspectView>(closedInvite(status));
    const learner = invitation ? await repo.learner(invitation.learnerId) : null;
    if (!learner || learner.status !== "active") return c.json<InviteInspectView>(closedInvite("invalid"));
    const current = await currentLearner(c);
    return c.json<InviteInspectView>({
      status: "ok",
      nickname: learner.nickname,
      dictLanguages: [...learner.dictLanguages],
      connected: current?.learner.id === learner.id,
    });
  });

  app.post("/invitations/claim", async (c) => {
    if (!(await limitInvite(clientAddress(c)))) return c.json({ error: "too_many_attempts" }, 429);
    const body = await readJson(c);
    const token = body?.token;
    const claimKey = body?.claimKey;
    if (typeof token !== "string" || !TOKEN.test(token) || typeof claimKey !== "string" || !CLAIM_KEY.test(claimKey)) {
      return c.json({ error: "invalid_body" }, 400);
    }
    // 연결하기 전에 사전 언어부터 확인한다. 틀린 값으로 기기만 연결되지 않게.
    const dictLanguages = body?.dictLanguages === undefined ? null : parseDictLanguages(body.dictLanguages);
    if (body?.dictLanguages !== undefined && !dictLanguages) return c.json({ error: "invalid_dict_languages" }, 400);
    const inviteHash = hash("invite", token);
    const deviceToken = deviceTokenFor(deps.sessionSecret, inviteHash, claimKey);
    const result = await repo.claim({
      tokenHash: inviteHash,
      claimKeyHash: hash("claim", claimKey),
      sessionHash: hash("device", deviceToken),
      sessionExpiresAt: new Date(now().getTime() + DEVICE_TTL_MS).toISOString(),
      deviceLabel: deviceLabel(c.req.header("user-agent")),
    });
    if ((result.status !== "claimed" && result.status !== "replayed") || !result.learnerId) {
      return c.json({ error: "invite_unavailable", status: result.status }, 410);
    }
    let learner = await repo.learner(result.learnerId);
    if (!learner || learner.status !== "active") {
      // 종료와 거의 같은 때에 들어온 연결: 방금 만든 기기 세션도 끊는다.
      if (learner) await repo.revokeLearnerDevices(learner.id);
      return c.json({ error: "invite_unavailable", status: "invalid" }, 410);
    }
    if (dictLanguages) {
      learner = (await repo.updateLearner(learner.id, { dictLanguages })) ?? learner;
    }
    // 이 브라우저에 다른 학습자가 연결돼 있었다면 그 기기 세션은 끝낸다(한 브라우저에 한 학습자).
    const previous = getCookie(c, DEVICE_COOKIE);
    if (previous && TOKEN.test(previous) && previous !== deviceToken) {
      const old = await repo.deviceSession(hash("device", previous));
      if (old) await repo.revokeDeviceSession(old.id);
    }
    setCookie(c, DEVICE_COOKIE, deviceToken, cookieOptions(DEVICE_TTL_MS));
    return c.json(await meView(learner));
  });

  // ── 학습자 자신 ──────────────────────────────────────────
  app.get("/me", async (c) => {
    const found = await currentLearner(c);
    if (!found) return c.json({ error: "not_connected" }, 401);
    runInBackground(c, repo.touchDeviceSession(found.sessionId));
    return c.json(await meView(found.learner));
  });

  app.post("/me/settings", async (c) => {
    const found = await currentLearner(c);
    if (!found) return c.json({ error: "not_connected" }, 401);
    const body = await readJson(c);
    if (!body) return c.json({ error: "invalid_body" }, 400);
    const patch: Parameters<AccountsRepo["updateLearner"]>[1] = {};
    if (body.style === "proto" || body.style === "canvas") patch.uiStyle = body.style;
    if (body.dictLanguages !== undefined) {
      const dictLanguages = parseDictLanguages(body.dictLanguages);
      if (!dictLanguages) return c.json({ error: "invalid_dict_languages" }, 400);
      patch.dictLanguages = dictLanguages;
    }
    if (isPracticeVoiceKey(body.practiceVoice)) patch.practiceVoice = body.practiceVoice;
    if (body.exampleReading === "spoken" || body.exampleReading === "turns") patch.exampleReading = body.exampleReading;
    if (Object.keys(patch).length === 0) return c.json({ error: "nothing_to_change" }, 400);
    const learner = (await repo.updateLearner(found.learner.id, patch)) ?? found.learner;
    return c.json(await meView(learner));
  });

  app.post("/me/leave", async (c) => {
    const found = await currentLearner(c);
    if (found) await repo.revokeDeviceSession(found.sessionId);
    deleteCookie(c, DEVICE_COOKIE, { path: "/", secure: deps.secureCookies });
    return c.json({ ok: true });
  });

  // ── 연습 ────────────────────────────────────────────────
  const learn = new Hono<LearnVars>();
  learn.use("*", requireLearner);
  learn.route("/", createPracticeRoutes({ audio, resolveContent, now, dictReview: deps.dictReview === true }));
  app.route("/learn", learn);

  // 음원: 연결된 학습자나 로그인한 교사만.
  // 학습자는 게시본 음원에서만 받는다. 기본 음원 목록(R2 전체, 초안·거절 포함)으로 폴백하는 건 교사뿐이다
  // (교사 '만든 음원'·검수 화면이 쓴다). 학습자·교사 쿠키가 함께 있으면 교사로 본다.
  app.get("/sound/:ref", async (c) => {
    const learner = await currentLearner(c);
    const teacher = await currentTeacher(c);
    if (!learner && !teacher) return c.json({ error: "not_connected" }, 401);
    const ref = c.req.param("ref");
    const { audio: resolvedAudio } = await resolveContent();
    const body =
      (await serveAudio(resolvedAudio, ref)) ??
      (teacher && resolvedAudio !== audio ? await serveAudio(audio, ref) : null);
    if (!body) return c.json({ error: "audio_not_ready", display: "아직 준비 중" }, 404);
    return c.body(body.bytes.slice().buffer, 200, { "content-type": body.type, "cache-control": "private, max-age=3600" });
  });

  // 배포본 음원 주소(/api/audio/:id, server/app.ts)는 계정이 설정된 앱에서는 연결된 학습자나 로그인한 교사만 받는다.
  // 이 앞단을 통과하면 app.ts의 처리기가 이어서 응답한다(계정이 없는 로컬 미리보기에서는 이 앞단이 없다).
  app.use("/audio/:id", async (c, next) => {
    if (!(await currentLearner(c)) && !(await currentTeacher(c))) return c.json({ error: "not_connected" }, 401);
    await next();
  });

  // ── 교사 ────────────────────────────────────────────────
  app.post("/teacher/login", async (c) => {
    if (!(await limitLogin(clientAddress(c)))) return c.json({ error: "too_many_attempts" }, 429);
    const body = await readJson(c);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body?.password === "string" ? body.password : "";
    if (!email || email.length > 200 || !password || password.length > 200) return c.json({ error: "invalid_login" }, 400);
    const userId = await auth.signIn(email, password);
    if (!userId) return c.json({ error: "invalid_login" }, 401);
    const teacher = await repo.teacher(userId);
    if (!teacher) return c.json({ error: "not_a_teacher" }, 403);
    const token = randomToken();
    await repo.createTeacherSession(userId, hash("teacher", token), new Date(now().getTime() + TEACHER_TTL_MS).toISOString());
    setCookie(c, TEACHER_COOKIE, token, cookieOptions(TEACHER_TTL_MS));
    return c.json({ teacher: { displayName: teacher.displayName } });
  });

  app.post("/teacher/logout", async (c) => {
    const token = getCookie(c, TEACHER_COOKIE);
    if (token && TOKEN.test(token)) await repo.revokeTeacherSession(hash("teacher", token));
    deleteCookie(c, TEACHER_COOKIE, { path: "/", secure: deps.secureCookies });
    return c.json({ ok: true });
  });

  const teacher = new Hono<TeacherVars>();
  teacher.use("*", requireTeacher);

  const inviteOrigin = (c: Context) => deps.inviteOrigin ?? new URL(c.req.url).origin;

  teacher.get("/learners", async (c) => {
    const teacherId = c.get("teacherId");
    const [profile, learners] = await Promise.all([repo.teacher(teacherId), repo.learners(teacherId)]);
    const ids = learners.map((row) => row.id);
    const [invites, devices] = await Promise.all([repo.invitations(ids), repo.liveDevices(ids)]);
    const rows: TeacherLearnerRow[] = [];
    for (const learner of learners) {
      const latest = invites.filter((row) => row.learnerId === learner.id).at(-1);
      // 해온 듣기만 쓰는 사람은 소리 앱 기록이 없으므로 읽지 않는다.
      const events = learner.usesSori ? (await learnerStore(learner.id)).all() : [];
      rows.push({
        id: learner.id,
        nickname: learner.nickname,
        classLabel: learner.classLabel,
        homeLanguage: learner.homeLanguage,
        dictLanguages: [...learner.dictLanguages],
        isTest: learner.isTest,
        status: learner.status,
        usesSori: learner.usesSori,
        invite: {
          status: inviteStatus(latest, now()),
          expiresAt: latest?.expiresAt ?? null,
          createdAt: latest?.createdAt ?? null,
        },
        devices: devicesOf(learner.id, devices, now()),
        summary: summarize(summaryBase(learner), events),
      });
    }
    const view: TeacherView = {
      teacher: { displayName: profile?.displayName ?? "교사" },
      inviteOrigin: inviteOrigin(c),
      learners: rows,
    };
    return c.json(view);
  });

  teacher.post("/learners", async (c) => {
    const body = await readJson(c);
    const nickname = cleanText(body?.nickname, 40);
    if (!nickname) return c.json({ error: "nickname_required" }, 400);
    const classLabel = body?.classLabel === undefined || body.classLabel === "" ? null : cleanText(body.classLabel, 40);
    // 사전 언어를 보내지 않으면 러시아어 하나.
    const dictLanguages = body?.dictLanguages === undefined ? ["ru" as const] : parseDictLanguages(body.dictLanguages);
    if (!dictLanguages) return c.json({ error: "invalid_dict_languages" }, 400);
    const homeLanguage = body?.homeLanguage === undefined ? null : homeLanguageInput(body.homeLanguage);
    if (homeLanguage === undefined) return c.json({ error: "invalid_home_language" }, 400);
    // 쓸 앱: 보내지 않으면 소리 앱을 쓰는 사람(예전 화면과 같음). false면 해온 듣기만 쓰는 사람.
    if (body?.usesSori !== undefined && typeof body.usesSori !== "boolean") return c.json({ error: "invalid_uses_sori" }, 400);
    const usesSori = body?.usesSori !== false;
    const learner = await repo.createLearner({
      teacherId: c.get("teacherId"),
      nickname,
      classLabel,
      homeLanguage,
      dictLanguages,
      isTest: body?.isTest === true,
      usesSori,
    });
    return c.json({ id: learner.id }, 201);
  });

  teacher.get("/learners/:id", async (c) => {
    const id = c.req.param("id");
    if (id === EXAMPLE_LEARNER.id) return c.json({ detail: exampleDetail() });
    const learner = await ownLearner(c.get("teacherId"), id);
    if (!learner) return c.json({ error: "not_found" }, 404);
    const events = (await learnerStore(learner.id)).all();
    const { snapshot } = await resolveContent();
    const words = wordActivity(snapshot, events, firstAnswers(events), now());
    return c.json({ detail: detail(summarize(summaryBase(learner), events), events, words) });
  });

  teacher.post("/learners/:id/settings", async (c) => {
    const learner = await ownLearner(c.get("teacherId"), c.req.param("id"));
    if (!learner) return c.json({ error: "not_found" }, 404);
    const body = await readJson(c);
    if (!body) return c.json({ error: "invalid_body" }, 400);
    const patch: Parameters<AccountsRepo["updateLearner"]>[1] = {};
    if ("nickname" in body) {
      const nickname = cleanText(body.nickname, 40);
      if (!nickname) return c.json({ error: "nickname_required" }, 400);
      patch.nickname = nickname;
    }
    if ("classLabel" in body) patch.classLabel = body.classLabel === "" || body.classLabel === null ? null : cleanText(body.classLabel, 40);
    if ("homeLanguage" in body) {
      const homeLanguage = homeLanguageInput(body.homeLanguage);
      if (homeLanguage === undefined) return c.json({ error: "invalid_home_language" }, 400);
      patch.homeLanguage = homeLanguage;
    }
    if (body.dictLanguages !== undefined) {
      const dictLanguages = parseDictLanguages(body.dictLanguages);
      if (!dictLanguages) return c.json({ error: "invalid_dict_languages" }, 400);
      patch.dictLanguages = dictLanguages;
    }
    if (body.itemKind === "word" || body.itemKind === "pseudo") patch.itemKind = body.itemKind;
    await repo.updateLearner(learner.id, patch);
    return c.json({ ok: true });
  });

  // 선생님 메모. 담당 학습자 것만 읽고 쓴다. 학습자 API로는 보내지 않는다.
  const noteView = (row: LearnerNoteRow): TeacherNoteView => ({ id: row.id, body: row.body, createdAt: row.createdAt, updatedAt: row.updatedAt });

  teacher.get("/learners/:id/notes", async (c) => {
    const id = c.req.param("id");
    if (id === EXAMPLE_LEARNER.id) return c.json({ notes: [] });
    const learner = await ownLearner(c.get("teacherId"), id);
    if (!learner) return c.json({ error: "not_found" }, 404);
    return c.json({ notes: (await repo.notes(learner.id)).map(noteView) });
  });

  teacher.post("/learners/:id/notes", async (c) => {
    const learner = await ownLearner(c.get("teacherId"), c.req.param("id"));
    if (!learner) return c.json({ error: "not_found" }, 404);
    const body = noteText((await readJson(c))?.body);
    if (!body) return c.json({ error: "note_required" }, 400);
    const note = await repo.addNote(learner.id, c.get("teacherId"), body);
    return c.json({ note: noteView(note) }, 201);
  });

  teacher.post("/learners/:id/notes/:noteId", async (c) => {
    const learner = await ownLearner(c.get("teacherId"), c.req.param("id"));
    if (!learner) return c.json({ error: "not_found" }, 404);
    const body = noteText((await readJson(c))?.body);
    if (!body) return c.json({ error: "note_required" }, 400);
    const note = await repo.updateNote(learner.id, c.req.param("noteId"), body);
    if (!note) return c.json({ error: "not_found" }, 404);
    return c.json({ note: noteView(note) });
  });

  teacher.post("/learners/:id/invitations", async (c) => {
    const learner = await ownLearner(c.get("teacherId"), c.req.param("id"));
    if (!learner) return c.json({ error: "not_found" }, 404);
    if (learner.status !== "active") return c.json({ error: "learner_archived" }, 409);
    if (!learner.usesSori) return c.json({ error: "sori_not_used" }, 409);
    return c.json(await issueInvitation(c, learner), 201);
  });

  // 해온 듣기만 쓰던 사람에게 소리 앱을 연다: 사전 언어·모어를 함께 받아 저장하고 첫 초대 링크를 만든다.
  teacher.post("/learners/:id/sori", async (c) => {
    const learner = await ownLearner(c.get("teacherId"), c.req.param("id"));
    if (!learner) return c.json({ error: "not_found" }, 404);
    if (learner.status !== "active") return c.json({ error: "learner_archived" }, 409);
    if (learner.usesSori) return c.json({ error: "already_open" }, 409);
    const body = await readJson(c);
    const patch: Parameters<AccountsRepo["updateLearner"]>[1] = { usesSori: true };
    if (body?.dictLanguages !== undefined) {
      const dictLanguages = parseDictLanguages(body.dictLanguages);
      if (!dictLanguages) return c.json({ error: "invalid_dict_languages" }, 400);
      patch.dictLanguages = dictLanguages;
    }
    if (body && "homeLanguage" in body) {
      const homeLanguage = homeLanguageInput(body.homeLanguage);
      if (homeLanguage === undefined) return c.json({ error: "invalid_home_language" }, 400);
      patch.homeLanguage = homeLanguage;
    }
    await repo.updateLearner(learner.id, patch);
    return c.json(await issueInvitation(c, learner), 201);
  });

  // 소리 앱 끊기: 링크와 기기를 함께 끊는다. 기기만 끊으면 살아 있는 링크로 바로 다시 들어올 수 있다. 듣기 링크는 그대로 둔다.
  teacher.post("/learners/:id/sori/revoke", async (c) => {
    const learner = await ownLearner(c.get("teacherId"), c.req.param("id"));
    if (!learner) return c.json({ error: "not_found" }, 404);
    return c.json(await repo.cutSori(learner.id));
  });

  // 종료: 상태를 바꾸고, 소리 앱 링크와 기기 연결을 모두 끊는다. 학습 기록은 남긴다.
  // { listen: true }면 해온 듣기 링크도 끊는다(쓴 양·저장한 목소리는 남는다). 보내지 않으면 듣기 링크는 그대로 둔다.
  teacher.post("/learners/:id/archive", async (c) => {
    const teacherId = c.get("teacherId");
    const learner = await ownLearner(teacherId, c.req.param("id"));
    if (!learner) return c.json({ error: "not_found" }, 404);
    const cutListen = (await readJson(c))?.listen === true;
    await repo.setLearnerStatus(learner.id, "archived");
    const [cut, revokedListen] = await Promise.all([
      repo.cutSori(learner.id),
      cutListen ? revokeListenOf(teacherId, learner.id) : Promise.resolve(false),
    ]);
    return c.json({ status: "archived", ...cut, revokedListen });
  });

  // 다시 열기: 상태만 되돌린다. 링크는 교사가 '링크 새로 만들기'로 따로 만든다.
  teacher.post("/learners/:id/reopen", async (c) => {
    const learner = await ownLearner(c.get("teacherId"), c.req.param("id"));
    if (!learner) return c.json({ error: "not_found" }, 404);
    await repo.setLearnerStatus(learner.id, "active");
    return c.json({ status: "active" });
  });

  // 삭제: 종료한 학습자나 시험 학습자만. 초대·기기·학습 기록도 함께 지워진다.
  teacher.delete("/learners/:id", async (c) => {
    const learner = await ownLearner(c.get("teacherId"), c.req.param("id"));
    if (!learner) return c.json({ error: "not_found" }, 404);
    if (learner.status !== "archived" && !learner.isTest) return c.json({ error: "archive_first" }, 409);
    await repo.deleteLearner(learner.id);
    cache.forget(learner.id);
    // 해온 듣기 링크·쓴 양·저장한 목소리는 DB 외래 키(on delete cascade)로 함께 지워진다. 메모리 저장소만 따로 지운다.
    await deps.listenInvites?.forgetLearner?.(learner.id);
    return c.json({ deleted: true });
  });

  const voicesView = async (): Promise<VoicesView> => {
    const { audio: resolvedAudio } = await resolveContent();
    const picker = audioPicker(resolvedAudio, DEFAULT_PRACTICE_VOICE);
    const chosen = await repo.appSetting("voiceChoice");
    return {
      sampleText: AUDITION_TEXT,
      flatStyle: FLAT_READING_STYLE,
      model: FLASH_TTS_MODEL,
      practiceVoice: picker.voice(),
      practiceVoiceKey: DEFAULT_PRACTICE_VOICE,
      practiceVoices: practiceVoicesView(resolvedAudio),
      chosen: typeof chosen === "string" ? chosen : null,
      voices: AUDITION_VOICES.map((voice) => ({
        ...voice,
        audioRef: resolvedAudio.refFor(auditionAudioId(voice.voice)) ?? audio.refFor(auditionAudioId(voice.voice)),
        flatAudioRef: resolvedAudio.refFor(flatAuditionAudioId(voice.voice)) ?? audio.refFor(flatAuditionAudioId(voice.voice)),
      })),
    };
  };

  teacher.get("/voices", async (c) => c.json(await voicesView()));

  // 만든 음원 목록(목소리 화면의 대시보드). 생성은 부르지 않는다.
  teacher.get("/audio-inventory", async (c) => {
    if (deps.contentRepo) {
      try {
        const dbAssets = await deps.contentRepo.listAudioAssets();
        if (dbAssets.length > 0) {
          const [dbItems, dbStage0] = await Promise.all([
            deps.contentRepo.listItems({ includeHidden: false }),
            deps.contentRepo.listStageZero(),
          ]);
          const workingSnap: ContentSnapshot =
            dbItems.length > 0
              ? { seq: 0, releasedAt: "", items: dbItems, stage0: dbStage0, audio: {} }
              : snapshotFromReferenceJson();
          return c.json(buildInventory(createAssetsInventoryAudio(dbAssets), "DB · phoneme_audio_assets", workingSnap));
        }
      } catch (error) {
        if (!isMissingContentTableError(error)) throw error;
      }
    }
    return c.json(buildInventory(audio));
  });

  teacher.route(
    "/content",
    createContentRoutes({
      contentRepo: deps.contentRepo,
      fallbackAudio: audio,
      audioStore: deps.audioStore,
      snapshotCache: snapshotCache ?? undefined,
      ttsApiKey: deps.ttsApiKey ?? null,
      ttsFetcher: deps.ttsFetcher,
      now,
    }),
  );

  teacher.route("/tests", createListeningTestRoutes({ store: deps.audioStore ?? null }));
  teacher.route("/exam-activity", createExamActivityRoutes({ db: deps.examDb ?? null, now }));

  teacher.post("/voice-choice", async (c) => {
    const body = await readJson(c);
    const voice = body?.voice;
    if (typeof voice !== "string" || !AUDITION_VOICES.some((row) => row.voice === voice)) {
      return c.json({ error: "unknown_voice" }, 400);
    }
    await repo.setAppSetting("voiceChoice", voice);
    return c.json(await voicesView());
  });

  teacher.route(
    "/listen-invites",
    createListenInviteRoutes({
      repo: deps.listenInvites ?? null,
      listenOrigin: deps.listenOrigin ?? null,
      now,
      learnerOf: async (teacherId, learnerId) => {
        const learner = await ownLearner(teacherId, learnerId);
        return learner ? { nickname: learner.nickname, status: learner.status } : null;
      },
    }),
  );

  app.route("/teacher", teacher);
  return app;
}

function summaryBase(learner: LearnerRow) {
  const home = learner.homeLanguage ?? "모어 미기록";
  return {
    id: learner.id,
    name: learner.isTest ? `${learner.nickname} (시험)` : learner.nickname,
    languages: `${home} · 사전 ${learner.dictLanguages.map((key) => DICT_LABEL[key]).join(" · ")}`,
    kind: "learner" as const,
  };
}
