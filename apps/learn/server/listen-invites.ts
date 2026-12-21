// 해온 듣기(listen.haeonkorean.com) 초대 링크. 교사가 '사람' 화면의 사람 카드에서 열고, 새로 만들고, 끊는다.
// - 링크 하나 = 사람 한 명(listen_invites.learner_id, 한 사람에 하나). 몫(하루 횟수·한 달 글자)과 저장한 목소리는 링크에 묶인다.
// - 전체 한도(하루 90회·한 달 100,000자)는 DB listen_limits에 있다. 열린 링크들의 몫 합은 그보다 적어도 되고 넘을 수는 없다.
//   여기서 먼저 확인하고, 동시에 들어온 저장은 DB 트리거(listen_check_quota, 오류 LQ001)가 막는다.
// - 토큰 원문은 만들 때 한 번만 보여 주고 저장하지 않는다. DB에는 sha256('listen-invite:' + 토큰)만 둔다.
//   듣기 앱(apps/listen/server/session.ts)이 같은 식으로 확인한다. 두 앱이 비밀값을 나누지 않으려고 HMAC을 쓰지 않는다.
// - '새 링크'는 같은 행의 토큰을 바꾸고 세대(epoch)를 올린다. 쓴 양과 저장한 목소리는 그대로, 옛 링크와 그 링크로 연 기기는 끊긴다.
// - 끊은 링크를 다시 열 때도 같은 행을 새 토큰·새 세대로 되살린다. 끊었다 다시 열어도 그달 쓴 양과 저장한 목소리는 이어진다.
// - label은 링크를 처음 만들 때의 사람 이름이다. 화면은 사람 이름(phoneme_learners.nickname)을 쓴다.
// 표는 listen_* (마이그레이션 20261217120000_listen_invites.sql, 사람 잇기 20261219000000_people_cards.sql, 분량 나누기 20261221000000_listen_quotas.sql).
// 표나 열이 아직 없으면 화면에 '준비 중'으로 보인다.
import { createHash } from "node:crypto";
import { Hono, type Context } from "hono";
import { randomToken } from "./accounts/auth.ts";
import { DbError } from "./accounts/supabase-repo.ts";
import { readJson } from "./learn/practice.ts";
import { listenRoom, listenStartQuota, type ListenQuota, type ListenTotals } from "./listen-quota.ts";

/** 교사 한 명이 동시에 열어 둘 수 있는 링크 수. 링크를 마구 만들어 한도를 늘리는 것을 막는다. */
export const LISTEN_ACTIVE_MAX = 30;

export function listenTokenHash(token: string): string {
  return createHash("sha256").update(`listen-invite:${token}`).digest("hex");
}

