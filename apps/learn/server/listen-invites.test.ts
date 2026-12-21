import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { DbError } from "./accounts/supabase-repo.ts";
import {
  createListenInviteRoutes,
  createMemoryListenInviteRepo,
  createSupabaseListenInviteRepo,
  LISTEN_ACTIVE_MAX,
  listenDay,
  listenMonth,
  listenTokenHash,
  type ListenInviteRepo,
  type ListenInvitesView,
  type ListenLearner,
} from "./listen-invites.ts";

const TEACHER = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const MINJI = "33333333-3333-4333-8333-333333333333";
const BORIS = "44444444-4444-4444-8444-444444444444";
const OTHERS_PERSON = "55555555-5555-4555-8555-555555555555";

type Person = ListenLearner & { teacherId: string };

function people(extra: Record<string, Person> = {}): Map<string, Person> {
  return new Map(
    Object.entries({
      [MINJI]: { teacherId: TEACHER, nickname: "민지", status: "active" },
      [BORIS]: { teacherId: TEACHER, nickname: "보리스", status: "archived" },
      [OTHERS_PERSON]: { teacherId: OTHER, nickname: "남의 사람", status: "active" },
      ...extra,
    }),
  );
}

function mount(
  repo: ListenInviteRepo | null,
  options: { listenOrigin?: string | null; teacherId?: string; people?: Map<string, Person> } = {},
) {
  const listenOrigin = options.listenOrigin === undefined ? "https://listen.example.test" : options.listenOrigin;
  const teacherId = options.teacherId ?? TEACHER;
  const known = options.people ?? people();
  const app = new Hono<{ Variables: { teacherId: string } }>();
  app.use("*", async (c, next) => {
    c.set("teacherId", teacherId);
    await next();
  });
  app.route(
    "/",
    createListenInviteRoutes({
      repo,
      listenOrigin,
      now: () => new Date("2026-12-17T03:00:00Z"),
      learnerOf: async (teacher, learnerId) => {
        const person = known.get(learnerId);
        return person && person.teacherId === teacher ? { nickname: person.nickname, status: person.status } : null;
      },
    }),
  );
  const post = (path: string, body: unknown = {}) =>
    app.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return { app, post };
}

async function json<T>(response: Response | Promise<Response>): Promise<T> {
  return (await (await response).json()) as T;
}

describe("listen invite token hash", () => {
  it("matches the listen app (apps/listen/server/app.test.ts)", () => {
    expect(listenTokenHash("A".repeat(43))).toBe("24738ab819d452df8747bebb1bb5b8461a44b879d386b9d3752686491015ab78");
  });

  it("counts months in Korean time", () => {
    expect(listenMonth(new Date("2026-12-31T15:00:00Z"))).toBe("2027-01");
  });

  it("counts days in US Pacific time like the listen app", () => {
    expect(listenDay(new Date("2026-12-21T07:59:00Z"))).toBe("2026-12-20");
    expect(listenDay(new Date("2026-12-21T08:00:00Z"))).toBe("2026-12-21");
  });
});

