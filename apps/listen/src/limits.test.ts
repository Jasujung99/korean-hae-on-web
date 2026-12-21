import { describe, expect, it } from "vitest";
import type { MeView } from "./api.ts";
import { applyLeft, blockOf, periodKey } from "./limits.ts";

const me: MeView = { label: "", limit: 1000, used: 0, remaining: 1000, dailyLimit: 10, remainingToday: 10, paused: false, resetsOn: "2027-01-01", voices: [] };

describe("applyLeft", () => {
  it("clears the pause once the server makes audio again", () => {
    const next = applyLeft({ ...me, paused: true, remainingToday: 0 }, { month: 900, today: 9 });
    expect(next).toMatchObject({ paused: false, remaining: 900, used: 100, remainingToday: 9 });
    expect(blockOf(next)).toBeNull();
  });

  it("tells a pause apart from a used-up day", () => {
    expect(blockOf(applyLeft(me, { month: 1000, today: 0 }, "paused"))).toBe("paused");
    expect(blockOf(applyLeft(me, { month: 1000, today: 0 }, "daily_limit"))).toBe("daily_limit");
  });
});

describe("periodKey", () => {
  it("changes at Pacific midnight and at the start of a Korean month", () => {
    const key = (iso: string) => periodKey(new Date(iso));
    expect(key("2026-12-21T07:59:00Z")).not.toBe(key("2026-12-21T08:00:00Z"));
    expect(key("2026-12-31T14:59:00Z")).not.toBe(key("2026-12-31T15:00:00Z"));
    expect(key("2026-12-21T09:00:00Z")).toBe(key("2026-12-21T20:00:00Z"));
  });
});
