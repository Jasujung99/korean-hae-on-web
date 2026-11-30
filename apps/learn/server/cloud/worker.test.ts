import { afterEach, describe, expect, it, vi } from "vitest";
import type { CloudEnv } from "./worker.ts";

const SECRET = "test-session-secret-0123456789abcdef-0123456789";

function env(): CloudEnv {
  return {
    ASSETS: { fetch: async () => new Response("asset") },
    AUDIO: { get: async () => null, put: async () => null },
    LEARN_APP_ORIGIN: "https://sori.example.test",
    LEARN_DB_URL: "https://example.supabase.co",
    LEARN_DB_SECRET_KEY: "secret",
    LEARN_DB_PUBLISHABLE_KEY: "publishable",
    LEARN_SESSION_SECRET: SECRET,
  };
}

function login(ip: string | null, forwarded?: string) {
  const headers = new Headers({
    origin: "https://sori.example.test",
    "content-type": "application/json",
  });
  if (ip) headers.set("cf-connecting-ip", ip);
  if (forwarded) headers.set("x-forwarded-for", forwarded);
  return new Request("https://sori.example.test/api/teacher/login", {
    method: "POST",
    headers,
    body: JSON.stringify({ email: "teacher@example.test", password: "wrong-password" }),
  });
}

async function loadWorker() {
  vi.resetModules();
  return import("./worker.ts");
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("cloud worker attempt limits", () => {
  it("keeps the login limiter across requests in one isolate and prefers CF-Connecting-IP", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 400 })));
    const { default: worker } = await loadWorker();
    const cloud = env();
    for (let count = 0; count < 10; count += 1) {
      const response = await worker.fetch(login("203.0.113.5", `9.9.9.${count}`), cloud);
      expect(response.status).toBe(401);
    }
    const blocked = await worker.fetch(login("203.0.113.5", "8.8.8.8"), cloud);
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "too_many_attempts" });
    expect((await worker.fetch(login("203.0.113.6", "8.8.8.8"), cloud)).status).toBe(401);

    for (let count = 0; count < 10; count += 1) {
      expect((await worker.fetch(login(null, "198.51.100.7, 9.9.9.9"), cloud)).status).toBe(401);
    }
    expect((await worker.fetch(login(null, "198.51.100.7, 1.1.1.1"), cloud)).status).toBe(429);
    expect((await worker.fetch(login(null, "198.51.100.8"), cloud)).status).toBe(401);
  });

  it("clears a failed app build so the next request can try again", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 400 })));
    const { default: worker } = await loadWorker();
    const broken = { ...env(), LEARN_DB_URL: "http://insecure.example" };
    expect((await worker.fetch(login("203.0.113.9"), broken)).status).toBe(500);
    expect((await worker.fetch(login("203.0.113.9"), env())).status).toBe(401);
  });

  it("does not make later requests wait for an audio list read that an earlier request started", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 400 })));
    const { default: worker } = await loadWorker();
    // 첫 요청이 R2를 읽다가 끊긴 상황: 그 읽기는 끝나지 않는다. Workers에서는 다른 요청의 I/O를 기다리면 안 된다.
    const stuck: CloudEnv = { ...env(), AUDIO: { get: () => new Promise<never>(() => {}), put: async () => null } };
    void worker.fetch(login("203.0.113.20"), stuck);
    const second = await Promise.race([
      worker.fetch(login("203.0.113.21"), env()).then((response) => response.status),
      new Promise<string>((resolve) => setTimeout(() => resolve("hung"), 500)),
    ]);
    expect(second).toBe(401);
  });
});
