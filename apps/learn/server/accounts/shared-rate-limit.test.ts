import { describe, expect, it } from "vitest";
import { createSharedAttemptLimiter, makeHasher, type SharedRateStore } from "./auth.ts";
import { createSupabaseRepo } from "./supabase-repo.ts";

const hash = makeHasher("test-session-secret-0123456789abcdef-0123456789");
const at = Date.parse("2026-11-30T00:03:00Z");

function sharedStore() {
  const counts = new Map<string, number>();
  return {
    counts,
    async hitRateLimit(key: string, windowStart: string) {
      const id = `${key}|${windowStart}`;
      counts.set(id, (counts.get(id) ?? 0) + 1);
      return counts.get(id)!;
    },
  };
}

describe("shared attempt limiter", () => {
  it("counts one address across isolates and never stores the address itself", async () => {
    const store = sharedStore();
    const make = () => createSharedAttemptLimiter({ scope: "login", store, hash, limit: 4, now: () => at });
    const isolates = [make(), make(), make()];
    const results: boolean[] = [];
    for (const isolate of [...isolates, ...isolates]) results.push(await isolate("203.0.113.5"));
    expect(results).toEqual([true, true, true, true, false, false]);
    expect(await isolates[0]!("203.0.113.6")).toBe(true);
    expect([...store.counts.keys()].join()).not.toContain("203.0.113");
    expect([...store.counts.keys()][0]).toMatch(/^login:[0-9a-f]{64}\|2026-11-30T00:00:00\.000Z$/);
  });

  it("does not call the database once this isolate already blocks the address", async () => {
    const store = sharedStore();
    const limiter = createSharedAttemptLimiter({ scope: "invite", store, hash, limit: 2, now: () => at });
    for (let count = 0; count < 20; count += 1) await limiter("203.0.113.7");
    expect([...store.counts.values()]).toEqual([2]);
  });

  it("falls back to the memory limit when the database fails or has no counter", async () => {
    const stores: SharedRateStore[] = [
      { hitRateLimit: () => Promise.reject(new Error("db")) },
      { hitRateLimit: async () => NaN },
      {},
    ];
    for (const store of stores) {
      const limiter = createSharedAttemptLimiter({ scope: "login", store, hash, limit: 2, now: () => at });
      expect([await limiter("a"), await limiter("a"), await limiter("a")]).toEqual([true, true, false]);
    }
  });

  it("opens again in the next window", async () => {
    const store = sharedStore();
    let time = at;
    const limiter = createSharedAttemptLimiter({ scope: "login", store, hash, limit: 1, now: () => time });
    expect([await limiter("a"), await limiter("a")]).toEqual([true, false]);
    time += 11 * 60_000;
    expect(await limiter("a")).toBe(true);
  });

  it("reads the integer that the database function returns", async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response("7", { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const repo = createSupabaseRepo({ url: "https://example.supabase.co", secretKey: "k" }, fetcher);
    expect(await repo.hitRateLimit!("login:x", "2026-11-30T00:00:00.000Z")).toBe(7);
    expect(calls[0]).toEqual({
      url: "https://example.supabase.co/rest/v1/rpc/phoneme_hit_rate_limit",
      body: { p_key: "login:x", p_window_start: "2026-11-30T00:00:00.000Z" },
    });
  });
});
