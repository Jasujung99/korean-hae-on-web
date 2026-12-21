import { describe, expect, it, vi } from "vitest";
import { DEFAULT_RECIPE, type Recipe } from "../shared/voices.ts";
import { draftWork } from "../shared/works.ts";
import { ApiError } from "./api.ts";
import { Work, type WorkApi } from "./work.ts";

const OTHER: Recipe = { ...DEFAULT_RECIPE, g: DEFAULT_RECIPE.g === 0 ? 1 : 0 };
const never = new AbortController().signal;

function setup(count = 3) {
  const draft = draftWork(Array.from({ length: count }, (_, index) => `장면 ${index}.`).join("\n\n⁂\n\n"))!;
  expect(draft.parts).toHaveLength(count);
  const gates: Array<() => void> = [];
  let held = false;
  const calls = {
    createWork: vi.fn(async () => "work"),
    speak: vi.fn(async (_id: string, index: number, _recipe: Recipe) => {
      if (held) await new Promise<void>((resolve) => gates.push(resolve));
      return { wav: new Uint8Array([index]), seconds: 2, left: null, ticket: `t${index}` };
    }),
    part: vi.fn(async () => new Blob(["kept"])),
    keepPart: vi.fn(async (_id: string, _index: number, _mp3: Uint8Array, _ticket: string) => {}),
  } satisfies WorkApi;
  const onLost = vi.fn();
  const deps = { onLeft: vi.fn(), onLost, api: calls, encode: async (wav: Uint8Array) => new Uint8Array(8000 + wav[0]!), retryMs: [1, 1] };
  const work = new Work(draft.text, draft.parts, DEFAULT_RECIPE, deps);
  return { work, calls, onLost, hold: (on: boolean) => (held = on), release: () => gates.splice(0).forEach((open) => open()), gates };
}
const madeIndexes = (work: Work) => work.getSnapshot().made.flatMap((part) => (part ? [part.index] : []));

describe("work", () => {
  it("makes a part once for the player and the filler, then reads the kept one", async () => {
    const { work, calls } = setup();
    await Promise.all([work.speak(DEFAULT_RECIPE, 0, never), work.speak(DEFAULT_RECIPE, 0, never), work.speak(DEFAULT_RECIPE, 1, never)]);
    await work.settle();
    expect(calls.createWork).toHaveBeenCalledTimes(1);
    expect(calls.speak).toHaveBeenCalledTimes(2);
    expect(madeIndexes(work)).toEqual([0, 1]);
    expect((await work.speak(DEFAULT_RECIPE, 0, never)).seconds).toBe(1);
    expect(calls.part).toHaveBeenCalledTimes(1);
    expect(calls.speak).toHaveBeenCalledTimes(2);
  });

  it("keeps a sound whose listener walked away, because it was already counted", async () => {
    const { work, calls, hold, release, gates } = setup();
    hold(true);
    const controller = new AbortController();
    const wanted = work.speak(DEFAULT_RECIPE, 0, controller.signal);
    await vi.waitFor(() => expect(gates).toHaveLength(1));
    controller.abort();
    await expect(wanted).rejects.toMatchObject({ name: "AbortError" });
    release();
    await vi.waitFor(() => expect(madeIndexes(work)).toEqual([0]));
    expect(calls.speak).toHaveBeenCalledTimes(1);
  });

  it("does not let an old voice that finishes late replace the new one", async () => {
    const { work, calls, hold, gates } = setup();
    hold(true);
    const old = work.speak(DEFAULT_RECIPE, 0, never);
    await vi.waitFor(() => expect(gates).toHaveLength(1));
    const next = work.speak(OTHER, 0, never);
    await vi.waitFor(() => expect(gates).toHaveLength(2));
    gates[1]!();
    await next;
    await work.settle();
    gates[0]!();
    await old;
    await work.settle();
    expect(calls.keepPart).toHaveBeenCalledTimes(1);
    expect(work.getSnapshot().made[0]!.recipe).toEqual(OTHER);
  });

  it("fills what is missing one after another and stops after the part it is making", async () => {
    const { work, calls, hold, release, gates } = setup();
    await work.speak(DEFAULT_RECIPE, 1, never);
    await work.settle();
    hold(true);
    const filling = work.fill();
    await vi.waitFor(() => expect(gates).toHaveLength(1));
    expect(work.missing().map((part) => part.index)).toEqual([2]);
    work.stopFill();
    release();
    await filling;
    expect(madeIndexes(work)).toEqual([0, 1]);
    expect(work.getSnapshot()).toMatchObject({ filling: false, fillError: null });
    hold(false);
    await work.fill();
    expect(madeIndexes(work)).toEqual([0, 1, 2]);
    expect(calls.speak).toHaveBeenCalledTimes(3);
  });

  it("says why filling stopped", async () => {
    const { work, calls, onLost } = setup();
    calls.speak.mockRejectedValueOnce(new ApiError("daily_limit", 429));
    await work.fill();
    expect(work.getSnapshot()).toMatchObject({ filling: false, fillError: "daily_limit" });
    expect(onLost).not.toHaveBeenCalled();
    calls.speak.mockRejectedValueOnce(new ApiError("not_connected", 401));
    await work.fill();
    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it("tries an upload again, and once more before a download", async () => {
    const { work, calls } = setup(1);
    calls.keepPart.mockRejectedValue(new ApiError("failed", 0));
    await work.speak(DEFAULT_RECIPE, 0, never);
    await work.settle();
    expect(work.getSnapshot().unsaved).toBe(true);
    // 이미 만든 소리라 더 만들 것으로 세지 않는다.
    expect(work.missing()).toEqual([]);
    calls.keepPart.mockResolvedValue(undefined);
    await work.settle();
    expect(work.getSnapshot().unsaved).toBe(false);
    expect(madeIndexes(work)).toEqual([0]);
    expect(calls.speak).toHaveBeenCalledTimes(1);
  });

  it("tries to create the work again after a failure", async () => {
    const { work, calls } = setup(1);
    calls.createWork.mockRejectedValueOnce(new ApiError("failed", 0));
    await expect(work.speak(DEFAULT_RECIPE, 0, never)).rejects.toMatchObject({ code: "failed" });
    await work.speak(DEFAULT_RECIPE, 0, never);
    expect(calls.createWork).toHaveBeenCalledTimes(2);
  });
});
