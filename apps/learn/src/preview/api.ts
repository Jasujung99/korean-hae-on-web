// 학습 API 호출. 같은 origin의 /api/* 만 부른다. 키나 외부 주소를 쓰지 않는다.
// 학습자·교사 구분은 서버가 HttpOnly 쿠키로 한다. 화면은 쿠키를 읽거나 저장하지 않는다.
import type { ExamActivityView, ExamSpan } from "../../server/exam-activity.ts";
import type { ListenInviteIssued, ListenInvitesView } from "../../server/listen-invites.ts";
import type { ListeningTestView, TestSummary } from "../../server/content/listening-tests.ts";
import type { ListenQuota } from "../../server/listen-quota.ts";
import type {
  AudioInventoryView,
  AbxAnswerRequest,
  AbxAnswerResult,
  AbxTrialView,
  AnswerRequest,
  AnswerResult,
  ClientEvent,
  ContentItemView,
  ContentProposalView,
  ContentReleaseStatusView,
  ContentVersionRow,
  CourseView,
  DictApproveInput,
  DictLanguage,
  DictReviewView,
  InviteInspectView,
  InviteIssued,
  ItemKind,
  LearnerDetail,
  LearnerSettings,
  ListenView,
  MeView,
  SessionView,
  TeacherContentView,
  TeacherNoteView,
  TeacherView,
  ReplaceMarkView,
  TtsUsageView,
  VoicesView,
  WordView,
} from "../../server/preview/contract.ts";

export class PreviewApiError extends Error {
  constructor(
    public status: number,
    public code: string | null = null,
    public serverMessage: string | null = null,
  ) {
    super(`learn api ${status}`);
  }
}

const lostListeners = new Set<() => void>();

/** 서버가 이 기기의 연결이 끊겼다고 답하면(401 not_connected) 알려 준다. 교사 로그인이 끝난 것과는 다르다. */
export function onConnectionLost(listener: () => void): () => void {
  lostListeners.add(listener);
  return () => void lostListeners.delete(listener);
}

async function fail(response: Response): Promise<never> {
  let code: string | null = null;
  let serverMessage: string | null = null;
  try {
    const body = (await response.json()) as { error?: unknown; status?: unknown; message?: unknown };
    code = typeof body.status === "string" ? body.status : typeof body.error === "string" ? body.error : null;
    serverMessage = typeof body.message === "string" ? body.message : null;
  } catch {
    // 본문이 없으면 상태 코드만 쓴다.
  }
  if (response.status === 401 && code === "not_connected") for (const listener of [...lostListeners]) listener();
  throw new PreviewApiError(response.status, code, serverMessage);
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { headers: { accept: "application/json" }, credentials: "same-origin" });
  if (!response.ok) return fail(response);
  return (await response.json()) as T;
}

async function sendJson<T>(method: "POST" | "PATCH" | "DELETE", path: string, body: unknown, keepalive = false): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
    credentials: "same-origin",
    keepalive,
  });
  if (!response.ok) return fail(response);
  return (await response.json()) as T;
}

async function postJson<T>(path: string, body: unknown, keepalive = false): Promise<T> {
  return sendJson<T>("POST", path, body, keepalive);
}

async function patchJson<T>(path: string, body: unknown): Promise<T> {
  return sendJson<T>("PATCH", path, body);
}

export const previewApi = {
  course: () => getJson<CourseView>("/api/learn/course"),
  currentSession: () => getJson<{ session: SessionView | null }>("/api/learn/sessions/current"),
  newSession: (itemKind?: ItemKind) =>
    postJson<{ session: SessionView }>("/api/learn/sessions", itemKind ? { itemKind } : {}),
  answer: (request: AnswerRequest) => postJson<{ result: AnswerResult; duplicate: boolean }>("/api/learn/answers", request),
  abxTrial: (sessionId: string, itemId: string, partner: string | null) =>
    postJson<{ trial: AbxTrialView }>("/api/learn/abx/trials", { sessionId, itemId, partner }),
  abxAnswer: (request: AbxAnswerRequest) =>
    postJson<{ result: AbxAnswerResult; duplicate: boolean }>("/api/learn/abx/answers", request),
  events: (events: ClientEvent[], keepalive = false) =>
    postJson<{ accepted: number; duplicates: number }>("/api/learn/events", { events }, keepalive),
  words: (stage = 1) => getJson<{ words: WordView[] }>(stage > 1 ? `/api/learn/words?stage=${stage}` : "/api/learn/words"),
  listen: () => getJson<ListenView>("/api/learn/listen"),
};

