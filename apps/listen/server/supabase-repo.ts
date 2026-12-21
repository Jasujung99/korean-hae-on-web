// Supabase(PostgREST) 저장소. 이 앱 서버만 secret 키로 부른다. 키는 환경 변수로만 받고 남기지 않는다.
// listen_* 표는 RLS가 켜져 있고 브라우저 키로는 읽을 수 없다(마이그레이션 apps/learn/supabase/migrations/20261217120000_listen_invites.sql, 몫 나누기 20261221000000_listen_quotas.sql).
import { parseRecipe, type Recipe, type SavedVoice } from "../shared/voices.ts";
import { HOLD_REFUSALS, type InviteRow, type ListenRepo } from "./repo.ts";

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function inviteFrom(row: Row | undefined): InviteRow | null {
  if (!row || typeof row.id !== "string") return null;
  return {
    id: row.id,
    label: String(row.label ?? ""),
    epoch: Number(row.epoch ?? 1),
    dailyRequests: Number(row.daily_requests ?? 0),
    monthlyChars: Number(row.monthly_chars ?? 0),
    status: row.status === "active" ? "active" : "revoked",
  };
}

function voiceFrom(row: Row): SavedVoice | null {
  const recipe = parseRecipe(row.recipe);
  if (!recipe || typeof row.id !== "string") return null;
  return { id: row.id, name: String(row.name ?? ""), recipe };
}

export function createSupabaseListenRepo(config: { url: string; secretKey: string }, fetcher: typeof fetch = fetch): ListenRepo {
  const base = `${config.url.replace(/\/$/, "")}/rest/v1`;

  async function call(method: string, path: string, body?: unknown, prefer?: string): Promise<Row[]> {
    const headers: Record<string, string> = { apikey: config.secretKey, accept: "application/json" };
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

  const inviteColumns = "select=id,label,epoch,daily_requests,monthly_chars,status";

  return {
    async inviteByTokenHash(hash) {
      if (!/^[0-9a-f]{64}$/.test(hash)) return null;
      return inviteFrom((await call("GET", `listen_invites?${inviteColumns}&token_hash=eq.${hash}&limit=1`))[0]);
    },
    async invite(id) {
      if (!UUID.test(id)) return null;
      return inviteFrom((await call("GET", `listen_invites?${inviteColumns}&id=eq.${id}&limit=1`))[0]);
    },
    async usage(inviteId, month, day) {
      if (!UUID.test(inviteId)) return { chars: 0, today: 0 };
      const [rows, days] = await Promise.all([
        call("GET", `listen_usage?select=chars&invite_id=eq.${inviteId}&month=eq.${encodeURIComponent(month)}&limit=1`),
        call("GET", `listen_invite_daily?select=requests&invite_id=eq.${inviteId}&day=eq.${encodeURIComponent(day)}&limit=1`),
      ]);
      return { chars: Number(rows[0]?.chars ?? 0), today: Number(days[0]?.requests ?? 0) };
    },
    async hold(inviteId, epoch, month, day, chars) {
      const row = (await call("POST", "rpc/listen_hold", { p_invite: inviteId, p_epoch: epoch, p_month: month, p_day: day, p_chars: chars }))[0];
      const usage = { chars: Number(row?.used ?? 0), today: Number(row?.today ?? 0) };
      if (row?.ok === true) return { ok: true, usage };
      const reason = HOLD_REFUSALS.find((item) => item === row?.reason);
      // 모르는 모양의 답이면 한도를 지키지 못하므로 만들지 않는다.
      if (!reason) throw new DbError(502, "listen_hold");
      return { ok: false, reason, usage };
    },
    async refund(inviteId, month, chars) {
      await call("POST", "rpc/listen_refund_chars", { p_invite: inviteId, p_month: month, p_chars: chars });
    },
    async voices(inviteId) {
      if (!UUID.test(inviteId)) return [];
      const rows = await call("GET", `listen_voices?select=id,name,recipe&invite_id=eq.${inviteId}&order=created_at.asc&limit=50`);
      return rows.map(voiceFrom).filter((row): row is SavedVoice => row !== null);
    },
    async addVoice(inviteId, epoch, name, recipe: Recipe) {
      const rows = (await call("POST", "rpc/listen_add_voice", { p_invite: inviteId, p_epoch: epoch, p_name: name, p_recipe: recipe })) as unknown[];
      const row = rows[0];
      if (!row || typeof row !== "object") return null;
      return voiceFrom(row as Row);
    },
    async deleteVoice(inviteId, voiceId) {
      if (!UUID.test(inviteId) || !UUID.test(voiceId)) return false;
      const rows = await call("DELETE", `listen_voices?id=eq.${voiceId}&invite_id=eq.${inviteId}`, undefined, "return=representation");
      return rows.length > 0;
    },
  };
}
