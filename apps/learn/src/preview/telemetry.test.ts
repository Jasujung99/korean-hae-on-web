import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ClientEvent } from "../../server/preview/contract.ts";

const sent = vi.hoisted(() => ({
  batches: [] as ClientEvent[][],
  gates: [] as Array<() => void>,
  failNext: null as null | Error,
  hold: false,
}));

vi.mock("./api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./api")>();
  return {
    ...actual,
    previewApi: {
      events: async (events: ClientEvent[]) => {
        if (sent.failNext) {
          const error = sent.failNext;
          sent.failNext = null;
          throw error;
        }
        if (sent.hold) await new Promise<void>((resolve) => sent.gates.push(resolve));
        sent.batches.push(events);
        return { accepted: events.length, duplicates: 0 };
      },
    },
  };
});

import { PreviewApiError } from "./api";
import { flushEvents, pendingEvents, resetTelemetry, track } from "./telemetry";

const ids = (batches: ClientEvent[][]) => batches.flat().map((event) => (event.payload as { n: number }).n);

beforeEach(() => {
  vi.useFakeTimers();
  sent.batches.length = 0;
  sent.gates.length = 0;
  sent.failNext = null;
  sent.hold = false;
  resetTelemetry();
});
afterEach(async () => {
  sent.hold = false;
  for (const open of sent.gates.splice(0)) open();
  await flushEvents();
  resetTelemetry();
  vi.useRealTimers();
});

describe("flushEvents", () => {
  it("예약된 전송을 기다리지 않고 바로 보내고 끝날 때까지 기다린다", async () => {
    track("word_viewed", { n: 1 });
    expect(pendingEvents()).toBe(1);
    await flushEvents();
    expect(ids(sent.batches)).toEqual([1]);
    expect(pendingEvents()).toBe(0);
    // 예약해 둔 타이머는 취소됐으므로 시간이 지나도 다시 보내지 않는다.
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent.batches).toHaveLength(1);
  });

  it("보내는 중에 다시 부르면 첫 전송과 그사이 쌓인 기록까지 모두 보낸 뒤에 끝난다", async () => {
    sent.hold = true;
    track("word_viewed", { n: 1 });
    const first = flushEvents();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.gates).toHaveLength(1); // 첫 전송이 서버 응답을 기다리는 중

    track("word_viewed", { n: 2 });
    let secondDone = false;
    const second = flushEvents().then(() => {
      secondDone = true;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(secondDone).toBe(false); // 예전에는 여기서 바로 돌아왔다

    sent.gates.shift()!(); // 첫 전송 완료
    await vi.advanceTimersByTimeAsync(0);
    expect(secondDone).toBe(false); // 뒤에 쌓인 기록 전송이 남았다
    expect(sent.gates).toHaveLength(1);
    sent.gates.shift()!();
    await Promise.all([first, second]);
    expect(secondDone).toBe(true);
    expect(ids(sent.batches)).toEqual([1, 2]);
    expect(pendingEvents()).toBe(0);
  });

  it("보내기가 실패해도 거부하지 않고 돌아오며, 기록은 남겨 4초 뒤 다시 보낸다", async () => {
    track("word_viewed", { n: 1 });
    sent.failNext = new Error("network");
    await expect(flushEvents()).resolves.toBeUndefined();
    expect(pendingEvents()).toBe(1);
    expect(sent.batches).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(4000);
    expect(ids(sent.batches)).toEqual([1]);
  });

  it("연결이 끊겼으면(401) 거부하지 않고 기록을 버린다", async () => {
    track("word_viewed", { n: 1 });
    sent.failNext = new PreviewApiError(401, "not_connected");
    await expect(flushEvents()).resolves.toBeUndefined();
    expect(pendingEvents()).toBe(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(sent.batches).toHaveLength(0);
  });

  it("keepalive면 앞선 전송이 끝나기를 기다리지 않고 남은 기록을 바로 보낸다", async () => {
    sent.hold = true;
    track("word_viewed", { n: 1 });
    void flushEvents();
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.gates).toHaveLength(1); // 첫 전송이 응답을 기다리는 중

    sent.hold = false;
    track("word_viewed", { n: 2 });
    await flushEvents(true); // 화면을 떠날 때
    expect(ids(sent.batches)).toEqual([2]);
    expect(pendingEvents()).toBe(0);

    sent.gates.shift()!();
    await vi.advanceTimersByTimeAsync(0);
    expect(ids(sent.batches)).toEqual([2, 1]);
  });

  it("50개가 넘게 쌓였으면 나눠서 모두 보낸다", async () => {
    for (let n = 1; n <= 120; n += 1) track("word_viewed", { n });
    await flushEvents();
    expect(sent.batches.map((batch) => batch.length)).toEqual([50, 50, 20]);
    expect(pendingEvents()).toBe(0);
  });
});