export const accountApi = {
  me: () => getJson<MeView>("/api/me"),
  saveSettings: (next: Partial<Pick<LearnerSettings, "style" | "dictLanguages" | "practiceVoice" | "exampleReading">>) =>
    postJson<MeView>("/api/me/settings", next),
  leave: () => postJson<{ ok: boolean }>("/api/me/leave", {}),
  inspect: (token: string) => postJson<InviteInspectView>("/api/invitations/inspect", { token }),
  /** 사전 언어는 보내지 않는다. 다른 기기에서 바꾼 설정을, 오래 열어 둔 초대 화면의 옛값으로 덮지 않게. */
  claim: (token: string, claimKey: string) => postJson<MeView>("/api/invitations/claim", { token, claimKey }),
};

export type NewLearnerInput = {
  nickname: string;
  classLabel: string;
  /** 소리 앱을 쓰는 사람인지. false면 해온 듣기만 쓰는 사람 */
  usesSori: boolean;
  homeLanguage: string | null;
  dictLanguages: DictLanguage[];
  isTest: boolean;
};

export const teacherApi = {
  login: (email: string, password: string) =>
    postJson<{ teacher: { displayName: string } }>("/api/teacher/login", { email, password }),
  logout: () => postJson<{ ok: boolean }>("/api/teacher/logout", {}),
  learners: () => getJson<TeacherView>("/api/teacher/learners"),
  addLearner: (input: NewLearnerInput) => postJson<{ id: string }>("/api/teacher/learners", input),
  learner: (id: string) => getJson<{ detail: LearnerDetail }>(`/api/teacher/learners/${encodeURIComponent(id)}`),
  notes: (id: string) => getJson<{ notes: TeacherNoteView[] }>(`/api/teacher/learners/${encodeURIComponent(id)}/notes`),
  addNote: (id: string, body: string) =>
    postJson<{ note: TeacherNoteView }>(`/api/teacher/learners/${encodeURIComponent(id)}/notes`, { body }),
  updateNote: (id: string, noteId: string, body: string) =>
    postJson<{ note: TeacherNoteView }>(
      `/api/teacher/learners/${encodeURIComponent(id)}/notes/${encodeURIComponent(noteId)}`,
      { body },
    ),
  updateLearner: (
    id: string,
    patch: Partial<{ nickname: string; classLabel: string; homeLanguage: string | null; dictLanguages: DictLanguage[]; itemKind: ItemKind }>,
  ) => postJson<{ ok: boolean }>(`/api/teacher/learners/${encodeURIComponent(id)}/settings`, patch),
  invite: (id: string) => postJson<InviteIssued>(`/api/teacher/learners/${encodeURIComponent(id)}/invitations`, {}),
  /** 해온 듣기만 쓰던 사람에게 소리 앱을 열고 첫 초대 링크를 받는다. */
  openSori: (id: string, input: { dictLanguages: DictLanguage[]; homeLanguage: string | null }) =>
    postJson<InviteIssued>(`/api/teacher/learners/${encodeURIComponent(id)}/sori`, input),
  /** 소리 앱 링크와 연결된 기기를 모두 끊는다. */
  cutSori: (id: string) =>
    postJson<{ revokedInvitations: number; revokedDevices: number }>(`/api/teacher/learners/${encodeURIComponent(id)}/sori/revoke`, {}),
  /** 종료. listen이 true면 해온 듣기 링크도 끊는다. */
  archiveLearner: (id: string, options: { listen: boolean } = { listen: false }) =>
    postJson<{ status: "archived"; revokedInvitations: number; revokedDevices: number; revokedListen: boolean }>(
      `/api/teacher/learners/${encodeURIComponent(id)}/archive`,
      { listen: options.listen },
    ),
  reopenLearner: (id: string) => postJson<{ status: "active" }>(`/api/teacher/learners/${encodeURIComponent(id)}/reopen`, {}),
  deleteLearner: (id: string) => sendJson<{ deleted: boolean }>("DELETE", `/api/teacher/learners/${encodeURIComponent(id)}`, {}),
  listeningTests: () => getJson<{ tests: TestSummary[] }>("/api/teacher/tests"),
  listeningTest: (id: string) => getJson<ListeningTestView>(`/api/teacher/tests/${encodeURIComponent(id)}`),
  examActivity: (id: string, span: ExamSpan) =>
    getJson<ExamActivityView>(`/api/teacher/exam-activity/${encodeURIComponent(id)}?span=${span}`),
  voices: () => getJson<VoicesView>("/api/teacher/voices"),
  chooseVoice: (voice: string) => postJson<VoicesView>("/api/teacher/voice-choice", { voice }),
  audioInventory: () => getJson<AudioInventoryView>("/api/teacher/audio-inventory"),
  content: (group: string) => getJson<TeacherContentView>(`/api/teacher/content?group=${encodeURIComponent(group)}`),
  ttsUsage: () => getJson<TtsUsageView>("/api/teacher/content/usage"),
  listenInvites: () => getJson<ListenInvitesView>("/api/teacher/listen-invites"),
  /** 사람의 해온 듣기를 연다(처음이면 새 링크, 끊은 링크가 있으면 새 토큰으로 다시 연다). */
  addListenInvite: (learnerId: string, quota: ListenQuota) =>
    postJson<ListenInviteIssued>("/api/teacher/listen-invites", { learnerId, ...quota }),
  /** 하루 횟수·한 달 글자 몫을 바꾼다. */
  setListenQuota: (id: string, quota: ListenQuota) =>
    postJson<{ ok: true }>(`/api/teacher/listen-invites/${encodeURIComponent(id)}/quota`, quota),
  rotateListenInvite: (id: string) => postJson<ListenInviteIssued>(`/api/teacher/listen-invites/${encodeURIComponent(id)}/rotate`, {}),
  revokeListenInvite: (id: string) => postJson<{ ok: true }>(`/api/teacher/listen-invites/${encodeURIComponent(id)}/revoke`, {}),
  replaceMarks: () => getJson<{ marks: ReplaceMarkView[] }>("/api/teacher/content/replace-marks"),
  addReplaceMark: (body: { itemId: string | null; partnerWord?: string; kind: ReplaceMarkView["kind"]; exampleIndex: number; voiceKey: string }) =>
    postJson<{ ok: true }>("/api/teacher/content/replace-marks", body),
  removeReplaceMark: (body: { itemId: string | null; partnerWord?: string; kind: ReplaceMarkView["kind"]; exampleIndex: number; voiceKey: string }) =>
    postJson<{ removed: number }>("/api/teacher/content/replace-marks/remove", body),
  clearReplaceMarks: () => postJson<{ removed: number }>("/api/teacher/content/replace-marks/clear", {}),
  createContentItem: (input: {
    groupId: string;
    stage: string;
    substage?: string | null;
    consonant: string;
    word: string;
    gloss?: string;
    example?: string;
  }) => postJson<{ item: ContentItemView }>("/api/teacher/content/items", input),
  updateContentItem: (
    id: string,
    patch: Partial<{
      word: string;
      /** 실제 발음. 비우거나 단어와 같으면 단어 그대로 읽는다 */
      reading: string;
      consonant: string;
      pos: string;
      gloss: string;
      scene: string;
      example: string;
      extraExamples: string[];
      /** 예문마다 하나씩(1번, 2~5번 순서). 비우거나 예문과 같으면 예문 그대로 읽는다 */
      exampleReadings: string[];
      related: string;
      note: string;
      reason: string;
    }>,
  ) =>
    patchJson<{ item: ContentItemView; version: ContentVersionRow | null; changedFields: string[]; staleMarked: number }>(
      `/api/teacher/content/items/${encodeURIComponent(id)}`,
      patch,
    ),
  /** 단어표에 없는 소리(비교 낱말·Stage 0)의 실제 발음을 저장한다. 비우거나 글자와 같으면 글자 그대로 읽는다. */
  saveSoundReading: (audioBase: string, reading: string) =>
    postJson<{ audioBase: string; reading: string | null }>("/api/teacher/content/readings", { audioBase, reading }),
  itemVersions: (id: string) =>
    getJson<{ versions: ContentVersionRow[] }>(`/api/teacher/content/items/${encodeURIComponent(id)}/versions`),
  approveContentItem: (id: string) =>
    postJson<{ item: ContentItemView }>(`/api/teacher/content/items/${encodeURIComponent(id)}/approve`, {}),
  hideContentItem: (id: string, reason?: string) =>
    postJson<{ item: ContentItemView }>(`/api/teacher/content/items/${encodeURIComponent(id)}/hide`, { reason }),
  applyContentProposal: (
    id: string,
    patch?: Partial<{
      word: string;
      consonant: string;
      pos: string;
      gloss: string;
      scene: string;
      example: string;
      related: string;
      note: string;
      reason: string;
    }>,
  ) =>
    postJson<{
      item: ContentItemView;
      version: ContentVersionRow | null;
      changedFields: string[];
      staleMarked: number;
      proposal: ContentProposalView | null;
    }>(`/api/teacher/content/proposals/${encodeURIComponent(id)}/apply`, patch ?? {}),
  dismissContentProposal: (id: string) =>
    postJson<{ proposal: ContentProposalView | null }>(
      `/api/teacher/content/proposals/${encodeURIComponent(id)}/dismiss`,
      {},
    ),
  generatePartnerAudio: (word: string, voice: string) =>
    postJson<{
      asset: { id: string; audioId: string; status: string; durationMs: number | null; playUrl: string };
      usage: TtsUsageView;
    }>("/api/teacher/content/partners/audio", { word, voice }),
  generateStageZeroAudio: (audioBase: string, voice: string) =>
    postJson<{
      asset: { id: string; audioId: string; status: string; durationMs: number | null; playUrl: string };
      usage: TtsUsageView;
    }>("/api/teacher/content/stage0/audio", { audioBase, voice }),
  generateContentAudio: (
    itemId: string,
    body: { kind: "word" | "sentence" | "sentence_turns"; voice: string; exampleIndex?: number },
  ) =>
    postJson<{
      asset: { id: string; audioId: string; status: string; durationMs: number | null; playUrl: string };
      usage: TtsUsageView;
    }>(`/api/teacher/content/items/${encodeURIComponent(itemId)}/audio`, body),
  // 누르면 화면에서 바로 사라지므로, 곧장 페이지를 떠나도 저장되게 keepalive로 보낸다.
  approveContentAudio: (assetId: string) =>
    postJson<{ asset: { id: string; status: string } }>(`/api/teacher/content/audio/${encodeURIComponent(assetId)}/approve`, {}, true),
  rejectContentAudio: (assetId: string) =>
    postJson<{ asset: { id: string; status: string } }>(`/api/teacher/content/audio/${encodeURIComponent(assetId)}/reject`, {}, true),
  dictReview: () => getJson<DictReviewView>("/api/teacher/content/dict"),
  approveDict: (itemId: string, input: DictApproveInput) =>
    postJson<{ review: { itemId: string; word: string; decidedAt: string } }>(
      `/api/teacher/content/dict/${encodeURIComponent(itemId)}/approve`,
      input,
    ),
  reopenDict: (itemId: string) =>
    postJson<{ removed: number }>(`/api/teacher/content/dict/${encodeURIComponent(itemId)}/reopen`, {}),
  releaseStatus: () => getJson<ContentReleaseStatusView>("/api/teacher/content/release-status"),
  publishRelease: (note?: string) =>
    postJson<{
      release: { seq: number; releasedAt: string; note: string | null; itemCount: number; audioCount: number };
      status: ContentReleaseStatusView;
    }>("/api/teacher/content/releases", { note }),
};

export function audioUrl(ref: string): string {
  if (ref.startsWith("/api/")) return ref;
  return `/api/sound/${encodeURIComponent(ref)}`;
}

export function makeId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const hex = () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, "0");
  return `${hex()}-${hex().slice(0, 4)}-${hex().slice(0, 4)}-${hex().slice(0, 4)}-${hex()}${hex().slice(0, 4)}`;
}
