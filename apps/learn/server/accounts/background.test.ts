import { describe, expect, it, vi } from "vitest";
import { createFixtureAudio } from "../preview/audio.ts";
import { DEVICE_COOKIE } from "./routes.ts";
import { createTestAccounts } from "./test-kit.ts";

// 기기 최근 접속 시각 갱신(#35): 워커에서는 응답이 나간 뒤에도 끝나도록 waitUntil에 올린다.
function fakeExecutionContext() {
  const registered: Array<Promise<unknown>> = [];
  return {
    registered,
    ctx: {
      waitUntil: (promise: Promise<unknown>) => {
        registered.push(promise);
      },
      passThroughOnException: () => {},
      props: {},
    },
  };
}

async function connected() {
  const kit = await createTestAccounts({ audio: createFixtureAudio({}) });
  const learner = await kit.addConnectedLearner("마리아");
  return { kit, headers: { cookie: `${DEVICE_COOKIE}=${learner.cookie}` } };
}

describe("GET /api/me 기기 최근 접속 시각", () => {
  it("executionCtx가 있으면 touchDeviceSession 프로미스를 waitUntil에 올린다", async () => {
    const { kit, headers } = await connected();
    let touched = 0;
    let finish: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.spyOn(kit.repo, "touchDeviceSession").mockImplementation(() => {
      touched += 1;
      return pending;
    });
    const { ctx, registered } = fakeExecutionContext();

    const response = await kit.app.request("/api/me", { headers }, undefined, ctx);
    // 학습자 화면은 갱신이 끝나길 기다리지 않는다: 갱신이 안 끝났어도 응답은 나왔다.
    expect(response.status).toBe(200);
    expect(touched).toBe(1);
    expect(registered).toHaveLength(1);
    finish();
    await expect(registered[0]).resolves.toBeUndefined();
  });

  it("갱신이 실패해도 응답은 그대로 200이고, waitUntil에 올린 프로미스도 거부되지 않는다", async () => {
    const { kit, headers } = await connected();
    vi.spyOn(kit.repo, "touchDeviceSession").mockRejectedValue(new Error("db down"));
    const { ctx, registered } = fakeExecutionContext();

    const response = await kit.app.request("/api/me", { headers }, undefined, ctx);
    expect(response.status).toBe(200);
    expect(registered).toHaveLength(1);
    await expect(registered[0]).resolves.toBeUndefined();
  });

  it("executionCtx가 없어도(로컬 Node·시험) 200으로 응답하고 갱신은 예전처럼 띄워 둔다", async () => {
    const { kit, headers } = await connected();
    const touch = vi.spyOn(kit.repo, "touchDeviceSession").mockRejectedValue(new Error("db down"));

    const response = await kit.app.request("/api/me", { headers });
    expect(response.status).toBe(200);
    expect(touch).toHaveBeenCalledTimes(1);
  });

  it("연결되지 않은 요청은 401이고 갱신도 등록하지 않는다", async () => {
    const { kit } = await connected();
    const touch = vi.spyOn(kit.repo, "touchDeviceSession");
    const { ctx, registered } = fakeExecutionContext();
    const response = await kit.app.request("/api/me", {}, undefined, ctx);
    expect(response.status).toBe(401);
    expect(touch).not.toHaveBeenCalled();
    expect(registered).toHaveLength(0);
  });
});
