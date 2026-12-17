// 해온 듣기(listen.haeonkorean.com) 초대 링크. 교사가 콘텐츠 화면에서 만들고 끊는다.
// - 링크 하나 = 한 사람. 한도(한 달 15,000자)와 저장한 목소리는 링크에 묶인다.
// - 토큰 원문은 만들 때 한 번만 보여 주고 저장하지 않는다. DB에는 sha256('listen-invite:' + 토큰)만 둔다.
//   듣기 앱(apps/listen/server/session.ts)이 같은 식으로 확인한다. 두 앱이 비밀값을 나누지 않으려고 HMAC을 쓰지 않는다.
// - '새 링크'는 같은 행의 토큰을 바꾸고 세대(epoch)를 올린다. 쓴 양과 저장한 목소리는 그대로, 옛 링크와 그 링크로 연 기기는 끊긴다.
// 표는 listen_* (마이그레이션 20261217120000_listen_invites.sql). 표가 아직 없으면 화면에 '준비 중'으로 보인다.
import { createHash } from "node:crypto";
import { Hono, type Context } from "hono";
import { randomToken } from "./accounts/auth.ts";
import { DbError } from "./accounts/supabase-repo.ts";
import { readJson } from "./learn/practice.ts";

export const LISTEN_MONTHLY_CHARS = 15_000;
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

export type ListenInviteView = {
  id: string;
  label: string;
  status: "active" | "revoked";
  createdAt: string;
  lastUsedAt: string | null;
  monthlyChars: number;
  usedChars: number;
};

export type ListenInvitesView =
  | { enabled: true; month: string; invites: ListenInviteView[] }
  | { enabled: false; reason: "no_origin" | "not_ready" };

export type ListenInviteIssued = { invite: ListenInviteView; url: string };

