import { describe, expect, it } from "vitest";
import { DEFAULT_RECIPE } from "../shared/voices.ts";
import { draftWork } from "../shared/works.ts";
import { createSupabaseListenRepo } from "./supabase-repo.ts";

const INVITE = "88888888-8888-4888-8888-888888888888";

function repoWith(reply: unknown) {
  const calls: Array<{ url: string; body: unknown }> = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, body: init.body ? JSON.parse(String(init.body)) : null });
    return new Response(JSON.stringify(reply), { status: 200 });
  }) as unknown as typeof fetch;
  return { calls, repo: createSupabaseListenRepo({ url: "https://db.example.test", secretKey: "test" }, fetcher) };
}

describe("supabase listen repo hold", () => {
  it("asks the database once and reads both answers", async () => {
    const ok = repoWith({ ok: true, used: 120, today: 3 });
    expect(await ok.repo.hold(INVITE, 2, "2026-12", "2026-12-20", 20)).toEqual({ ok: true, usage: { chars: 120, today: 3 } });
    expect(ok.calls).toEqual([
      {
        url: "https://db.example.test/rest/v1/rpc/listen_hold",
        body: { p_invite: INVITE, p_epoch: 2, p_month: "2026-12", p_day: "2026-12-20", p_chars: 20 },
      },
    ]);
    const full = repoWith({ ok: false, reason: "daily_limit", used: 120, today: 5 });
    expect(await full.repo.hold(INVITE, 2, "2026-12", "2026-12-20", 20)).toEqual({ ok: false, reason: "daily_limit", usage: { chars: 120, today: 5 } });
  });

  it("never lets a generation through on an answer it does not know", async () => {
    await expect(repoWith({ ok: false, reason: "???" }).repo.hold(INVITE, 1, "2026-12", "2026-12-20", 1)).rejects.toThrow();
    await expect(repoWith(null).repo.hold(INVITE, 1, "2026-12", "2026-12-20", 1)).rejects.toThrow();
  });
});

describe("supabase listen repo works", () => {
  const WORK = "99999999-9999-4999-8999-999999999999";
  it("saves a work with its parts, and reads null as full", async () => {
    const draft = { ...draftWork("하나.")!, recipe: DEFAULT_RECIPE };
    const { repo, calls } = repoWith({ id: WORK, created_at: "2026-12-21T00:00:00Z" });
    expect(await repo.addWork(INVITE, 3, draft)).toEqual({ id: WORK, createdAt: "2026-12-21T00:00:00Z" });
    expect(calls[0]!.body).toEqual({ p_invite: INVITE, p_epoch: 3, p_title: "하나.", p_text: "하나.", p_parts: [{ t: "하나.", s: false, c: 3 }], p_chars: 3, p_recipe: DEFAULT_RECIPE });
    expect(await repoWith(null).repo.addWork(INVITE, 3, draft)).toBeNull();
  });

  it("says a part was not kept unless the database says so", async () => {
    const part = { index: 1, recipe: DEFAULT_RECIPE, bytes: 8000 };
    expect(await repoWith(true).repo.savePart(INVITE, WORK, part)).toBe(true);
    expect(await repoWith(false).repo.savePart(INVITE, WORK, part)).toBe(false);
  });

  it("always asks for the owner's work, and never sends a malformed number to the database", async () => {
    const { repo, calls } = repoWith([{ part: "둘" }]);
    expect(await repo.workPart(INVITE, WORK, 1)).toBe("둘");
    expect(calls[0]!.url).toContain(`parts->1->>t&id=eq.${WORK}&invite_id=eq.${INVITE}`);
    for (const [id, index] of [["x&or=(1)", 0], [WORK, -1], [WORK, 0.5], [WORK, NaN]] as const) expect(await repo.workPart(INVITE, id, index)).toBeNull();
    expect(await repo.work(INVITE, "x&or=(1)")).toBeNull();
    expect(await repo.deleteWork(INVITE, "x&or=(1)")).toBe(false);
    expect(calls).toHaveLength(1);
  });
});
