// 계정 저장소 계약. 운영은 Supabase(phoneme_* 표), 시험은 메모리 구현을 쓴다.
// 화면에서 오는 learner/teacher id를 믿지 않는다. 라우트가 쿠키 세션으로 찾은 id만 넘긴다.
import type { StoredEvent } from "../preview/store.ts";

export type DictLanguage = "ru" | "en" | "es" | "fr";
/** 사전 언어로 고를 수 있는 값. 학습자마다 1~2개, 차례가 있다. */
export const DICT_LANGUAGES: readonly DictLanguage[] = ["ru", "en", "es", "fr"];
export type UiStyle = "proto" | "canvas";
export type ItemKindSetting = "word" | "pseudo";
/** 예문 읽기: spoken = 말하듯이(기본), turns = 또박또박 */
export type ExampleReading = "spoken" | "turns";

export type LearnerRow = {
  id: string;
  teacherId: string;
  nickname: string;
  classLabel: string | null;
  /** 선생님이 적은 모어(1~40자). 비어 있으면 null. */
  homeLanguage: string | null;
  dictLanguages: DictLanguage[];
  uiStyle: UiStyle;
  practiceVoice: string;
  itemKind: ItemKindSetting;
  exampleReading: ExampleReading;
  status: "active" | "archived";
  isTest: boolean;
  /** 소리 앱을 쓰는 사람인지. false면 해온 듣기만 쓰는 사람(소리 앱 초대·학습 관찰에서 뺀다). */
  usesSori: boolean;
  createdAt: string;
};

export type LearnerPatch = Partial<
  Pick<
    LearnerRow,
    "nickname" | "classLabel" | "homeLanguage" | "dictLanguages" | "uiStyle" | "practiceVoice" | "itemKind" | "exampleReading" | "usesSori"
  >
>;

export type NewLearner = {
  teacherId: string;
  nickname: string;
  classLabel: string | null;
  homeLanguage: string | null;
  dictLanguages: DictLanguage[];
  isTest: boolean;
  usesSori: boolean;
};

/** 선생님 메모. 학습자에게는 보내지 않는다. */
export type LearnerNoteRow = {
  id: string;
  learnerId: string;
  teacherId: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
};

export type InvitationRow = {
  id: string;
  learnerId: string;
  createdAt: string;
  /** 비어 있으면 끊을 때까지 쓰는 초대. 2026-12-23 전에 만든 초대에만 72시간 만료가 있고, 그런 초대는 한 번만 쓴다. */
  expiresAt: string | null;
  /** 처음 연 때. 그 뒤에도 다른 기기에서 계속 열 수 있다. */
  consumedAt: string | null;
  revokedAt: string | null;
};

export type SessionRow = {
  id: string;
  ownerId: string;
  expiresAt: string;
  revokedAt: string | null;
};

/** 연결이 살아 있는 기기 하나(교사 카드에 보여 준다) */
export type DeviceRow = { learnerId: string; label: string; createdAt: string; lastSeenAt: string | null };

export type ClaimStatus = "claimed" | "replayed" | "invalid" | "revoked" | "expired";

export type ClaimInput = {
  tokenHash: string;
  claimKeyHash: string;
  sessionHash: string;
  sessionExpiresAt: string;
  deviceLabel: string;
};

export type AccountsRepo = {
  kind: "memory" | "supabase";
  teacher(userId: string): Promise<{ userId: string; displayName: string } | null>;

  /** 진행 중·종료한 학습자를 모두 돌려준다. 나누는 것은 화면이 한다. */
  learners(teacherId: string): Promise<LearnerRow[]>;
  learner(id: string): Promise<LearnerRow | null>;
  createLearner(input: NewLearner): Promise<LearnerRow>;
  updateLearner(id: string, patch: LearnerPatch): Promise<LearnerRow | null>;
  /** 종료(archived)·다시 열기(active). 초대·기기 정리는 라우트가 따로 부른다. */
  setLearnerStatus(id: string, status: LearnerRow["status"]): Promise<LearnerRow | null>;
  /** 학습자 한 줄을 지운다. 초대·기기 세션·학습 기록도 함께 사라진다(DB는 on delete cascade). */
  deleteLearner(id: string): Promise<boolean>;

  /** 선생님 메모. 새것이 앞에 온다. */
  notes(learnerId: string): Promise<LearnerNoteRow[]>;
  addNote(learnerId: string, teacherId: string, body: string): Promise<LearnerNoteRow>;
  /** 같은 학습자의 메모만 고친다. 없으면 null. */
  updateNote(learnerId: string, noteId: string, body: string): Promise<LearnerNoteRow | null>;

  /** 끊을 때까지 여러 기기에서 여는 초대를 만들고, 같은 학습자의 이전 초대(이미 연 것도)와 기기를 모두 끊는다. 실패하면 아무것도 바뀌지 않는다. */
  createInvitation(learnerId: string, teacherId: string, tokenHash: string): Promise<void>;
  invitations(learnerIds: string[]): Promise<InvitationRow[]>;
  /** 초대(이미 연 것도)와 기기를 한 번에 끊는다. 기기만 끊으면 살아 있는 링크로 다시 들어올 수 있다. */
  cutSori(learnerId: string): Promise<{ revokedInvitations: number; revokedDevices: number }>;
  invitationByHash(tokenHash: string): Promise<InvitationRow | null>;
  claim(input: ClaimInput): Promise<{ status: ClaimStatus; learnerId: string | null }>;

  deviceSession(tokenHash: string): Promise<SessionRow | null>;
  touchDeviceSession(id: string): Promise<void>;
  revokeDeviceSession(id: string): Promise<void>;
  revokeLearnerDevices(learnerId: string): Promise<number>;
  /** 끊기지 않았고 기간이 남은 기기를 모두 돌려준다. */
  liveDevices(learnerIds: string[]): Promise<DeviceRow[]>;

  createTeacherSession(teacherId: string, tokenHash: string, expiresAt: string): Promise<void>;
  teacherSession(tokenHash: string): Promise<SessionRow | null>;
  revokeTeacherSession(tokenHash: string): Promise<void>;

  events(learnerId: string): Promise<StoredEvent[]>;
  /** 같은 (학습자, 이벤트 id)는 한 번만 저장한다. 실제로 저장된 id를 돌려준다. */
  appendEvents(learnerId: string, events: StoredEvent[]): Promise<string[]>;

  appSetting(key: string): Promise<unknown>;
  setAppSetting(key: string, value: unknown): Promise<void>;

  /** 서버 전체 시도 제한(마이그레이션 phoneme_rate_limits). 없는 저장소는 메모리 제한만 쓴다. */
  hitRateLimit?(key: string, windowStart: string): Promise<number>;
  purgeRateLimits?(before: string): Promise<void>;
};

/** 받은 사전 언어 목록 검사: 배열, 1~2개, 허용 언어, 중복 없음. 틀리면 null. */
export function parseDictLanguages(value: unknown): DictLanguage[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 2) return null;
  const out: DictLanguage[] = [];
  for (const item of value) {
    const found = DICT_LANGUAGES.find((key) => key === item);
    if (!found || out.includes(found)) return null;
    out.push(found);
  }
  return out;
}

export function isLive(row: { expiresAt: string; revokedAt: string | null }, now: Date): boolean {
  return row.revokedAt === null && Date.parse(row.expiresAt) > now.getTime();
}