export interface ListenInviteRepo {
  list(teacherId: string, month: string): Promise<ListenInviteView[]>;
  create(teacherId: string, label: string, tokenHash: string, monthlyChars: number): Promise<ListenInviteView>;
  /** 끊지 않은 링크만 바꾼다. 바꿨으면 true */
  rotate(teacherId: string, id: string, tokenHash: string): Promise<boolean>;
  revoke(teacherId: string, id: string): Promise<boolean>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = Record<string, unknown>;

function viewFrom(row: Row, used: number): ListenInviteView {
  return {
    id: String(row.id),
    label: String(row.label ?? ""),
    status: row.status === "active" ? "active" : "revoked",
    createdAt: String(row.created_at ?? ""),
    lastUsedAt: (row.last_used_at as string | null) ?? null,
    monthlyChars: Number(row.monthly_chars ?? 0),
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

  const columns = "id,label,status,created_at,last_used_at,monthly_chars,epoch";

  return {
    async list(teacherId, month) {
      if (!UUID.test(teacherId)) return [];
      const rows = await call("GET", `listen_invites?select=${columns}&created_by=eq.${teacherId}&order=status.asc,created_at.desc&limit=200`);
      if (rows.length === 0) return [];
      const ids = rows.map((row) => String(row.id)).filter((id) => UUID.test(id));
      const usage = await call("GET", `listen_usage?select=invite_id,chars&month=eq.${encodeURIComponent(month)}&invite_id=in.(${ids.join(",")})`);
      const used = new Map(usage.map((row) => [String(row.invite_id), Number(row.chars ?? 0)]));
      return rows.map((row) => viewFrom(row, used.get(String(row.id)) ?? 0));
    },
    async create(teacherId, label, tokenHash, monthlyChars) {
      const rows = await call(
        "POST",
        `listen_invites?select=${columns}`,
        { label, token_hash: tokenHash, monthly_chars: monthlyChars, created_by: teacherId },
        "return=representation",
      );
      return viewFrom(rows[0] ?? {}, 0);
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

export function createMemoryListenInviteRepo(): ListenInviteRepo & { tokenHashOf(id: string): string | undefined } {
  type Stored = ListenInviteView & { teacherId: string; tokenHash: string; epoch: number };
  const rows: Stored[] = [];
  const strip = ({ teacherId: _t, tokenHash: _h, epoch: _e, ...view }: Stored): ListenInviteView => view;
  return {
    tokenHashOf: (id) => rows.find((row) => row.id === id)?.tokenHash,
    async list(teacherId) {
      // 쓰는 링크를 먼저, 그다음 끊은 링크(각각 최근 것부터)
      const mine = rows.filter((row) => row.teacherId === teacherId).reverse();
      return [...mine.filter((row) => row.status === "active"), ...mine.filter((row) => row.status !== "active")].map(strip);
    },
    async create(teacherId, label, tokenHash, monthlyChars) {
      const row: Stored = {
        id: crypto.randomUUID(),
        label,
        status: "active",
        createdAt: new Date().toISOString(),
        lastUsedAt: null,
        monthlyChars,
        usedChars: 0,
        teacherId,
        tokenHash,
        epoch: 1,
      };
      rows.push(row);
      return strip(row);
    },
    async rotate(teacherId, id, tokenHash) {
      const row = rows.find((item) => item.id === id && item.teacherId === teacherId && item.status === "active");
      if (!row) return false;
      row.tokenHash = tokenHash;
      row.epoch += 1;
      return true;
    },
    async revoke(teacherId, id) {
      const row = rows.find((item) => item.id === id && item.teacherId === teacherId && item.status === "active");
      if (!row) return false;
      row.status = "revoked";
      return true;
    },
  };
}

/** 표가 아직 없을 때(마이그레이션 전) PostgREST가 내는 오류 */
function isMissingTable(error: unknown): boolean {
  return error instanceof DbError && (error.code === "42P01" || error.code === "PGRST205" || error.code === "PGRST202");
}

function cleanLabel(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value
    .normalize("NFC")
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length >= 1 && text.length <= 40 ? text : null;
}

type TeacherVars = { Variables: { teacherId: string } };

/** 교사 라우트 아래(/api/teacher/listen-invites)에 붙인다. 교사 로그인 확인은 붙이는 쪽이 한다. */
export function createListenInviteRoutes(deps: { repo: ListenInviteRepo | null; listenOrigin: string | null; now: () => Date }) {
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
    try {
      const invites = await deps.repo!.list(c.get("teacherId"), month);
      return c.json<ListenInvitesView>({ enabled: true, month, invites });
    } catch (error) {
      if (isMissingTable(error)) return c.json<ListenInvitesView>({ enabled: false, reason: "not_ready" });
      throw error;
    }
  });

  app.post("/", async (c) => {
    if (ready(c)) return c.json({ error: "listen_not_ready" }, 409);
    const label = cleanLabel((await readJson(c))?.label);
    if (!label) return c.json({ error: "label_required" }, 400);
    const current = await deps.repo!.list(c.get("teacherId"), listenMonth(deps.now()));
    if (current.filter((row) => row.status === "active").length >= LISTEN_ACTIVE_MAX) return c.json({ error: "too_many_invites" }, 409);
    const token = randomToken();
    const invite = await deps.repo!.create(c.get("teacherId"), label, listenTokenHash(token), LISTEN_MONTHLY_CHARS);
    return c.json<ListenInviteIssued>({ invite, url: linkFor(token) }, 201);
  });

  app.post("/:id/rotate", async (c) => {
    if (ready(c)) return c.json({ error: "listen_not_ready" }, 409);
    const token = randomToken();
    const changed = await deps.repo!.rotate(c.get("teacherId"), c.req.param("id"), listenTokenHash(token));
    if (!changed) return c.json({ error: "not_found" }, 404);
    return c.json({ url: linkFor(token) });
  });

  app.post("/:id/revoke", async (c) => {
    if (ready(c)) return c.json({ error: "listen_not_ready" }, 409);
    const revoked = await deps.repo!.revoke(c.get("teacherId"), c.req.param("id"));
    return revoked ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  return app;
}