/** 한국 시간 기준 달 'YYYY-MM' */
export function listenMonth(now: Date): string {
  const kst = new Date(now.getTime() + 9 * 60 * 60_000);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** 미국 태평양 날짜 'YYYY-MM-DD'. 하루 횟수를 듣기 앱(apps/listen/server/app.ts)과 같은 날짜로 센다. */
export function listenDay(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export type ListenInviteView = {
  id: string;
  /** 이 링크를 쓰는 사람(phoneme_learners.id). 사람과 이어지지 않은 옛 링크는 null */
  learnerId: string | null;
  label: string;
  status: "active" | "revoked";
  createdAt: string;
  lastUsedAt: string | null;
  dailyRequests: number;
  monthlyChars: number;
  usedToday: number;
  usedChars: number;
};

export type ListenInvitesView =
  | { enabled: true; month: string; totals: ListenTotals; invites: ListenInviteView[] }
  | { enabled: false; reason: "no_origin" | "not_ready" };

export type ListenInviteIssued = { id: string; url: string };

export interface ListenInviteRepo {
  totals(month: string, day: string): Promise<ListenTotals>;
  list(teacherId: string, month: string, day: string): Promise<ListenInviteView[]>;
  /** 사람 한 명의 링크(끊은 것도). 없으면 null */
  forLearner(teacherId: string, learnerId: string): Promise<{ id: string; status: "active" | "revoked" } | null>;
  create(teacherId: string, learnerId: string, label: string, tokenHash: string, quota: ListenQuota): Promise<ListenInviteView>;
  /** 끊지 않은 링크만 바꾼다. 바꿨으면 true */
  rotate(teacherId: string, id: string, tokenHash: string): Promise<boolean>;
  /** 끊은 링크만 새 토큰·새 세대로 다시 연다. 다시 열었으면 true */
  reopen(teacherId: string, id: string, tokenHash: string, quota: ListenQuota): Promise<boolean>;
  /** 열린 링크의 몫만 바꾼다. 쓴 양·토큰은 그대로. 바꿨으면 true */
  setQuota(teacherId: string, id: string, quota: ListenQuota): Promise<boolean>;
  revoke(teacherId: string, id: string): Promise<boolean>;
  /** 메모리 저장소만: 사람을 지울 때 DB의 on delete cascade(링크·쓴 양·목소리 함께 지움)를 흉내 낸다. */
  forgetLearner?(learnerId: string): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = Record<string, unknown>;

function viewFrom(row: Row, used: number, today: number): ListenInviteView {
  return {
    id: String(row.id),
    learnerId: typeof row.learner_id === "string" ? row.learner_id : null,
    label: String(row.label ?? ""),
    status: row.status === "active" ? "active" : "revoked",
    createdAt: String(row.created_at ?? ""),
    lastUsedAt: (row.last_used_at as string | null) ?? null,
    dailyRequests: Number(row.daily_requests ?? 0),
    monthlyChars: Number(row.monthly_chars ?? 0),
    usedToday: today,
    usedChars: used,
  };
}

export function createSupabaseListenInviteRepo(config: { url: string; secretKey: string }, fetcher: typeof fetch = fetch): ListenInviteRepo {
  const base = `${config.url.replace(/\/$/, "")}/rest/v1`;

  async function call(method: string, path: string, body?: unknown, prefer?: string): Promise<Row[]> {
    const headers: Record<string, string> = { apikey: config.secretKey, accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (prefer) headers.prefer = prefer;
    const response = await fetcher(`${base}/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    if (!response.ok) {
      let code = "unknown";
      try {
        code = ((await response.json()) as { code?: string }).code ?? code;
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

  const columns = "id,learner_id,label,status,created_at,last_used_at,daily_requests,monthly_chars,epoch";
  const sum = (rows: Row[], key: string) => rows.reduce((total, row) => total + Number(row[key] ?? 0), 0);

  return {
    async totals(month, day) {
      const [limits, open, usage, daily] = await Promise.all([
        call("GET", "listen_limits?select=daily_requests,monthly_chars&limit=1"),
        call("GET", "listen_invites?select=daily_requests,monthly_chars&status=eq.active"),
        call("GET", `listen_usage?select=chars&month=eq.${encodeURIComponent(month)}`),
        call("GET", `listen_daily?select=requests&day=eq.${encodeURIComponent(day)}&limit=1`),
      ]);
      return {
        dailyRequests: Number(limits[0]?.daily_requests ?? 0),
        monthlyChars: Number(limits[0]?.monthly_chars ?? 0),
        assignedDaily: sum(open, "daily_requests"),
        assignedMonthly: sum(open, "monthly_chars"),
        usedToday: sum(daily, "requests"),
        usedMonth: sum(usage, "chars"),
      };
    },
    async list(teacherId, month, day) {
      if (!UUID.test(teacherId)) return [];
      const rows = await call("GET", `listen_invites?select=${columns}&created_by=eq.${teacherId}&order=status.asc,created_at.desc&limit=200`);
      if (rows.length === 0) return [];
      const ids = rows.map((row) => String(row.id)).filter((id) => UUID.test(id));
      const [usage, daily] = await Promise.all([
        call("GET", `listen_usage?select=invite_id,chars&month=eq.${encodeURIComponent(month)}&invite_id=in.(${ids.join(",")})`),
        call("GET", `listen_invite_daily?select=invite_id,requests&day=eq.${encodeURIComponent(day)}&invite_id=in.(${ids.join(",")})`),
      ]);
      const used = new Map(usage.map((row) => [String(row.invite_id), Number(row.chars ?? 0)]));
      const today = new Map(daily.map((row) => [String(row.invite_id), Number(row.requests ?? 0)]));
      return rows.map((row) => viewFrom(row, used.get(String(row.id)) ?? 0, today.get(String(row.id)) ?? 0));
    },
    async forLearner(teacherId, learnerId) {
      if (!UUID.test(teacherId) || !UUID.test(learnerId)) return null;
      const row = (await call("GET", `listen_invites?select=id,status&learner_id=eq.${learnerId}&created_by=eq.${teacherId}&limit=1`))[0];
      return row ? { id: String(row.id), status: row.status === "active" ? "active" : "revoked" } : null;
    },
    async create(teacherId, learnerId, label, tokenHash, quota) {
      const rows = await call(
        "POST",
        `listen_invites?select=${columns}`,
        {
          label,
          token_hash: tokenHash,
          daily_requests: quota.dailyRequests,
          monthly_chars: quota.monthlyChars,
          created_by: teacherId,
          learner_id: learnerId,
        },
        "return=representation",
      );
      return viewFrom(rows[0] ?? {}, 0, 0);
    },
    async rotate(teacherId, id, tokenHash) {
      if (!UUID.test(id) || !UUID.test(teacherId)) return false;
      const current = (await call("GET", `listen_invites?select=epoch&id=eq.${id}&created_by=eq.${teacherId}&status=eq.active&limit=1`))[0];
      if (!current) return false;
      const epoch = Number(current.epoch ?? 1);
      // 세대가 그사이 바뀌었으면(다른 탭에서 먼저 바꿈) 아무것도 바꾸지 않는다.
      const rows = await call(
        "PATCH",
        `listen_invites?id=eq.${id}&created_by=eq.${teacherId}&status=eq.active&epoch=eq.${epoch}`,
        { token_hash: tokenHash, epoch: epoch + 1 },
        "return=representation",
      );
      return rows.length > 0;
    },
    async reopen(teacherId, id, tokenHash, quota) {
      if (!UUID.test(id) || !UUID.test(teacherId)) return false;
      const current = (await call("GET", `listen_invites?select=epoch&id=eq.${id}&created_by=eq.${teacherId}&status=eq.revoked&limit=1`))[0];
      if (!current) return false;
      const epoch = Number(current.epoch ?? 1);
      // 세대가 그사이 바뀌었으면(다른 탭에서 먼저 다시 엶) 아무것도 바꾸지 않는다.
      const rows = await call(
        "PATCH",
        `listen_invites?id=eq.${id}&created_by=eq.${teacherId}&status=eq.revoked&epoch=eq.${epoch}`,
        {
          token_hash: tokenHash,
          epoch: epoch + 1,
          status: "active",
          revoked_at: null,
          daily_requests: quota.dailyRequests,
          monthly_chars: quota.monthlyChars,
        },
        "return=representation",
      );
      return rows.length > 0;
    },
    async setQuota(teacherId, id, quota) {
      if (!UUID.test(id) || !UUID.test(teacherId)) return false;
      const rows = await call(
        "PATCH",
        `listen_invites?id=eq.${id}&created_by=eq.${teacherId}&status=eq.active`,
        { daily_requests: quota.dailyRequests, monthly_chars: quota.monthlyChars },
        "return=representation",
      );
      return rows.length > 0;
    },
    async revoke(teacherId, id) {
      if (!UUID.test(id) || !UUID.test(teacherId)) return false;
      const rows = await call(
        "PATCH",
        `listen_invites?id=eq.${id}&created_by=eq.${teacherId}&status=eq.active`,
        { status: "revoked", revoked_at: new Date().toISOString() },
        "return=representation",
      );
      return rows.length > 0;
    },
  };
}

export function createMemoryListenInviteRepo(limits: ListenQuota = { dailyRequests: 90, monthlyChars: 100_000 }): ListenInviteRepo & {
  tokenHashOf(id: string): string | undefined;
  epochOf(id: string): number | undefined;
  /** 시험·미리보기용: 이번 달 쓴 글자(와 오늘 쓴 횟수)를 바꾼다. */
  setUsed(id: string, chars: number, today?: number): void;
} {
  type Stored = ListenInviteView & { teacherId: string; tokenHash: string; epoch: number };
  const rows: Stored[] = [];
  const strip = ({ teacherId: _t, tokenHash: _h, epoch: _e, ...view }: Stored): ListenInviteView => ({ ...view });
  const find = (teacherId: string, id: string, status: Stored["status"]) =>
    rows.find((item) => item.id === id && item.teacherId === teacherId && item.status === status);
  return {
    tokenHashOf: (id) => rows.find((row) => row.id === id)?.tokenHash,
    epochOf: (id) => rows.find((row) => row.id === id)?.epoch,
    setUsed(id, chars, today = 0) {
      const row = rows.find((item) => item.id === id);
      if (!row) return;
      row.usedChars = chars;
      row.usedToday = today;
    },
    async totals() {
      const open = rows.filter((row) => row.status === "active");
      const sum = (list: Stored[], pick: (row: Stored) => number) => list.reduce((total, row) => total + pick(row), 0);
      return {
        ...limits,
        assignedDaily: sum(open, (row) => row.dailyRequests),
        assignedMonthly: sum(open, (row) => row.monthlyChars),
        usedToday: sum(rows, (row) => row.usedToday),
        usedMonth: sum(rows, (row) => row.usedChars),
      };
    },
    async list(teacherId) {
      // 쓰는 링크를 먼저, 그다음 끊은 링크(각각 최근 것부터)
      const mine = rows.filter((row) => row.teacherId === teacherId).reverse();
      return [...mine.filter((row) => row.status === "active"), ...mine.filter((row) => row.status !== "active")].map(strip);
    },
    async forLearner(teacherId, learnerId) {
      const row = rows.find((item) => item.learnerId === learnerId && item.teacherId === teacherId);
      return row ? { id: row.id, status: row.status } : null;
    },
    async create(teacherId, learnerId, label, tokenHash, quota) {
      // DB의 unique(learner_id)와 같은 규칙
      if (rows.some((row) => row.learnerId === learnerId)) throw new DbError(409, "23505");
      const row: Stored = {
        id: crypto.randomUUID(),
        learnerId,
        label,
        status: "active",
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
        ...quota,
        usedToday: 0,
        usedChars: 0,
        teacherId,
        tokenHash,
        epoch: 1,
      };
      rows.push(row);
      return strip(row);
    },
    async rotate(teacherId, id, tokenHash) {
      const row = find(teacherId, id, "active");
      if (!row) return false;
      row.tokenHash = tokenHash;
      row.epoch += 1;
      return true;
    },
    async reopen(teacherId, id, tokenHash, quota) {
      const row = find(teacherId, id, "revoked");
      if (!row) return false;
      row.tokenHash = tokenHash;
      row.epoch += 1;
      row.status = "active";
      Object.assign(row, quota);
      return true;
    },
    async setQuota(teacherId, id, quota) {
      const row = find(teacherId, id, "active");
      if (!row) return false;
      Object.assign(row, quota);
      return true;
    },
    async revoke(teacherId, id) {
      const row = find(teacherId, id, "active");
      if (!row) return false;
      row.status = "revoked";
      return true;
    },
    async forgetLearner(learnerId) {
      for (let index = rows.length - 1; index >= 0; index -= 1) {
        if (rows[index]?.learnerId === learnerId) rows.splice(index, 1);
      }
    },
  };
}

/** 표나 열이 아직 없을 때(마이그레이션 전) PostgREST가 내는 오류 */
function isMissingTable(error: unknown): boolean {
  return error instanceof DbError && ["42P01", "42703", "PGRST205", "PGRST202", "PGRST204"].includes(error.code);
}

/** 몫 합이 전체를 넘었을 때 DB 트리거가 내는 오류 */
function isOverTotal(error: unknown): boolean {
  return error instanceof DbError && error.code === "LQ001";
}

const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 1_000_000;

/** 요청 본문의 몫. 둘 다 없으면 null, 하나만 있거나 숫자가 아니면 "invalid" */
function quotaFrom(body: Record<string, unknown> | null): ListenQuota | null | "invalid" {
  const dailyRequests = body?.dailyRequests;
  const monthlyChars = body?.monthlyChars;
  if (dailyRequests === undefined && monthlyChars === undefined) return null;
  return isCount(dailyRequests) && isCount(monthlyChars) ? { dailyRequests, monthlyChars } : "invalid";
}

const fits = (quota: ListenQuota, room: ListenQuota) => quota.dailyRequests <= room.dailyRequests && quota.monthlyChars <= room.monthlyChars;

type TeacherVars = { Variables: { teacherId: string } };

/** 링크를 열 사람. 담당 교사의 사람이 아니면 찾지 못한 것으로 본다. */
export type ListenLearner = { nickname: string; status: "active" | "archived" };

/** 교사 라우트 아래(/api/teacher/listen-invites)에 붙인다. 교사 로그인 확인은 붙이는 쪽이 한다. */
export function createListenInviteRoutes(deps: {
  repo: ListenInviteRepo | null;
  listenOrigin: string | null;
  now: () => Date;
  /** 이 교사가 맡은 사람만 돌려준다. 없거나 남의 사람이면 null */
  learnerOf: (teacherId: string, learnerId: string) => Promise<ListenLearner | null>;
}) {
  const app = new Hono<TeacherVars>();
  const linkFor = (token: string) => `${deps.listenOrigin}/#k=${token}`;

  const ready = (c: Context<TeacherVars>) => {
    if (!deps.listenOrigin || !deps.repo) return c.json<ListenInvitesView>({ enabled: false, reason: deps.listenOrigin ? "not_ready" : "no_origin" });
    return null;
  };

  app.get("/", async (c) => {
    const off = ready(c);
    if (off) return off;
    const month = listenMonth(deps.now());
    const day = listenDay(deps.now());
    try {
      const [invites, totals] = await Promise.all([deps.repo!.list(c.get("teacherId"), month, day), deps.repo!.totals(month, day)]);
      return c.json<ListenInvitesView>({ enabled: true, month, totals, invites });
    } catch (error) {
      if (isMissingTable(error)) return c.json<ListenInvitesView>({ enabled: false, reason: "not_ready" });
      throw error;
    }
  });

  // 사람 카드의 '해온 듣기 열기'. 처음이면 링크를 만들고, 끊은 링크가 있으면 같은 링크 행을 새 토큰으로 다시 연다.
  app.post("/", async (c) => {
    if (ready(c)) return c.json({ error: "listen_not_ready" }, 409);
    const body = await readJson(c);
    const learnerId = body?.learnerId;
    if (typeof learnerId !== "string" || !learnerId) return c.json({ error: "learner_required" }, 400);
    const asked = quotaFrom(body);
    if (asked === "invalid") return c.json({ error: "invalid_quota" }, 400);
    const teacherId = c.get("teacherId");
    const learner = await deps.learnerOf(teacherId, learnerId);
    if (!learner) return c.json({ error: "not_found" }, 404);
    if (learner.status !== "active") return c.json({ error: "learner_archived" }, 409);
    const existing = await deps.repo!.forLearner(teacherId, learnerId);
    if (existing?.status === "active") return c.json({ error: "already_open" }, 409);
    const month = listenMonth(deps.now());
    const day = listenDay(deps.now());
    const [current, totals] = await Promise.all([deps.repo!.list(teacherId, month, day), deps.repo!.totals(month, day)]);
    if (current.filter((row) => row.status === "active").length >= LISTEN_ACTIVE_MAX) return c.json({ error: "too_many_invites" }, 409);
    const quota = asked ?? listenStartQuota(totals);
    if (!fits(quota, listenRoom(totals, null))) return c.json({ error: "over_total" }, 409);
    const token = randomToken();
    try {
      if (existing) {
        // 다른 탭에서 먼저 다시 열었으면 아무것도 바꾸지 않는다.
        if (!(await deps.repo!.reopen(teacherId, existing.id, listenTokenHash(token), quota))) return c.json({ error: "already_open" }, 409);
        return c.json<ListenInviteIssued>({ id: existing.id, url: linkFor(token) });
      }
      const invite = await deps.repo!.create(teacherId, learnerId, learner.nickname, listenTokenHash(token), quota);
      return c.json<ListenInviteIssued>({ id: invite.id, url: linkFor(token) }, 201);
    } catch (error) {
      // 같은 사람의 링크를 다른 탭에서 먼저 만들었다(learner_id unique).
      if (error instanceof DbError && error.code === "23505") return c.json({ error: "already_open" }, 409);
      if (isOverTotal(error)) return c.json({ error: "over_total" }, 409);
      throw error;
    }
  });

  app.post("/:id/rotate", async (c) => {
    if (ready(c)) return c.json({ error: "listen_not_ready" }, 409);
    const token = randomToken();
    const changed = await deps.repo!.rotate(c.get("teacherId"), c.req.param("id"), listenTokenHash(token));
    if (!changed) return c.json({ error: "not_found" }, 404);
    return c.json<ListenInviteIssued>({ id: c.req.param("id"), url: linkFor(token) });
  });

  app.post("/:id/quota", async (c) => {
    if (ready(c)) return c.json({ error: "listen_not_ready" }, 409);
    const quota = quotaFrom(await readJson(c));
    if (!quota || quota === "invalid") return c.json({ error: "invalid_quota" }, 400);
    const teacherId = c.get("teacherId");
    const month = listenMonth(deps.now());
    const day = listenDay(deps.now());
    const [invites, totals] = await Promise.all([deps.repo!.list(teacherId, month, day), deps.repo!.totals(month, day)]);
    const current = invites.find((row) => row.id === c.req.param("id") && row.status === "active");
    if (!current) return c.json({ error: "not_found" }, 404);
    if (!fits(quota, listenRoom(totals, current))) return c.json({ error: "over_total" }, 409);
    try {
      return (await deps.repo!.setQuota(teacherId, current.id, quota)) ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
    } catch (error) {
      if (isOverTotal(error)) return c.json({ error: "over_total" }, 409);
      throw error;
    }
  });

  app.post("/:id/revoke", async (c) => {
    if (ready(c)) return c.json({ error: "listen_not_ready" }, 409);
    const revoked = await deps.repo!.revoke(c.get("teacherId"), c.req.param("id"));
    return revoked ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  return app;
}
