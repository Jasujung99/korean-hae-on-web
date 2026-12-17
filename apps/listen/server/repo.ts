// 듣기 저장소. 운영은 Supabase(listen_* 표, supabase-repo.ts), 시험·개발은 아래 메모리 저장소를 쓴다.
// 들을 글은 어디에도 저장하지 않는다. 남는 것은 초대, 달마다 쓴 글자 수, 저장한 목소리 조합뿐이다.
import { randomUUID } from "node:crypto";
import { parseRecipe, SAVED_VOICE_MAX, type Recipe, type SavedVoice } from "../shared/voices.ts";

export type InviteRow = {
  id: string;
  label: string;
  epoch: number;
  monthlyChars: number;
  status: "active" | "revoked";
};

export interface ListenRepo {
  inviteByTokenHash(hash: string): Promise<InviteRow | null>;
  invite(id: string): Promise<InviteRow | null>;
  /** 그 달에 쓴 글자 수 */
  usage(inviteId: string, month: string): Promise<number>;
  /** 한도 안이면 chars만큼 더하고 더한 뒤 값을, 넘거나 초대가 끊겼으면 null을 돌려준다. DB에서는 한 번의 원자적 갱신이다. */
  reserve(inviteId: string, epoch: number, month: string, chars: number): Promise<number | null>;
  /** 소리를 만들지 못했을 때 되돌린다. 0 밑으로는 내려가지 않는다. */
  refund(inviteId: string, month: string, chars: number): Promise<void>;
  voices(inviteId: string): Promise<SavedVoice[]>;
  /** 이미 SAVED_VOICE_MAX개면 null */
  addVoice(inviteId: string, epoch: number, name: string, recipe: Recipe): Promise<SavedVoice | null>;
  /** 모든 링크 합 하루 TTS 요청 상한. 쓸 수 있으면 하나 세고 true. day는 미국 태평양 날짜 YYYY-MM-DD. */
  takeRequest(day: string, max: number): Promise<boolean>;
  deleteVoice(inviteId: string, voiceId: string): Promise<boolean>;
}

export type MemoryListenRepo = ListenRepo & {
  addInvite(input: { label: string; tokenHash: string; monthlyChars?: number }): InviteRow;
  setStatus(inviteId: string, status: InviteRow["status"]): void;
  bumpEpoch(inviteId: string, tokenHash: string): void;
};

export function createMemoryListenRepo(): MemoryListenRepo {
  const invites = new Map<string, InviteRow & { tokenHash: string }>();
  const usage = new Map<string, number>();
  const voices = new Map<string, Array<SavedVoice & { createdAt: number }>>();
  const daily = new Map<string, number>();
  const usageKey = (inviteId: string, month: string) => `${inviteId}|${month}`;
  const strip = (row: InviteRow & { tokenHash: string }): InviteRow => ({
    id: row.id,
    label: row.label,
    epoch: row.epoch,
    monthlyChars: row.monthlyChars,
    status: row.status,
  });

  return {
    addInvite({ label, tokenHash, monthlyChars = 15_000 }) {
      const row = { id: randomUUID(), label, epoch: 1, monthlyChars, status: "active" as const, tokenHash };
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
    async usage(inviteId, month) {
      return usage.get(usageKey(inviteId, month)) ?? 0;
    },
    async reserve(inviteId, epoch, month, chars) {
      const row = invites.get(inviteId);
      if (!row || row.status !== "active" || row.epoch !== epoch || !Number.isInteger(chars) || chars < 1) return null;
      const used = usage.get(usageKey(inviteId, month)) ?? 0;
      if (used + chars > row.monthlyChars) return null;
      usage.set(usageKey(inviteId, month), used + chars);
      return used + chars;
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
    async takeRequest(day, max) {
      const used = daily.get(day) ?? 0;
      if (used >= max) return false;
      daily.set(day, used + 1);
      return true;
    },
    async deleteVoice(inviteId, voiceId) {
      const list = voices.get(inviteId) ?? [];
      const next = list.filter((row) => row.id !== voiceId);
      voices.set(inviteId, next);
      return next.length !== list.length;
    },
  };
}
