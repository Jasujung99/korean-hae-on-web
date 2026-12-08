// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

const tracked = vi.hoisted(() => [] as Array<{ type: string; payload: Record<string, unknown> }>);
vi.mock("./telemetry", () => ({
  track: (type: string, payload: Record<string, unknown>) => tracked.push({ type, payload }),
}));

const { playRef } = await import("./audio");

afterEach(() => {
  tracked.length = 0;
});

describe("playRef telemetry", () => {
  it("keeps the word id and trims long labels", async () => {
    const long = "가".repeat(300);
    await playRef(null, "example", { label: long, wordId: "w-jada" });
    expect(tracked).toHaveLength(1);
    const { type, payload } = tracked[0]!;
    expect(type).toBe("audio_error");
    expect(payload.wordId).toBe("w-jada");
    expect(payload.itemId).toBeNull();
    expect(String(payload.label).length).toBe(120);
  });

  it("never cuts a two-unit character in half", async () => {
    await playRef(null, "example", { label: "가".repeat(119) + "😀끝", wordId: "w-jada" });
    const label = String(tracked[0]!.payload.label);
    expect(Array.from(label)).toHaveLength(120);
    expect(label.endsWith("😀")).toBe(true);
  });

  it("leaves wordId out for quiz plays", async () => {
    await playRef(null, "answer", { itemId: "item-1", label: "자다" });
    expect(tracked[0]!.payload).toEqual({ role: "answer", itemId: "item-1", label: "자다", reason: "missing" });
  });
});
