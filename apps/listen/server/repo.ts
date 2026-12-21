// 듣기 저장소. 운영은 Supabase(listen_* 표, supabase-repo.ts), 시험·개발은 아래 메모리 저장소를 쓴다.
// 들을 글은 어디에도 저장하지 않는다. 남는 것은 초대, 달마다 쓴 글자 수, 저장한 목소리 조합뿐이다.
import { randomUUID } from "node:crypto";
import { parseRecipe, SAVED_VOICE_MAX, type Recipe, type SavedVoice } from "../shared/voices.ts";

export type InviteRow = {
  id: string;
  label: string;
  epoch: number;
  /** 이 링크의 하루 몫(TTS 요청 수)과 한 달 몫(글자). 하나라도 0이면 잠시 멈춤 */
  dailyRequests: number;
  monthlyChars: number;
  status: "active" | "revoked";
};

export type Usage = { chars: number; today: number };

/** gone 끊긴 링크 · paused 몫이 0 · *_limit 내 몫을 다 씀 · *_total 모든 링크 합이 참 */
export type HoldRefusal = "gone" | "paused" | "monthly_limit" | "daily_limit" | "monthly_total" | "daily_total";
export const HOLD_REFUSALS: readonly HoldRefusal[] = ["gone", "paused", "monthly_limit", "daily_limit", "monthly_total", "daily_total"];

export type HoldResult = { ok: true; usage: Usage } | { ok: false; reason: HoldRefusal; usage: Usage };

export interface ListenRepo {
  inviteByTokenHash(hash: string): Promise<InviteRow | null>;
  invite(id: string): Promise<InviteRow | null>;
  /** 그 달에 쓴 글자 수와 그날 쓴 요청 수. day는 미국 태평양 날짜 YYYY-MM-DD */
  usage(inviteId: string, month: string, day: string): Promise<Usage>;
  /** 내 몫과 전체 한도 안이면 글자 수와 요청 하나를 함께 센다. 하나라도 모자라면 아무것도 세지 않는다. DB에서는 한 번의 원자적 갱신이다. */
  hold(inviteId: string, epoch: number, month: string, day: string, chars: number): Promise<HoldResult>;
  /** 소리를 만들지 못했을 때 글자 수를 되돌린다. 0 밑으로는 내려가지 않는다. 요청 수는 Gemini가 이미 셌을 수 있어 되돌리지 않는다. */
  refund(inviteId: string, month: string, chars: number): Promise<void>;
  voices(inviteId: string): Promise<SavedVoice[]>;
  /** 이미 SAVED_VOICE_MAX개면 null */
  addVoice(inviteId: string, epoch: number, name: string, recipe: Recipe): Promise<SavedVoice | null>;
  deleteVoice(inviteId: string, voiceId: string): Promise<boolean>;
}

export type MemoryListenRepo = ListenRepo & {
  addInvite(input: { label: string; tokenHash: string; dailyRequests?: number; monthlyChars?: number }): InviteRow;
  setStatus(inviteId: string, status: InviteRow["status"]): void;
  bumpEpoch(inviteId: string, tokenHash: string): void;
};

export function createMemoryListenRepo(total: { dailyRequests: number; monthlyChars: number } = { dailyRequests: 90, monthlyChars: 100_000 }): MemoryListenRepo {
  const invites = new Map<string, InviteRow & { tokenHash: string }>();
  const usage = new Map<string, number>();
  const voices = new Map<string, Array<SavedVoice & { createdAt: number }>>();
  const daily = new Map<string, number>();
  // 글자 수는 달, 요청 수는 날짜로 센다(둘은 모양이 달라 열쇠가 겹치지 않는다).
  const usageKey = (inviteId: string, period: string) => `${inviteId}|${period}`;
  const totalOf = (map: Map<string, number>, period: string) =>
    [...map].reduce((sum, [key, value]) => (key.endsWith(`|${period}`) ? sum + value : sum), 0);
  const strip = (row: InviteRow & { tokenHash: string }): InviteRow => ({
    id: row.id,
    label: row.label,
    epoch: row.epoch,
    dailyRequests: row.dailyRequests,
    monthlyChars: row.monthlyChars,
    status: row.status,
  });

  return {
    addInvite({ label, tokenHash, dailyRequests = 50, monthlyChars = 60_000 }) {
      const row = { id: randomUUID(), label, epoch: 1, dailyRequests, monthlyChars, status: "active" as const, tokenHash };
      invites.set(row.id, row);
      return strip(row);
    },
    setStatus(inviteId, status) {
      const row = invites.get(inviteId);
      if (row) row.status = status;
    },
    bumpEpoch(inviteId, tokenHash) {
      const row = invites.get(inviteId);
      if (row) {
        row.epoch += 1;
        row.tokenHash = tokenHash;
      }
    },
    async inviteByTokenHash(hash) {
      for (const row of invites.values()) if (row.tokenHash === hash) return strip(row);
      return null;
    },
    async invite(id) {
      const row = invites.get(id);
      return row ? strip(row) : null;
    },
    async usage(inviteId, month, day) {
      return { chars: usage.get(usageKey(inviteId, month)) ?? 0, today: daily.get(usageKey(inviteId, day)) ?? 0 };
    },
    async hold(inviteId, epoch, month, day, chars) {
      // DB 함수 listen_hold와 같은 차례로 본다.
      const row = invites.get(inviteId);
      if (!row || row.status !== "active" || row.epoch !== epoch) return { ok: false, reason: "gone", usage: { chars: 0, today: 0 } };
      const now = { chars: usage.get(usageKey(inviteId, month)) ?? 0, today: daily.get(usageKey(inviteId, day)) ?? 0 };
      const refuse = (reason: HoldRefusal): HoldResult => ({ ok: false, reason, usage: now });
      if (row.dailyRequests === 0 || row.monthlyChars === 0) return refuse("paused");
      if (now.chars + chars > row.monthlyChars) return refuse("monthly_limit");
      if (now.today >= row.dailyRequests) return refuse("daily_limit");
      if (totalOf(usage, month) + chars > total.monthlyChars) return refuse("monthly_total");
      if (totalOf(daily, day) >= total.dailyRequests) return refuse("daily_total");
      usage.set(usageKey(inviteId, month), now.chars + chars);
      daily.set(usageKey(inviteId, day), now.today + 1);
      return { ok: true, usage: { chars: now.chars + chars, today: now.today + 1 } };
    },
    async refund(inviteId, month, chars) {
      const key = usageKey(inviteId, month);
      usage.set(key, Math.max(0, (usage.get(key) ?? 0) - chars));
    },
    async voices(inviteId) {
      return (voices.get(inviteId) ?? []).map(({ id, name, recipe }) => ({ id, name, recipe }));
    },
    async addVoice(inviteId, epoch, name, recipe) {
      const owner = invites.get(inviteId);
      if (!owner || owner.status !== "active" || owner.epoch !== epoch) return null;
      const list = voices.get(inviteId) ?? [];
      if (list.length >= SAVED_VOICE_MAX) return null;
      const parsed = parseRecipe(recipe);
      if (!parsed) return null;
      const row = { id: randomUUID(), name, recipe: parsed, createdAt: Date.now() };
      voices.set(inviteId, [...list, row]);
      return { id: row.id, name: row.name, recipe: row.recipe };
    },
    async deleteVoice(inviteId, voiceId) {
      const list = voices.get(inviteId) ?? [];
      const next = list.filter((row) => row.id !== voiceId);
      voices.set(inviteId, next);
      return next.length !== list.length;
    },
  };
}
