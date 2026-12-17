import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { DbError } from "./accounts/supabase-repo.ts";
import {
  createListenInviteRoutes,
  createMemoryListenInviteRepo,
  LISTEN_ACTIVE_MAX,
  listenMonth,
  listenTokenHash,
  type ListenInviteRepo,
  type ListenInvitesView,
} from "./listen-invites.ts";

const TEACHER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";

function mount(repo: ListenInviteRepo | null, listenOrigin: string | null = "https://listen.example.test", teacherId = TEACHER) {
  const app = new Hono<{ Variables: { teacherId: string } }>();
  app.use("*", async (c, next) => {
    c.set("teacherId", teacherId);
    await next();
  });
  app.route("/", createListenInviteRoutes({ repo, listenOrigin, now: () => new Date("2026-12-17T03:00:00Z") }));
  const post = (path: string, body: unknown = {}) =>
    app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { app, post };
}

describe("listen invite token hash", () => {
  it("matches the listen app (apps/listen/server/app.test.ts)", () => {
    expect(listenTokenHash("A".repeat(43))).toBe("24738ab819d452df8747bebb1bb5b8461a44b879d386b9d3752686491015ab78");
  });

  it("counts months in Korean time", () => {
    expect(listenMonth(new Date("2026-12-31T15:00:00Z"))).toBe("2027-01");
  });
});

describe("listen invite routes", () => {
  it("creates a link that is shown once and stored only as a hash", async () => {
    const repo = createMemoryListenInviteRepo();
    const { app, post } = mount(repo);
    const created = await post("/", { label: "  민지  " });
    expect(created.status).toBe(201);
    const { invite, url } = (await created.json()) as { invite: { id: string; label: string; monthlyChars: number }; url: string };
    expect(invite.label).toBe("민지");
    expect(invite.monthlyChars).toBe(12_000);
    const token = url.match(/^https:\/\/listen\.example\.test\/#k=([A-Za-z0-9_-]{43})$/)?.[1];
    expect(token).toBeTruthy();
    expect(repo.tokenHashOf(invite.id)).toBe(listenTokenHash(token!));
    const list = (await (await app.request("/")).json()) as ListenInvitesView;
    expect(list.enabled && list.invites.map((row) => row.id)).toEqual([invite.id]);
    expect(JSON.stringify(list)).not.toContain(token!);
  });

  it("rotates and revokes only the teacher's own active links", async () => {
    const repo = createMemoryListenInviteRepo();
    const mine = mount(repo);
    const { invite } = (await (await mine.post("/", { label: "민지" })).json()) as { invite: { id: string } };
    const before = repo.tokenHashOf(invite.id);
    const rotated = await mine.post(`/${invite.id}/rotate`);
    expect(rotated.status).toBe(200);
    expect(repo.tokenHashOf(invite.id)).not.toBe(before);

    const other = mount(repo, "https://listen.example.test", OTHER);
    expect((await other.post(`/${invite.id}/rotate`)).status).toBe(404);
    expect((await other.post(`/${invite.id}/revoke`)).status).toBe(404);

    expect((await mine.post(`/${invite.id}/revoke`)).status).toBe(200);
    expect((await mine.post(`/${invite.id}/rotate`)).status).toBe(404);
  });

  it("stops at the open-link cap and lists open links first", async () => {
    const repo = createMemoryListenInviteRepo();
    const { app, post } = mount(repo);
    const first = (await (await post("/", { label: "처음" })).json()) as { invite: { id: string } };
    expect((await post(`/${first.invite.id}/revoke`)).status).toBe(200);
    for (let index = 0; index < LISTEN_ACTIVE_MAX; index += 1) expect((await post("/", { label: `학습자 ${index}` })).status).toBe(201);
    const over = await post("/", { label: "하나 더" });
    expect(over.status).toBe(409);
    expect(((await over.json()) as { error: string }).error).toBe("too_many_invites");
    const list = (await (await app.request("/")).json()) as ListenInvitesView;
    expect(list.enabled && list.invites.at(-1)?.id).toBe(first.invite.id);
    expect(list.enabled && list.invites[0]?.status).toBe("active");
  });

  it("refuses empty or long names", async () => {
    const { post } = mount(createMemoryListenInviteRepo());
    expect((await post("/", { label: " " })).status).toBe(400);
    expect((await post("/", { label: "가".repeat(41) })).status).toBe(400);
  });

  it("turns itself off without the listen address or before the tables exist", async () => {
    const noOrigin = mount(createMemoryListenInviteRepo(), null);
    expect(await (await noOrigin.app.request("/")).json()).toEqual({ enabled: false, reason: "no_origin" });
    expect((await noOrigin.post("/", { label: "민지" })).status).toBe(409);

    const missing: ListenInviteRepo = {
      list: async () => {
        throw new DbError(404, "PGRST205");
      },
      create: async () => {
        throw new Error("unused");
      },
      rotate: async () => false,
      revoke: async () => false,
    };
    expect(await (await mount(missing).app.request("/")).json()).toEqual({ enabled: false, reason: "not_ready" });
  });
});
