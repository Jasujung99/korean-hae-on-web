import { describe, expect, it } from "vitest";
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