describe("listen invite routes (one link per person)", () => {
  it("opens a link for the teacher's person, shown once and stored only as a hash", async () => {
    const repo = createMemoryListenInviteRepo();
    const { app, post } = mount(repo);
    const created = await post("/", { learnerId: MINJI });
    expect(created.status).toBe(201);
    const { id, url } = (await created.json()) as { id: string; url: string };
    const token = url.match(/^https:\/\/listen\.example\.test\/#k=([A-Za-z0-9_-]{43})$/)?.[1];
    expect(token).toBeTruthy();
    expect(repo.tokenHashOf(id)).toBe(listenTokenHash(token!));
    const list = await json<ListenInvitesView>(app.request("/"));
    expect(list.enabled && list.invites).toEqual([
      expect.objectContaining({ id, learnerId: MINJI, label: "민지", status: "active", dailyRequests: 10, monthlyChars: 10_000, usedToday: 0, usedChars: 0 }),
    ]);
    expect(list.enabled && list.totals).toMatchObject({ dailyRequests: 90, monthlyChars: 100_000, assignedDaily: 10, assignedMonthly: 10_000 });
    expect(JSON.stringify(list)).not.toContain(token!);
  });

  it("keeps one link per person and reopens a cut link as the same row with a new token", async () => {
    const repo = createMemoryListenInviteRepo();
    const { app, post } = mount(repo);
    const { id } = await json<{ id: string }>(post("/", { learnerId: MINJI }));
    const again = await post("/", { learnerId: MINJI });
    expect(again.status).toBe(409);
    expect(await again.json()).toEqual({ error: "already_open" });

    repo.setUsed(id, 3_240);
    const before = repo.tokenHashOf(id);
    expect((await post(`/${id}/revoke`)).status).toBe(200);
    const reopened = await post("/", { learnerId: MINJI });
    expect(reopened.status).toBe(200);
    const body = (await reopened.json()) as { id: string; url: string };
    expect(body.id).toBe(id);
    expect(repo.tokenHashOf(id)).not.toBe(before);
    expect(repo.tokenHashOf(id)).toBe(listenTokenHash(body.url.split("#k=")[1]!));
    expect(repo.epochOf(id)).toBe(2);
    // 끊었다 다시 열어도 그달 쓴 양은 이어진다(같은 링크 행).
    const list = await json<ListenInvitesView>(app.request("/"));
    expect(list.enabled && list.invites).toEqual([expect.objectContaining({ id, status: "active", usedChars: 3_240 })]);
  });

  it("shares the totals: sums may stay under but never go over, and cutting a link gives its share back", async () => {
    const repo = createMemoryListenInviteRepo();
    const NATALIA = "99999999-9999-4999-8999-999999999999";
    const { post } = mount(repo, { people: people({ [NATALIA]: { teacherId: TEACHER, nickname: "나탈리아", status: "active" } }) });
    const { id } = await json<{ id: string }>(post("/", { learnerId: MINJI, dailyRequests: 50, monthlyChars: 60_000 }));
    const over = await post("/", { learnerId: NATALIA, dailyRequests: 41, monthlyChars: 100 });
    expect(over.status).toBe(409);
    expect(await over.json()).toEqual({ error: "over_total" });
    const second = await json<{ id: string }>(post("/", { learnerId: NATALIA, dailyRequests: 5, monthlyChars: 5_000 }));

    expect((await post(`/${id}/quota`, { dailyRequests: 85, monthlyChars: 95_000 })).status).toBe(200);
    expect((await post(`/${id}/quota`, { dailyRequests: 86, monthlyChars: 95_000 })).status).toBe(409);
    expect((await post(`/${id}/quota`, { dailyRequests: 0, monthlyChars: 0 })).status).toBe(200);
    expect((await post(`/${second.id}/quota`, { dailyRequests: 90, monthlyChars: 100_000 })).status).toBe(200);

    await post(`/${second.id}/revoke`);
    expect((await post(`/${second.id}/quota`, { dailyRequests: 1, monthlyChars: 1 })).status).toBe(404);
    expect((await post(`/${id}/quota`, { dailyRequests: 90, monthlyChars: 100_000 })).status).toBe(200);
    // 남은 몫이 없으면 새 링크는 0으로 열린다.
    expect((await post("/", { learnerId: NATALIA })).status).toBe(200);
    expect((await repo.list(TEACHER, "", "")).find((row) => row.id === second.id)).toMatchObject({ dailyRequests: 0, monthlyChars: 0 });
  });

  it("lets an over-assigned link keep or lower its share, but not raise it", async () => {
    const repo = createMemoryListenInviteRepo({ dailyRequests: 90, monthlyChars: 100_000 });
    const quota = { dailyRequests: 45, monthlyChars: 60_000 };
    const mine = await repo.create(TEACHER, MINJI, "민지", "a", quota);
    await repo.create(OTHER, OTHERS_PERSON, "남의 사람", "b", quota);
    const { post } = mount(repo);
    expect((await post(`/${mine.id}/quota`, { dailyRequests: 40, monthlyChars: 60_000 })).status).toBe(200);
    expect((await post(`/${mine.id}/quota`, { dailyRequests: 40, monthlyChars: 60_001 })).status).toBe(409);
    expect((await post(`/${mine.id}/quota`, { dailyRequests: 40, monthlyChars: 30_000 })).status).toBe(200);
  });

  it("refuses broken shares and other teachers' links, and reports the database guard", async () => {
    const repo = createMemoryListenInviteRepo();
    const { post } = mount(repo);
    const { id } = await json<{ id: string }>(post("/", { learnerId: MINJI }));
    for (const body of [{}, { dailyRequests: 5 }, { dailyRequests: -1, monthlyChars: 5 }, { dailyRequests: 1.5, monthlyChars: 5 }, { dailyRequests: "5", monthlyChars: 5 }]) {
      expect((await post(`/${id}/quota`, body)).status).toBe(400);
    }
    expect((await mount(repo, { teacherId: OTHER }).post(`/${id}/quota`, { dailyRequests: 1, monthlyChars: 1 })).status).toBe(404);
    const racing: ListenInviteRepo = {
      ...repo,
      setQuota: async () => {
        throw new DbError(400, "LQ001");
      },
    };
    const raced = await mount(racing).post(`/${id}/quota`, { dailyRequests: 1, monthlyChars: 1 });
    expect(raced.status).toBe(409);
    expect(await raced.json()).toEqual({ error: "over_total" });
  });

  it("refuses people who are missing, someone else's, or ended", async () => {
    const { post } = mount(createMemoryListenInviteRepo());
    expect((await post("/", {})).status).toBe(400);
    expect((await post("/", { learnerId: 7 })).status).toBe(400);
    expect((await post("/", { learnerId: "66666666-6666-4666-8666-666666666666" })).status).toBe(404);
    expect((await post("/", { learnerId: OTHERS_PERSON })).status).toBe(404);
    const archived = await post("/", { learnerId: BORIS });
    expect(archived.status).toBe(409);
    expect(await archived.json()).toEqual({ error: "learner_archived" });
  });

  it("rotates and revokes only the teacher's own active links", async () => {
    const repo = createMemoryListenInviteRepo();
    const mine = mount(repo);
    const { id } = await json<{ id: string }>(mine.post("/", { learnerId: MINJI }));
    const before = repo.tokenHashOf(id);
    const rotated = await mine.post(`/${id}/rotate`);
    expect(rotated.status).toBe(200);
    expect(await rotated.json()).toEqual({ id, url: expect.stringMatching(/#k=[A-Za-z0-9_-]{43}$/) });
    expect(repo.tokenHashOf(id)).not.toBe(before);

    const other = mount(repo, { teacherId: OTHER });
    expect((await other.post(`/${id}/rotate`)).status).toBe(404);
    expect((await other.post(`/${id}/revoke`)).status).toBe(404);

    expect((await mine.post(`/${id}/revoke`)).status).toBe(200);
    expect((await mine.post(`/${id}/rotate`)).status).toBe(404);
    expect((await mine.post(`/${id}/revoke`)).status).toBe(404);
  });

  it("stops at the open-link cap, also when reopening", async () => {
    const extra: Record<string, Person> = {};
    const ids = Array.from({ length: LISTEN_ACTIVE_MAX + 1 }, (_, index) => `77777777-7777-4777-8777-${String(index).padStart(12, "0")}`);
    for (const [index, id] of ids.entries()) extra[id] = { teacherId: TEACHER, nickname: `사람 ${index}`, status: "active" };
    const repo = createMemoryListenInviteRepo();
    const { post } = mount(repo, { people: people(extra) });
    const first = await json<{ id: string }>(post("/", { learnerId: MINJI }));
    expect((await post(`/${first.id}/revoke`)).status).toBe(200);
    for (const id of ids.slice(0, LISTEN_ACTIVE_MAX)) expect((await post("/", { learnerId: id })).status).toBe(201);
    const over = await post("/", { learnerId: ids[LISTEN_ACTIVE_MAX] });
    expect(over.status).toBe(409);
    expect(await over.json()).toEqual({ error: "too_many_invites" });
    expect((await post("/", { learnerId: MINJI })).status).toBe(409);
  });

  it("answers 'already open' when another tab made the person's link first", async () => {
    const memory = createMemoryListenInviteRepo();
    const racing: ListenInviteRepo = {
      ...memory,
      forLearner: async () => null,
      create: async () => {
        throw new DbError(409, "23505");
      },
    };
    const response = await mount(racing).post("/", { learnerId: MINJI });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "already_open" });
  });

  it("forgets a person's link when the memory store emulates the delete cascade", async () => {
    const repo = createMemoryListenInviteRepo();
    const { app, post } = mount(repo);
    await post("/", { learnerId: MINJI });
    await repo.forgetLearner!(MINJI);
    const list = await json<ListenInvitesView>(app.request("/"));
    expect(list.enabled && list.invites).toEqual([]);
  });

  it("turns itself off without the listen address or before the tables and columns exist", async () => {
    const noOrigin = mount(createMemoryListenInviteRepo(), { listenOrigin: null });
    expect(await json(noOrigin.app.request("/"))).toEqual({ enabled: false, reason: "no_origin" });
    expect((await noOrigin.post("/", { learnerId: MINJI })).status).toBe(409);

    for (const code of ["PGRST205", "42P01", "42703"]) {
      const missing: ListenInviteRepo = {
        ...createMemoryListenInviteRepo(),
        list: async () => {
          throw new DbError(code === "42703" ? 400 : 404, code);
        },
      };
      expect(await json(mount(missing).app.request("/"))).toEqual({ enabled: false, reason: "not_ready" });
    }
  });
});

describe("supabase listen invite repo", () => {
  it("writes the person on create, looks links up by person, and reopens only cut links", async () => {
    const calls: Array<{ method: string; url: string; body: Record<string, unknown> | null }> = [];
    const replies: unknown[][] = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ method: String(init.method), url, body: init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null });
      return new Response(JSON.stringify(replies.shift() ?? []), { status: 200 });
    }) as unknown as typeof fetch;
    const repo = createSupabaseListenInviteRepo({ url: "https://db.example.test", secretKey: "test" }, fetcher);
    const hash = "a".repeat(64);

    replies.push([{ id: "88888888-8888-4888-8888-888888888888", learner_id: MINJI, label: "민지", status: "active", monthly_chars: 12_000 }]);
    const created = await repo.create(TEACHER, MINJI, "민지", hash, { dailyRequests: 7, monthlyChars: 12_000 });
    expect(created).toMatchObject({ learnerId: MINJI, label: "민지", status: "active" });
    expect(calls.at(-1)?.body).toEqual({ label: "민지", token_hash: hash, daily_requests: 7, monthly_chars: 12_000, created_by: TEACHER, learner_id: MINJI });

    replies.push([{ id: "88888888-8888-4888-8888-888888888888", status: "revoked" }]);
    expect(await repo.forLearner(TEACHER, MINJI)).toEqual({ id: "88888888-8888-4888-8888-888888888888", status: "revoked" });
    expect(calls.at(-1)?.url).toContain(`learner_id=eq.${MINJI}&created_by=eq.${TEACHER}`);
    expect(await repo.forLearner(TEACHER, "not-a-uuid")).toBeNull();

    replies.push([{ epoch: 3 }], [{ id: "88888888-8888-4888-8888-888888888888" }]);
    const quota = { dailyRequests: 5, monthlyChars: 5_000 };
    expect(await repo.reopen(TEACHER, "88888888-8888-4888-8888-888888888888", hash, quota)).toBe(true);
    expect(calls.at(-2)?.url).toContain("status=eq.revoked");
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { token_hash: hash, epoch: 4, status: "active", revoked_at: null, daily_requests: 5, monthly_chars: 5_000 } });
    expect(calls.at(-1)?.url).toContain("status=eq.revoked&epoch=eq.3");

    replies.push([]);
    expect(await repo.reopen(TEACHER, "88888888-8888-4888-8888-888888888888", hash, quota)).toBe(false);

    replies.push([{ id: "88888888-8888-4888-8888-888888888888" }]);
    expect(await repo.setQuota(TEACHER, "88888888-8888-4888-8888-888888888888", quota)).toBe(true);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { daily_requests: 5, monthly_chars: 5_000 } });
    expect(calls.at(-1)?.url).toContain(`created_by=eq.${TEACHER}&status=eq.active`);
  });
});
