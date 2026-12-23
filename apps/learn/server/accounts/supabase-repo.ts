// Supabase(PostgREST) 저장소. 같은 origin 학습 서버만 secret 키로 부른다. 키는 환경 변수로만 받고 남기지 않는다.
// phoneme_* 표는 RLS가 켜져 있고 브라우저 키로는 접근할 수 없다.
import type { StoredEvent } from "../preview/store.ts";
import { DICT_LANGUAGES, type AccountsRepo, type ClaimStatus, type DictLanguage, type InvitationRow, type LearnerNoteRow, type LearnerRow, type SessionRow } from "./repo.ts";

export type DbConfig = { url: string; secretKey: string };

type Row = Record<string, unknown>;

export class DbError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(`db ${status} ${code}`);
    this.status = status;
    this.code = code;
  }
}

/** dict_languages 열을 읽는다. 옛 dict_language 열은 읽지 않는다. 이상한 값은 걸러 내고, 남는 게 없으면 러시아어. */
function dictLanguagesFrom(value: unknown): DictLanguage[] {
  const out: DictLanguage[] = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = DICT_LANGUAGES.find((key) => key === item);
      if (found && !out.includes(found) && out.length < 2) out.push(found);
    }
  }
  return out.length > 0 ? out : ["ru"];
}

/** 옛 코드 호환: 첫 언어가 ru·en이면 dict_language도 같은 값으로 쓴다. es·fr이면 쓰지 않는다. */
function dictColumns(languages: DictLanguage[]): Row {
  const first = languages[0];
  return first === "ru" || first === "en" ? { dict_languages: languages, dict_language: first } : { dict_languages: languages };
}

function learnerFrom(row: Row): LearnerRow {
  return {
    id: String(row.id),
    teacherId: String(row.teacher_id),
    nickname: String(row.nickname),
    classLabel: (row.class_label as string | null) ?? null,
    homeLanguage: homeLanguageFrom(row.home_language),
    dictLanguages: dictLanguagesFrom(row.dict_languages),
    uiStyle: row.ui_style === "proto" ? "proto" : "canvas",
    practiceVoice: String(row.practice_voice ?? "charon"),
    itemKind: row.item_kind === "pseudo" ? "pseudo" : "word",
    // 컬럼이 아직 없는 DB에서도 읽히도록 기본값을 둔다.
    exampleReading: row.example_reading === "turns" ? "turns" : "spoken",
    status: row.status === "archived" ? "archived" : "active",
    isTest: row.is_test === true,
    // 열이 아직 없는 DB(마이그레이션 20261219000000 전)에서는 모두 소리 앱을 쓰는 사람으로 읽는다.
    usesSori: row.uses_sori !== false,
    createdAt: String(row.created_at),
  };
}

/** 옛 값 'ru'는 화면에 보이던 이름으로 읽는다. 빈 글자는 null. */
function homeLanguageFrom(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  return text === "ru" ? "러시아어" : text;
}

function noteFrom(row: Row): LearnerNoteRow {
  return {
    id: String(row.id),
    learnerId: String(row.learner_id),
    teacherId: (row.teacher_id as string | null) ?? null,
    body: String(row.body ?? ""),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at ?? row.created_at),
  };
}

function invitationFrom(row: Row): InvitationRow {
  return {
    id: String(row.id),
    learnerId: String(row.learner_id),
    createdAt: String(row.created_at),
    expiresAt: (row.expires_at as string | null) ?? null,
    consumedAt: (row.consumed_at as string | null) ?? null,
    revokedAt: (row.revoked_at as string | null) ?? null,
  };
}

function sessionFrom(row: Row, owner: string): SessionRow {
  return {
    id: String(row.id),
    ownerId: String(row[owner]),
    expiresAt: String(row.expires_at),
    revokedAt: (row.revoked_at as string | null) ?? null,
  };
}

function eventFrom(row: Row): StoredEvent {
  return {
    id: String(row.id),
    learnerId: String(row.learner_id),
    sessionId: (row.session_id as string | null) ?? null,
    seq: Number(row.seq ?? 0),
    type: String(row.type),
    clientTime: String(row.client_time),
    receivedAt: String(row.received_at),
    payload: (row.payload as Record<string, unknown>) ?? {},
  };
}

const LEARNER_FIELDS: Record<string, string> = {
  nickname: "nickname",
  classLabel: "class_label",
  homeLanguage: "home_language",
  uiStyle: "ui_style",
  practiceVoice: "practice_voice",
  itemKind: "item_kind",
  exampleReading: "example_reading",
  usesSori: "uses_sori",
};

