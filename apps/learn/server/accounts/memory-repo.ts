// 시험용 메모리 저장소. Supabase 구현과 같은 규칙(끊을 때까지 쓰는 초대, 재시도 복구, 이벤트 중복 제거)을 지킨다.
import { randomUUID } from "node:crypto";
import type { StoredEvent } from "../preview/store.ts";
import { isLive, type AccountsRepo, type InvitationRow, type LearnerNoteRow, type LearnerRow, type SessionRow } from "./repo.ts";

type Invitation = InvitationRow & { tokenHash: string; claimKeyHash: string | null; deviceSessionId: string | null };
type TokenSession = SessionRow & { tokenHash: string };
type Device = TokenSession & { createdAt: string; lastSeenAt: string | null };

export function createMemoryRepo(options: { now?: () => Date; teachers?: Array<{ userId: string; displayName: string }> } = {}) {
  const now = options.now ?? (() => new Date());
  const teachers = new Map((options.teachers ?? []).map((row) => [row.userId, row]));
  const learners = new Map<string, LearnerRow>();
  const invitations: Invitation[] = [];
  const devices: Device[] = [];
  const teacherSessions: TokenSession[] = [];
  const events = new Map<string, StoredEvent[]>();
  const settings = new Map<string, unknown>();
  const notes: LearnerNoteRow[] = [];
  const iso = () => now().toISOString();

  const repo: AccountsRepo & { addTeacher(userId: string, displayName: string): void } = {
    kind: "memory",
    addTeacher(userId, displayName) {
      teachers.set(userId, { userId, displayName });
    },
    async teacher(userId) {
      return teachers.get(userId) ?? null;
    },
    async learners(teacherId) {
      return [...learners.values()].filter((row) => row.teacherId === teacherId);
    },
    async learner(id) {
      return learners.get(id) ?? null;
    },
    async createLearner(input) {
      const row: LearnerRow = {
        id: randomUUID(),
        teacherId: input.teacherId,
        nickname: input.nickname,
        classLabel: input.classLabel,
        homeLanguage: input.homeLanguage,
        dictLanguages: [...input.dictLanguages],
        uiStyle: "canvas",
        practiceVoice: "charon",
        itemKind: "word",
        exampleReading: "spoken",
        status: "active",
        isTest: input.isTest,
        usesSori: input.usesSori,
        createdAt: iso(),
      };
      learners.set(row.id, row);
      return row;
    },
    async updateLearner(id, patch) {
      const row = learners.get(id);
      if (!row) return null;
      const next = { ...row, ...patch };
      learners.set(id, next);
      return next;
    },
    async setLearnerStatus(id, status) {
      const row = learners.get(id);
      if (!row) return null;
      const next = { ...row, status };
      learners.set(id, next);
      return next;
    },
    async deleteLearner(id) {
      if (!learners.delete(id)) return false;
      // Supabase의 on delete cascade와 같은 결과가 되도록 묶인 자료를 함께 지운다.
      for (let index = invitations.length - 1; index >= 0; index -= 1) {
        if (invitations[index]?.learnerId === id) invitations.splice(index, 1);
      }
      for (let index = devices.length - 1; index >= 0; index -= 1) {
        if (devices[index]?.ownerId === id) devices.splice(index, 1);
      }
      events.delete(id);
      for (let index = notes.length - 1; index >= 0; index -= 1) {
        if (notes[index]?.learnerId === id) notes.splice(index, 1);
      }
      return true;
    },
    async notes(learnerId) {
      // 같은 시각이면 나중에 넣은 것이 앞(Supabase의 created_at desc, id desc와 같은 뜻으로 맞춘다).
      return notes
        .filter((row) => row.learnerId === learnerId)
        .reverse()
        .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
        .map((row) => ({ ...row }));
    },
    async addNote(learnerId, teacherId, body) {
      const at = iso();
      const row: LearnerNoteRow = { id: randomUUID(), learnerId, teacherId, body, createdAt: at, updatedAt: at };
      notes.push(row);
      return { ...row };
    },
    async updateNote(learnerId, noteId, body) {
      const row = notes.find((note) => note.id === noteId && note.learnerId === learnerId);
      if (!row) return null;
      row.body = body;
      row.updatedAt = iso();
      return { ...row };
    },
    async createInvitation(learnerId, _teacherId, tokenHash) {
      await repo.cutSori(learnerId);
      const row: Invitation = {
        id: randomUUID(),
        learnerId,
        tokenHash,
        createdAt: iso(),
        expiresAt: null,
        consumedAt: null,
        revokedAt: null,
        claimKeyHash: null,
        deviceSessionId: null,
      };
      invitations.push(row);
    },
    async invitations(learnerIds) {
      return invitations.filter((row) => learnerIds.includes(row.learnerId));
    },
    async cutSori(learnerId) {
      let revokedInvitations = 0;
      for (const row of invitations) {
        if (row.learnerId === learnerId && !row.revokedAt) {
          row.revokedAt = iso();
          revokedInvitations += 1;
        }
      }
      return { revokedInvitations, revokedDevices: await repo.revokeLearnerDevices(learnerId) };
    },
    async invitationByHash(tokenHash) {
      return invitations.find((row) => row.tokenHash === tokenHash) ?? null;
    },
    async claim(input) {
      const row = invitations.find((item) => item.tokenHash === input.tokenHash);
      if (!row) return { status: "invalid", learnerId: null };
      if (row.revokedAt) return { status: "revoked", learnerId: null };
      if (row.expiresAt && Date.parse(row.expiresAt) <= now().getTime()) return { status: "expired", learnerId: null };
      const same = devices.find((item) => item.tokenHash === input.sessionHash);
      if (same) {
        return same.ownerId === row.learnerId && isLive(same, now())
          ? { status: "replayed", learnerId: row.learnerId }
          : { status: "revoked", learnerId: null };
      }
      if (row.expiresAt && row.consumedAt) return { status: "expired", learnerId: null };
      const device: Device = {
        id: randomUUID(),
        ownerId: row.learnerId,
        tokenHash: input.sessionHash,
        expiresAt: input.sessionExpiresAt,
        revokedAt: null,
        createdAt: iso(),
        lastSeenAt: null,
      };
      devices.push(device);
      if (!row.consumedAt) {
        row.consumedAt = iso();
        row.claimKeyHash = input.claimKeyHash;
        row.deviceSessionId = device.id;
      }
      return { status: "claimed", learnerId: row.learnerId };
    },
    async deviceSession(tokenHash) {
      return devices.find((row) => row.tokenHash === tokenHash) ?? null;
    },
    async touchDeviceSession(id) {
      const row = devices.find((item) => item.id === id);
      if (row) row.lastSeenAt = iso();
    },
    async revokeDeviceSession(id) {
      const row = devices.find((item) => item.id === id);
      if (row && !row.revokedAt) row.revokedAt = iso();
    },
    async revokeLearnerDevices(learnerId) {
      let count = 0;
      for (const row of devices) {
        if (row.ownerId === learnerId && !row.revokedAt) {
          row.revokedAt = iso();
          count += 1;
        }
      }
      return count;
    },
    async recentDeviceCounts(learnerIds, since) {
      const out: Record<string, number> = {};
      for (const id of learnerIds) out[id] = 0;
      for (const row of devices) {
        const recent = Date.parse(row.lastSeenAt ?? row.createdAt) > Date.parse(since);
        if (learnerIds.includes(row.ownerId) && isLive(row, now()) && recent) {
          out[row.ownerId] = (out[row.ownerId] ?? 0) + 1;
        }
      }
      return out;
    },
    async createTeacherSession(teacherId, tokenHash, expiresAt) {
      teacherSessions.push({ id: randomUUID(), ownerId: teacherId, tokenHash, expiresAt, revokedAt: null });
    },
    async teacherSession(tokenHash) {
      return teacherSessions.find((row) => row.tokenHash === tokenHash) ?? null;
    },
    async revokeTeacherSession(tokenHash) {
      const row = teacherSessions.find((item) => item.tokenHash === tokenHash);
      if (row && !row.revokedAt) row.revokedAt = iso();
    },
    async events(learnerId) {
      return [...(events.get(learnerId) ?? [])];
    },
    async appendEvents(learnerId, list) {
      const bucket = events.get(learnerId) ?? [];
      events.set(learnerId, bucket);
      const saved: string[] = [];
      for (const event of list) {
        if (bucket.some((row) => row.id === event.id)) continue;
        bucket.push({ ...event, learnerId });
        saved.push(event.id);
      }
      return saved;
    },
    async appSetting(key) {
      return settings.get(key);
    },
    async setAppSetting(key, value) {
      settings.set(key, value);
    },
  };
  return repo;
}
