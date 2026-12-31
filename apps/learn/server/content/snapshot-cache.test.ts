import { describe, expect, it } from "vitest";
import type { ContentRepo } from "./repo.ts";
import { createMemoryContentRepo, seedMemoryContentRepo } from "./memory-repo.ts";
import { createSnapshotCache } from "./runtime.ts";

/** 게시본 본문(latestRelease)과 판 번호(latestReleaseSeq)를 몇 번 읽었는지 센다. */
function counting(repo: ContentRepo) {
  const counts = { full: 0, seq: 0 };
  const wrapped: ContentRepo = {
    ...repo,
    latestRelease: async () => {
      counts.full += 1;
      return repo.latestRelease();
    },
    latestReleaseSeq: async () => {
      counts.seq += 1;
      return (await repo.latestReleaseSeq?.()) ?? null;
    },
  };
  return { repo: wrapped, counts };
}

async function seeded() {
  const repo = createMemoryContentRepo();
  await seedMemoryContentRepo(repo, ["pw-아자--erinome"], { storage: "r2", releasedAt: "2026-11-19T10:00:00.000Z" });
  return repo;
}

describe("게시본 캐시", () => {
  it("판 번호가 그대로면 본문을 다시 받지 않고 같은 객체를 돌려준다", async () => {
    const { repo, counts } = counting(await seeded());
    let clock = 0;
    const cache = createSnapshotCache(repo, 60_000, () => clock);
    const first = await cache.get();
    expect(first.fromRelease).toBe(true);
    expect(counts).toEqual({ full: 1, seq: 0 });

    clock = 61_000; // TTL이 지남
    const again = await cache.get();
    expect(again).toBe(first);
    expect(again.snapshot).toBe(first.snapshot);
    expect(counts).toEqual({ full: 1, seq: 1 });

    clock = 90_000; // 판 번호를 확인한 때부터 다시 TTL 안
    expect(await cache.get()).toBe(first);
    expect(counts).toEqual({ full: 1, seq: 1 });
  });

  it("새 판이 생기면 TTL 뒤에 본문을 새로 받는다", async () => {
    const base = await seeded();
    const { repo, counts } = counting(base);
    let clock = 0;
    const cache = createSnapshotCache(repo, 60_000, () => clock);
    const first = await cache.get();
    const prev = await base.latestRelease();
    await base.createRelease({
      releasedBy: null,
      note: "새 판",
      snapshot: { ...prev!.snapshot, seq: prev!.seq + 1 },
      itemCount: prev!.itemCount,
      audioCount: prev!.audioCount,
    });

    clock = 61_000;
    const next = await cache.get();
    expect(next).not.toBe(first);
    expect(next.snapshot.seq).toBe(prev!.seq + 1);
    expect(counts).toEqual({ full: 2, seq: 1 });
  });

  it("판 번호 확인이 실패하면 들고 있는 게시본을 계속 쓴다", async () => {
    const base = await seeded();
    let fail = false;
    const repo: ContentRepo = {
      ...base,
      latestReleaseSeq: async () => {
        if (fail) throw new Error("network");
        return base.latestReleaseSeq!();
      },
    };
    let clock = 0;
    const cache = createSnapshotCache(repo, 60_000, () => clock);
    const first = await cache.get();
    fail = true;
    clock = 61_000;
    expect(await cache.get()).toBe(first);
  });

  it("판 번호 확인을 못 하는 저장소는 예전처럼 본문을 다시 받는다", async () => {
    const base = await seeded();
    const { latestReleaseSeq: _drop, ...rest } = base;
    let full = 0;
    const repo: ContentRepo = {
      ...rest,
      latestRelease: async () => {
        full += 1;
        return base.latestRelease();
      },
    };
    let clock = 0;
    const cache = createSnapshotCache(repo, 60_000, () => clock);
    await cache.get();
    clock = 61_000;
    await cache.get();
    expect(full).toBe(2);
  });

  it("교사 화면용 최신 게시본도 같은 본문을 나눠 쓰고, 새 판은 기다리지 않고 바로 본다", async () => {
    const base = await seeded();
    const { repo, counts } = counting(base);
    const cache = createSnapshotCache(repo, 60_000, () => 0);
    const release = await cache.latestRelease();
    expect(release?.seq).toBe(1);
    expect((await cache.get()).snapshot).toBe(release!.snapshot);
    expect(await cache.latestRelease()).toBe(release);
    expect(counts).toEqual({ full: 1, seq: 1 });

    await base.createRelease({
      releasedBy: null,
      note: "새 판",
      snapshot: { ...release!.snapshot, seq: 2 },
      itemCount: release!.itemCount,
      audioCount: release!.audioCount,
    });
    // 학습자용 get()은 TTL 안이라 확인하지 않지만, 교사 화면은 판 번호를 늘 확인한다.
    const next = await cache.latestRelease();
    expect(next?.seq).toBe(2);
    expect(counts).toEqual({ full: 2, seq: 2 });
    expect((await cache.get()).snapshot).toBe(next!.snapshot);
  });
});