/** 표준 UUID 모양만 받는다. 모양이 틀린 id는 DB까지 보내지 않고 '없음'으로 처리한다(400·500 대신 404). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const inList = (ids: string[]) => `in.(${ids.map((id) => encodeURIComponent(id)).join(",")})`;

export function createSupabaseRepo(config: DbConfig, fetcher: typeof fetch = fetch): AccountsRepo {
  const base = `${config.url.replace(/\/$/, "")}/rest/v1`;

  async function call(method: string, path: string, body?: unknown, prefer?: string): Promise<Row[]> {
    const headers: Record<string, string> = {
      apikey: config.secretKey,
      accept: "application/json",
    };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (prefer) headers.prefer = prefer;
    const response = await fetcher(`${base}/${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) {
      let code = "unknown";
      try {
        const detail = (await response.json()) as { code?: string };
        code = detail.code ?? code;
      } catch {
        // 본문이 없으면 상태 코드만 남긴다.
      }
      throw new DbError(response.status, code);
    }
    if (response.status === 204) return [];
    const text = await response.text();
    if (!text) return [];
    const parsed = JSON.parse(text) as unknown;
    return Array.isArray(parsed) ? (parsed as Row[]) : [parsed as Row];
  }

  const nowIso = () => new Date().toISOString();

  return {
    kind: "supabase",
    async teacher(userId) {
      const rows = await call("GET", `phoneme_teachers?user_id=eq.${encodeURIComponent(userId)}&select=user_id,display_name`);
      const row = rows[0];
      return row ? { userId: String(row.user_id), displayName: String(row.display_name) } : null;
    },
    async learners(teacherId) {
      const rows = await call(
        "GET",
        `phoneme_learners?teacher_id=eq.${encodeURIComponent(teacherId)}&order=created_at.asc`,
      );
      return rows.map(learnerFrom);
    },
    async learner(id) {
      if (!UUID.test(id)) return null;
      const rows = await call("GET", `phoneme_learners?id=eq.${id}`);
      return rows[0] ? learnerFrom(rows[0]) : null;
    },
    async createLearner(input) {
      const rows = await call(
        "POST",
        "phoneme_learners",
        {
          teacher_id: input.teacherId,
          nickname: input.nickname,
          class_label: input.classLabel,
          home_language: input.homeLanguage,
          ...dictColumns(input.dictLanguages),
          is_test: input.isTest,
          uses_sori: input.usesSori,
        },
        "return=representation",
      );
      return learnerFrom(rows[0] as Row);
    },
    async updateLearner(id, patch) {
      if (!UUID.test(id)) return null;
      const body: Row = { updated_at: nowIso() };
      for (const [key, column] of Object.entries(LEARNER_FIELDS)) {
        if (key in patch) body[column] = (patch as Row)[key];
      }
      if (patch.dictLanguages) Object.assign(body, dictColumns(patch.dictLanguages));
      const rows = await call("PATCH", `phoneme_learners?id=eq.${id}`, body, "return=representation");
      return rows[0] ? learnerFrom(rows[0]) : null;
    },
    async setLearnerStatus(id, status) {
      if (!UUID.test(id)) return null;
      const rows = await call("PATCH", `phoneme_learners?id=eq.${id}`, { status, updated_at: nowIso() }, "return=representation");
      return rows[0] ? learnerFrom(rows[0]) : null;
    },
    async deleteLearner(id) {
      if (!UUID.test(id)) return false;
      // 초대·기기 세션·학습 기록은 외래 키의 on delete cascade로 함께 지워진다.
      const rows = await call("DELETE", `phoneme_learners?id=eq.${id}`, undefined, "return=representation");
      return rows.length > 0;
    },
    async notes(learnerId) {
      if (!UUID.test(learnerId)) return [];
      const rows = await call("GET", `phoneme_learner_notes?learner_id=eq.${learnerId}&order=created_at.desc,id.desc`);
      return rows.map(noteFrom);
    },
    async addNote(learnerId, teacherId, body) {
      const rows = await call(
        "POST",
        "phoneme_learner_notes",
        { learner_id: learnerId, teacher_id: teacherId, body },
        "return=representation",
      );
      return noteFrom(rows[0] as Row);
    },
    async updateNote(learnerId, noteId, body) {
      if (!UUID.test(learnerId) || !UUID.test(noteId)) return null;
      const rows = await call(
        "PATCH",
        `phoneme_learner_notes?id=eq.${noteId}&learner_id=eq.${learnerId}`,
        { body, updated_at: nowIso() },
        "return=representation",
      );
      return rows[0] ? noteFrom(rows[0]) : null;
    },
    async createInvitation(learnerId, teacherId, tokenHash) {
      // 새 초대를 먼저 넣는다. 넣다가 실패하면 지금 쓰는 링크는 그대로 남는다.
      const rows = await call(
        "POST",
        "phoneme_invitations",
        { learner_id: learnerId, created_by: teacherId, token_hash: tokenHash, expires_at: null },
        "return=representation",
      );
      const created = invitationFrom(rows[0] as Row);
      await this.revokeInvitations(learnerId, created.id);
      return created;
    },
    async invitations(learnerIds) {
      if (learnerIds.length === 0) return [];
      const rows = await call(
        "GET",
        `phoneme_invitations?learner_id=${inList(learnerIds)}&select=id,learner_id,created_at,expires_at,consumed_at,revoked_at&order=created_at.asc`,
      );
      return rows.map(invitationFrom);
    },
    async revokeInvitations(learnerId, exceptId) {
      const rows = await call(
        "PATCH",
        `phoneme_invitations?learner_id=eq.${learnerId}&revoked_at=is.null${exceptId ? `&id=neq.${exceptId}` : ""}`,
        { revoked_at: nowIso() },
        "return=representation",
      );
      return rows.length;
    },
    async invitationByHash(tokenHash) {
      const rows = await call(
        "GET",
        `phoneme_invitations?token_hash=eq.${encodeURIComponent(tokenHash)}&select=id,learner_id,created_at,expires_at,consumed_at,revoked_at`,
      );
      return rows[0] ? invitationFrom(rows[0]) : null;
    },
    async claim(input) {
      const rows = await call("POST", "rpc/phoneme_claim_invitation", {
        p_token_hash: input.tokenHash,
        p_claim_key_hash: input.claimKeyHash,
        p_session_hash: input.sessionHash,
        p_session_expires: input.sessionExpiresAt,
        p_device_label: input.deviceLabel,
      });
      const row = rows[0];
      const status = String(row?.status ?? "invalid") as ClaimStatus;
      return { status, learnerId: (row?.learner_id as string | null) ?? null };
    },
    async hitRateLimit(key, windowStart) {
      const rows = (await call("POST", "rpc/phoneme_hit_rate_limit", {
        p_key: key,
        p_window_start: windowStart,
      })) as unknown[];
      return rows.length > 0 ? Number(rows[0]) : NaN;
    },
    async purgeRateLimits(before) {
      await call("POST", "rpc/phoneme_purge_rate_limits", { p_before: before });
    },
    async deviceSession(tokenHash) {
      const rows = await call(
        "GET",
        `phoneme_device_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}&select=id,learner_id,expires_at,revoked_at`,
      );
      return rows[0] ? sessionFrom(rows[0], "learner_id") : null;
    },
    async touchDeviceSession(id) {
      await call("PATCH", `phoneme_device_sessions?id=eq.${id}`, { last_seen_at: nowIso() });
    },
    async revokeDeviceSession(id) {
      await call("PATCH", `phoneme_device_sessions?id=eq.${id}&revoked_at=is.null`, { revoked_at: nowIso() });
    },
    async revokeLearnerDevices(learnerId) {
      const rows = await call(
        "PATCH",
        `phoneme_device_sessions?learner_id=eq.${learnerId}&revoked_at=is.null`,
        { revoked_at: nowIso() },
        "return=representation",
      );
      return rows.length;
    },
    async recentDeviceCounts(learnerIds, since) {
      const out: Record<string, number> = {};
      for (const id of learnerIds) out[id] = 0;
      if (learnerIds.length === 0) return out;
      const at = encodeURIComponent(since);
      const rows = await call(
        "GET",
        `phoneme_device_sessions?learner_id=${inList(learnerIds)}&revoked_at=is.null&expires_at=gt.${encodeURIComponent(nowIso())}` +
          `&or=(last_seen_at.gt.${at},and(last_seen_at.is.null,created_at.gt.${at}))&select=learner_id`,
      );
      for (const row of rows) {
        const id = String(row.learner_id);
        out[id] = (out[id] ?? 0) + 1;
      }
      return out;
    },
    async createTeacherSession(teacherId, tokenHash, expiresAt) {
      await call("POST", "phoneme_teacher_sessions", { teacher_id: teacherId, token_hash: tokenHash, expires_at: expiresAt });
    },
    async teacherSession(tokenHash) {
      const rows = await call(
        "GET",
        `phoneme_teacher_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}&select=id,teacher_id,expires_at,revoked_at`,
      );
      return rows[0] ? sessionFrom(rows[0], "teacher_id") : null;
    },
    async revokeTeacherSession(tokenHash) {
      await call("PATCH", `phoneme_teacher_sessions?token_hash=eq.${encodeURIComponent(tokenHash)}`, { revoked_at: nowIso() });
    },
    async events(learnerId) {
      const out: StoredEvent[] = [];
      const page = 1000;
      for (let offset = 0; ; offset += page) {
        const rows = await call(
          "GET",
          `phoneme_events?learner_id=eq.${learnerId}&order=received_at.asc,seq.asc&limit=${page}&offset=${offset}`,
        );
        out.push(...rows.map(eventFrom));
        if (rows.length < page) break;
      }
      return out;
    },
    async appendEvents(learnerId, list) {
      if (list.length === 0) return [];
      const rows = await call(
        "POST",
        "phoneme_events?on_conflict=learner_id,id",
        list.map((event) => ({
          learner_id: learnerId,
          id: event.id,
          session_id: event.sessionId,
          seq: Math.trunc(event.seq),
          type: event.type,
          client_time: event.clientTime,
          received_at: event.receivedAt,
          payload: event.payload,
        })),
        "resolution=ignore-duplicates,return=representation",
      );
      return rows.map((row) => String(row.id));
    },
    async appSetting(key) {
      const rows = await call("GET", `phoneme_app_settings?key=eq.${encodeURIComponent(key)}&select=value`);
      return rows[0]?.value;
    },
    async setAppSetting(key, value) {
      await call("POST", "phoneme_app_settings?on_conflict=key", { key, value, updated_at: nowIso() }, "resolution=merge-duplicates");
    },
  };
}
