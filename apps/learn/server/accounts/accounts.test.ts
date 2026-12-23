import { describe, expect, it } from "vitest";
import { PRACTICE_ITEMS } from "../../content/practice.ts";
import { createFixtureAudio } from "../preview/audio.ts";
import type { SessionView } from "../preview/contract.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseDictLanguages } from "./repo.ts";
import { DEVICE_COOKIE } from "./routes.ts";
import { createSupabaseRepo } from "./supabase-repo.ts";
import { cookieFrom, createTestAccounts, TEST_ORIGIN, type TestApp } from "./test-kit.ts";

const wav = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]);
const audio = () => createFixtureAudio(Object.fromEntries(PRACTICE_ITEMS.map((item) => [item.audioId, wav])));

async function kit(now?: () => Date) {
  return createTestAccounts({ audio: audio(), now });
}

async function json<T>(response: Response | Promise<Response>): Promise<T> {
  return (await (await response).json()) as T;
}

describe("personal invitations", () => {
  it("does not connect anything when an invitation is inspected", async () => {
    const k = await kit();
    const id = await k.addLearner("알렉세이");
    const token = await k.invite(id);
    for (let round = 0; round < 3; round += 1) {
      const view = await json<{ status: string; nickname: string }>(k.postJson(k.client(null), "/api/invitations/inspect", { token }));
      expect(view).toMatchObject({ status: "ok", nickname: "알렉세이", connected: false });
    }
    const list = await json<{ learners: Array<{ invite: { status: string }; devices: unknown[] }> }>(k.teacher.request("/api/teacher/learners"));
    expect(list.learners[0]).toMatchObject({ invite: { status: "open" }, devices: [] });
    // 초대 페이지 자체는 화면 주소일 뿐 API가 아니다.
    expect((await k.client(null).request(`/api/join?token=${token}`)).status).toBe(404);
  });

  it("connects several devices with one link, and replays the same answer when the same click is retried", async () => {
    const k = await kit();
    const id = await k.addLearner("마리아");
    const token = await k.invite(id);
    const claimKey = crypto.randomUUID();
    const first = await k.claim(token, claimKey);
    expect(first.response.status).toBe(200);
    expect(first.response.headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(first.response.headers.get("set-cookie")).toMatch(/SameSite=Lax/i);
    const me = await json<{ learner: { id: string; nickname: string } }>(first.app.request("/api/me"));
    expect(me.learner).toEqual({ id, nickname: "마리아" });

    const retry = await k.claim(token, claimKey);
    expect(retry.response.status).toBe(200);
    expect(retry.cookie).toBe(first.cookie);

    const second = await k.claim(token, crypto.randomUUID());
    expect(second.response.status).toBe(200);
    expect(second.cookie).not.toBe(first.cookie);
    expect((await first.app.request("/api/me")).status).toBe(200);
    expect(await json(second.app.request("/api/me"))).toMatchObject({ learner: { id } });

    // 이미 연결된 기기에서는 연결됐다고, 새 기기에서는 아니라고 알려 준다.
    const inspect = (app: TestApp) => json(k.postJson(app, "/api/invitations/inspect", { token }));
    expect(await inspect(second.app)).toEqual({ status: "ok", nickname: "마리아", dictLanguages: ["ru"], connected: true });
    expect(await inspect(k.client(null))).toMatchObject({ status: "ok", connected: false });
    const other = await k.addConnectedLearner("다른 사람");
    expect(await inspect(other.app)).toMatchObject({ status: "ok", nickname: "마리아", connected: false });
  });

  it("does not pile up connections when one browser opens the same link again", async () => {
    const k = await kit();
    const id = await k.addLearner("다시 열기");
    const token = await k.invite(id);
    const first = await k.claim(token);
    const again = await k.claim(token, crypto.randomUUID(), first.app);
    expect((await first.app.request("/api/me")).status).toBe(401);
    expect((await again.app.request("/api/me")).status).toBe(200);
    const list = await json<{ learners: Array<{ devices: unknown[] }> }>(k.teacher.request("/api/teacher/learners"));
    expect(list.learners[0]?.devices).toHaveLength(1);
  });

  it("keeps a device for 180 days, after which the same link connects it again", async () => {
    let clock = Date.parse("2026-12-23T00:00:00.000Z");
    const day = 24 * 60 * 60_000;
    const k = await kit(() => new Date(clock));
    const token = await k.invite(await k.addLearner("오래"));
    const device = await k.claim(token);
    expect(device.response.headers.get("set-cookie")).toMatch(/Max-Age=15552000/);
    clock += 179 * day;
    expect((await device.app.request("/api/me")).status).toBe(200);
    clock += 2 * day;
    expect((await device.app.request("/api/me")).status).toBe(401);
    expect((await k.claim(token)).response.status).toBe(200);
  });

  it("lists the learner's live devices, latest first, and marks those idle for over 30 days", async () => {
    let clock = Date.parse("2026-12-23T00:00:00.000Z");
    const day = 24 * 60 * 60_000;
    const at = (days: number) => new Date(Date.parse("2026-12-23T00:00:00.000Z") + days * day).toISOString();
    const k = await kit(() => new Date(clock));
    const token = await k.invite(await k.addLearner("기기 목록"));
    const connect = (userAgent: string) =>
      k.client(null).request("/api/invitations/claim", {
        method: "POST",
        headers: { "content-type": "application/json", origin: TEST_ORIGIN, "user-agent": userAgent },
        body: JSON.stringify({ token, claimKey: crypto.randomUUID() }),
      });
    const devices = async () => {
      const teacher = await k.loginAs("teacher@example.test", "correct horse");
      return (await json<{ learners: Array<{ devices: unknown[] }> }>(teacher.request("/api/teacher/learners"))).learners[0]?.devices;
    };
    const phone = await connect("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1");
    clock += day;
    expect((await connect("Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0")).status).toBe(200);
    clock += 19 * day;
    expect((await k.client(`${DEVICE_COOKIE}=${cookieFrom(phone, DEVICE_COOKIE)}`).request("/api/me")).status).toBe(200);
    clock += 20 * day;
    expect(await devices()).toEqual([
      { label: "iPhone · Safari", connectedAt: at(0), lastOpenedAt: at(20), recent: true },
      { label: "Windows · Edge", connectedAt: at(1), lastOpenedAt: at(1), recent: false },
    ]);
    // 180일이 지나 연결이 끝난 기기는 빠진다.
    clock = Date.parse(at(180.5));
    expect(await devices()).toEqual([expect.objectContaining({ label: "Windows · Edge" })]);
  });

  it("does not bring an old 72-hour link back to life", async () => {
    const k = await kit();
    const id = await k.addLearner("옛 링크");
    const token = await k.invite(id);
    const [row] = await k.repo.invitations([id]);
    row!.consumedAt = "2026-11-18T01:00:00.000Z";
    row!.expiresAt = "2026-11-21T00:00:00.000Z";
    const late = await k.claim(token);
    expect(late.response.status).toBe(410);
    expect(await late.response.json()).toMatchObject({ status: "expired" });
    expect(await json(k.postJson(k.client(null), "/api/invitations/inspect", { token }))).toEqual({
      status: "expired",
      nickname: null,
      dictLanguages: null,
      connected: false,
    });
  });

  it("keeps a used 72-hour link single-use even before its 72 hours pass", async () => {
    const k = await kit();
    const id = await k.addLearner("사흘 안");
    const token = await k.invite(id);
    const [row] = await k.repo.invitations([id]);
    row!.expiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
    const key = crypto.randomUUID();
    const first = await k.claim(token, key);
    expect(first.response.status).toBe(200);
    // 같은 누름의 재시도는 되고, 다른 기기는 안 된다. 이미 연결된 기기는 그대로다.
    expect((await k.claim(token, key)).cookie).toBe(first.cookie);
    expect(await (await k.claim(token)).response.json()).toMatchObject({ status: "expired" });
    expect(await json(k.postJson(k.client(null), "/api/invitations/inspect", { token }))).toMatchObject({ status: "expired" });
    expect((await first.app.request("/api/me")).status).toBe(200);
    const list = await json<{ learners: unknown[] }>(k.teacher.request("/api/teacher/learners"));
    expect(list.learners[0]).toMatchObject({ devices: [{ recent: true }], invite: { status: "expired" } });
  });

  it("keeps a link open for months, and rejects revoked and unknown invitations", async () => {
    let clock = Date.parse("2026-11-18T00:00:00.000Z");
    const k = await kit(() => new Date(clock));
    const id = await k.addLearner("기간");
    const old = await k.invite(id);
    clock += 300 * 24 * 60 * 60_000;
    expect((await k.claim(old)).response.status).toBe(200);
    // 교사 세션(12시간)은 끝났다.
    expect((await k.teacher.request("/api/teacher/learners")).status).toBe(401);
    const teacher = await k.loginAs("teacher@example.test", "correct horse");
    const issue = async () => {
      const body = await json<{ url: string }>(k.postJson(teacher, `/api/teacher/learners/${id}/invitations`, {}));
      return new URL(body.url).hash.replace("#token=", "");
    };

    const first = await issue();
    const second = await issue();
    const revoked = await k.claim(first);
    expect(await revoked.response.json()).toMatchObject({ status: "revoked" });
    expect((await k.claim(second)).response.status).toBe(200);

    const unknown = await k.claim("a".repeat(43));
    expect(await unknown.response.json()).toMatchObject({ status: "invalid" });
    expect((await k.postJson(k.client(null), "/api/invitations/claim", { token: "x", claimKey: "short" })).status).toBe(400);
  });

  it("cuts the old link and its devices when the teacher issues a new link, and keeps the history", async () => {
    const k = await kit();
    const id = await k.addLearner("이어하기");
    const oldLink = await k.invite(id);
    const phone = await k.claim(oldLink);
    const started = await json<{ session: SessionView }>(k.postJson(phone.app, "/api/learn/sessions", { itemKind: "pseudo" }));

    const laptop = await k.claim(await k.invite(id));
    const current = await json<{ session: SessionView | null }>(laptop.app.request("/api/learn/sessions/current"));
    expect(current.session?.sessionId).toBe(started.session.sessionId);
    // 이미 연 예전 링크로도, 예전 기기로도 다시 들어올 수 없다.
    expect((await phone.app.request("/api/me")).status).toBe(401);
    expect(await (await k.claim(oldLink)).response.json()).toMatchObject({ status: "revoked" });

    const list = await json<{ learners: Array<{ id: string; devices: unknown[]; invite: { status: string } }> }>(k.teacher.request("/api/teacher/learners"));
    expect(list.learners).toHaveLength(1);
    expect(list.learners[0]).toMatchObject({ id, devices: [{ recent: true }], invite: { status: "used" } });
  });

  it("keeps the working link and devices when a new link cannot be saved", async () => {
    const k = await kit();
    const a = await k.addConnectedLearner("실패");
    const create = k.repo.createInvitation;
    k.repo.createInvitation = async () => {
      throw new Error("db down");
    };
    expect((await k.postJson(k.teacher, `/api/teacher/learners/${a.id}/invitations`, {})).status).toBe(500);
    k.repo.createInvitation = create;
    expect((await a.app.request("/api/me")).status).toBe(200);
  });

  it("asks for the dictionary language at the first visit and keeps settings on the learner", async () => {
    const k = await kit();
    const id = await k.addLearner("사전", { dictLanguages: ["ru"] });
    const token = await k.invite(id);
    const response = await k.postJson(k.client(null), "/api/invitations/claim", { token, claimKey: crypto.randomUUID(), dictLanguages: ["en"] });
    const cookie = cookieFrom(response, DEVICE_COOKIE);
    const app = k.client(`${DEVICE_COOKIE}=${cookie}`);
    expect(await json(app.request("/api/me"))).toMatchObject({ settings: { dictLanguages: ["en"], style: "canvas" } });

    expect(await json(k.postJson(app, "/api/me/settings", { style: "proto" }))).toMatchObject({ settings: { style: "proto" } });
    const other = await k.claim(token);
    expect(await json(other.app.request("/api/me"))).toMatchObject({ settings: { dictLanguages: ["en"], style: "proto" } });
    expect((await k.postJson(app, "/api/me/settings", { dictLanguages: ["vi"] })).status).toBe(400);
  });
});

const BAD_DICT_LANGUAGES: unknown[] = [[], ["ru", "en", "es"], ["en", "en"], ["vi"], ["ru", "vi"], "en", null, [1]];

describe("dictionary languages (1~2)", () => {
  it("checks the list with one rule: array, 1~2, known languages, no duplicates", () => {
    expect(parseDictLanguages(["en"])).toEqual(["en"]);
    expect(parseDictLanguages(["fr", "ru"])).toEqual(["fr", "ru"]);
    for (const bad of BAD_DICT_LANGUAGES) expect(parseDictLanguages(bad)).toBeNull();
  });

  it("keeps the teacher's order through the list, the invitation and the learner settings", async () => {
    const k = await kit();
    const id = await k.addLearner("두 언어", { dictLanguages: ["en", "es"] });
    const list = await json<{ learners: Array<{ id: string; dictLanguages: string[]; summary: { languages: string } }> }>(
      k.teacher.request("/api/teacher/learners"),
    );
    expect(list.learners[0]).toMatchObject({ id, dictLanguages: ["en", "es"], summary: { languages: "모어 미기록 · 사전 English · Español" } });
    const token = await k.invite(id);
    const inspect = await json(k.postJson(k.client(null), "/api/invitations/inspect", { token }));
    expect(inspect).toEqual({ status: "ok", nickname: "두 언어", dictLanguages: ["en", "es"], connected: false });
    const claimed = await k.postJson(k.client(null), "/api/invitations/claim", { token, claimKey: crypto.randomUUID(), dictLanguages: ["en", "es"] });
    const app = k.client(`${DEVICE_COOKIE}=${cookieFrom(claimed, DEVICE_COOKIE)}`);
    expect(await json(app.request("/api/me"))).toMatchObject({ settings: { dictLanguages: ["en", "es"] } });
    expect(await json(k.postJson(app, "/api/me/settings", { dictLanguages: ["fr"] }))).toMatchObject({ settings: { dictLanguages: ["fr"] } });
    expect((await k.postJson(k.teacher, `/api/teacher/learners/${id}/settings`, { dictLanguages: ["ru", "fr"] })).status).toBe(200);
    expect(await json(app.request("/api/me"))).toMatchObject({ settings: { dictLanguages: ["ru", "fr"] } });
  });

  it("gives a new learner Russian when the teacher sends no language", async () => {
    const k = await kit();
    const response = await k.postJson(k.teacher, "/api/teacher/learners", { nickname: "기본" });
    expect(response.status).toBe(201);
    const list = await json<{ learners: Array<{ dictLanguages: string[] }> }>(k.teacher.request("/api/teacher/learners"));
    expect(list.learners[0]?.dictLanguages).toEqual(["ru"]);
  });

  it("refuses a wrong list with 400 everywhere it is received", async () => {
    const k = await kit();
    const learner = await k.addConnectedLearner("검사");
    const id = await k.addLearner("초대");
    const token = await k.invite(id);
    for (const bad of BAD_DICT_LANGUAGES) {
      expect((await k.postJson(learner.app, "/api/me/settings", { dictLanguages: bad })).status).toBe(400);
      expect((await k.postJson(k.teacher, "/api/teacher/learners", { nickname: "틀림", dictLanguages: bad })).status).toBe(400);
      expect((await k.postJson(k.teacher, `/api/teacher/learners/${learner.id}/settings`, { dictLanguages: bad })).status).toBe(400);
      const claim = await k.postJson(k.client(null), "/api/invitations/claim", { token, claimKey: crypto.randomUUID(), dictLanguages: bad });
      expect(claim.status).toBe(400);
    }
    // 틀린 값으로는 기기가 연결되지 않고, 학습자도 늘지 않는다.
    const list = await json<{ learners: Array<{ id: string; devices: unknown[]; dictLanguages: string[] }> }>(k.teacher.request("/api/teacher/learners"));
    expect(list.learners.find((row) => row.id === id)?.devices).toEqual([]);
    expect(list.learners.map((row) => row.dictLanguages)).toEqual([["ru"], ["ru"]]);
  });

  it("writes dict_language too only when the first language is ru or en, and reads only dict_languages", async () => {
    const sent: Array<{ method: string; body: Record<string, unknown> }> = [];
    const row = (body: Record<string, unknown>) => ({
      id: "00000000-0000-4000-8000-000000000001",
      teacher_id: "t",
      nickname: "가",
      created_at: "2026-12-05T00:00:00.000Z",
      dict_language: "en",
      dict_languages: body.dict_languages ?? ["es", "en"],
    });
    const fetcher = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      sent.push({ method: String(init.method), body });
      return new Response(JSON.stringify([row(body)]), { status: 200 });
    }) as unknown as typeof fetch;
    const repo = createSupabaseRepo({ url: "https://db.example.test", secretKey: "test" }, fetcher);
    const base = { teacherId: "t", nickname: "가", classLabel: null, homeLanguage: null, isTest: false, usesSori: true };

    expect((await repo.createLearner({ ...base, dictLanguages: ["es", "en"] })).dictLanguages).toEqual(["es", "en"]);
    expect(sent.at(-1)?.body).toMatchObject({ dict_languages: ["es", "en"] });
    expect(sent.at(-1)?.body).not.toHaveProperty("dict_language");

    await repo.createLearner({ ...base, dictLanguages: ["en", "fr"] });
    expect(sent.at(-1)?.body).toMatchObject({ dict_languages: ["en", "fr"], dict_language: "en" });

    await repo.updateLearner("00000000-0000-4000-8000-000000000001", { dictLanguages: ["ru"] });
    expect(sent.at(-1)?.body).toMatchObject({ dict_languages: ["ru"], dict_language: "ru" });
    await repo.updateLearner("00000000-0000-4000-8000-000000000001", { dictLanguages: ["fr"] });
    expect(sent.at(-1)?.body).toMatchObject({ dict_languages: ["fr"] });
    expect(sent.at(-1)?.body).not.toHaveProperty("dict_language");
    await repo.updateLearner("00000000-0000-4000-8000-000000000001", { nickname: "나" });
    expect(sent.at(-1)?.body).not.toHaveProperty("dict_languages");
    expect(sent.at(-1)?.body).not.toHaveProperty("dict_language");
  });

  it("fills existing rows with [dict_language] in the migration before making the column required", () => {
    const path = fileURLToPath(new URL("../../supabase/migrations/20261205000000_phoneme_dict_languages.sql", import.meta.url));
    const sql = readFileSync(path, "utf8")
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n")
      .replace(/\s+/g, " ")
      .toLowerCase();
    const add = sql.indexOf("alter table public.phoneme_learners add column dict_languages text[];");
    const fill = sql.indexOf("update public.phoneme_learners set dict_languages = array[dict_language] where dict_languages is null;");
    const required = sql.indexOf("alter column dict_languages set default '{ru}', alter column dict_languages set not null;");
    const check = sql.indexOf("add constraint phoneme_learners_dict_languages_check check (");
    expect(add).toBeGreaterThanOrEqual(0);
    expect(fill).toBeGreaterThan(add);
    expect(required).toBeGreaterThan(fill);
    expect(check).toBeGreaterThan(required);
    expect(sql).toContain("cardinality(dict_languages) between 1 and 2");
    expect(sql).toContain("dict_languages <@ array['ru', 'en', 'es', 'fr']::text[]");
    expect(sql).toContain("dict_languages[array_lower(dict_languages, 1)] <> dict_languages[array_upper(dict_languages, 1)]");
    // 옛 열과 제약은 그대로 둔다.
    expect(sql).not.toMatch(/drop|rename|dict_language\b(?!s)[^;]*(set|type)/);
  });
});

describe("device sessions", () => {
  it("keeps each learner's records apart", async () => {
    const k = await kit();
    const a = await k.addConnectedLearner("가");
    const b = await k.addConnectedLearner("나");
    await k.postJson(a.app, "/api/learn/sessions", { itemKind: "pseudo" });
    expect(await json(b.app.request("/api/learn/sessions/current"))).toEqual({ session: null });
    expect((await k.repo.events(b.id)).length).toBe(0);
    expect((await k.repo.events(a.id)).length).toBe(1);
  });

  it("ends a device session when the learner leaves or the teacher cuts the sori app", async () => {
    const k = await kit();
    const a = await k.addConnectedLearner("나가기");
    const left = await k.postJson(a.app, "/api/me/leave", {});
    expect(left.status).toBe(200);
    expect(left.headers.get("set-cookie")).toMatch(new RegExp(`${DEVICE_COOKIE}=;`));
    expect((await a.app.request("/api/me")).status).toBe(401);

    const id = await k.addLearner("해제");
    const token = await k.invite(id);
    const [phone, laptop] = [await k.claim(token), await k.claim(token)];
    // 같은 사람의 해온 듣기 링크와 그 세대는 그대로여야 한다.
    const listen = await json<{ id: string }>(k.postJson(k.teacher, "/api/teacher/listen-invites", { learnerId: id }));
    const epoch = k.listen.epochOf(listen.id);
    const cut = await json(k.postJson(k.teacher, `/api/teacher/learners/${id}/sori/revoke`, {}));
    expect(cut).toEqual({ revokedInvitations: 1, revokedDevices: 2 });
    for (const device of [phone, laptop]) expect((await device.app.request("/api/learn/sessions/current")).status).toBe(401);
    expect(await (await k.claim(token)).response.json()).toMatchObject({ status: "revoked" });
    const list = await json<{ learners: Array<{ id: string; devices: unknown[]; invite: { status: string } }> }>(k.teacher.request("/api/teacher/learners"));
    expect(list.learners.find((row) => row.id === id)).toMatchObject({ devices: [], invite: { status: "revoked" } });

    // 새 링크로 다시 연결해도 듣기 링크는 건드리지 않는다.
    expect((await k.claim(await k.invite(id))).response.status).toBe(200);
    const invites = await json<{ invites: Array<{ id: string; status: string }> }>(k.teacher.request("/api/teacher/listen-invites"));
    expect(invites.invites).toEqual([expect.objectContaining({ id: listen.id, status: "active" })]);
    expect(k.listen.epochOf(listen.id)).toBe(epoch);
  });

  it("connects one learner per browser and ends the previous connection when another invite is used", async () => {
    const k = await kit();
    const a = await k.addConnectedLearner("먼저");
    const otherId = await k.addLearner("나중");
    const switched = await k.claim(await k.invite(otherId), crypto.randomUUID(), a.app);
    expect(switched.response.status).toBe(200);
    expect(await json(switched.app.request("/api/me"))).toMatchObject({ learner: { nickname: "나중" } });
    expect((await a.app.request("/api/me")).status).toBe(401);
  });

  it("does not accept a learner id from the request body", async () => {
    const k = await kit();
    const a = await k.addConnectedLearner("본인");
    const b = await k.addConnectedLearner("남");
    const event = { id: "event-0001-abcd", sessionId: null, seq: 1, type: "visibility_hidden", clientTime: new Date().toISOString(), learnerId: b.id };
    await k.postJson(a.app, "/api/learn/events", { events: [event] });
    expect((await k.repo.events(b.id)).length).toBe(0);
    expect((await k.repo.events(a.id))[0]?.learnerId).toBe(a.id);
  });
});

describe("invitations in the Supabase repo", () => {
  const learnerId = "00000000-0000-4000-8000-000000000001";
  const recorded = (answer: unknown[] = []) => {
    const calls: Array<{ method: string; url: string; body: Record<string, unknown> | null }> = [];
    const fetcher = (async (url: string, init: RequestInit = {}) => {
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
      calls.push({ method: init.method ?? "GET", url: decodeURIComponent(String(url)), body });
      return new Response(JSON.stringify(answer), { status: 200 });
    }) as unknown as typeof fetch;
    return { calls, repo: createSupabaseRepo({ url: "http://db.test", secretKey: "k" }, fetcher) };
  };

  it("makes a new link and cuts the sori app in one database call each, so half of it can never happen", async () => {
    const issue = recorded();
    await issue.repo.createInvitation(learnerId, "t", "hash");
    expect(issue.calls).toEqual([
      { method: "POST", url: "http://db.test/rest/v1/rpc/phoneme_issue_invitation", body: { p_learner_id: learnerId, p_teacher_id: "t", p_token_hash: "hash" } },
    ]);
    const cut = recorded([{ revoked_invitations: 1, revoked_devices: 2 }]);
    expect(await cut.repo.cutSori(learnerId)).toEqual({ revokedInvitations: 1, revokedDevices: 2 });
    expect(cut.calls).toEqual([{ method: "POST", url: "http://db.test/rest/v1/rpc/phoneme_cut_sori", body: { p_learner_id: learnerId } }]);
  });

  it("maps a claim to the database function and back", async () => {
    const { calls, repo } = recorded([{ status: "claimed", learner_id: learnerId, device_session_id: "d" }]);
    const input = { tokenHash: "a", claimKeyHash: "b", sessionHash: "c", sessionExpiresAt: "2027-06-21T00:00:00.000Z", deviceLabel: "iOS · Safari" };
    expect(await repo.claim(input)).toEqual({ status: "claimed", learnerId });
    expect(calls[0]).toMatchObject({
      url: "http://db.test/rest/v1/rpc/phoneme_claim_invitation",
      body: { p_token_hash: "a", p_claim_key_hash: "b", p_session_hash: "c", p_session_expires: input.sessionExpiresAt, p_device_label: "iOS · Safari" },
    });
  });

  it("asks only for devices that are still connected, and reads every page", async () => {
    const row = { learner_id: learnerId, device_label: "iPad · Chrome", created_at: "2026-12-23T00:00:00Z", last_seen_at: null };
    const urls: string[] = [];
    const fetcher = (async (url: string) => {
      urls.push(decodeURIComponent(String(url)));
      return new Response(JSON.stringify(urls.length === 1 ? Array(1000).fill(row) : [row]), { status: 200 });
    }) as unknown as typeof fetch;
    const rows = await createSupabaseRepo({ url: "http://db.test", secretKey: "k" }, fetcher).liveDevices([learnerId]);
    expect(rows).toHaveLength(1001);
    expect(rows[0]).toEqual({ learnerId, label: "iPad · Chrome", createdAt: "2026-12-23T00:00:00Z", lastSeenAt: null });
    expect(urls).toHaveLength(2);
    expect(urls[0]).toContain("revoked_at=is.null&expires_at=gt.");
    expect(urls[1]).toContain("offset=1000");
  });
});

describe("teacher access", () => {
  it("lets in only teachers with the right password", async () => {
    const k = await kit();
    const wrong = await k.postJson(k.client(null), "/api/teacher/login", { email: "teacher@example.test", password: "nope" });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get("set-cookie")).toBeNull();
    const notTeacher = await k.postJson(k.client(null), "/api/teacher/login", { email: "student@example.test", password: "not teacher" });
    expect(notTeacher.status).toBe(403);
    expect((await k.client(null).request("/api/teacher/learners")).status).toBe(401);
  });

  it("keeps learner devices out of teacher pages and teachers out of other teachers' learners", async () => {
    const k = await kit();
    const a = await k.addConnectedLearner("학생");
    expect((await a.app.request("/api/teacher/learners")).status).toBe(401);
    expect((await k.postJson(a.app, `/api/teacher/learners/${a.id}/invitations`, {})).status).toBe(401);
    const other: TestApp = await k.otherTeacher();
    expect((await k.postJson(other, `/api/teacher/learners/${a.id}/invitations`, {})).status).toBe(404);
    expect((await k.postJson(other, `/api/teacher/learners/${a.id}/sori/revoke`, {})).status).toBe(404);
    expect((await a.app.request("/api/me")).status).toBe(200);
  });

  it("returns the invitation link once and never lists the raw token", async () => {
    const k = await kit();
    const id = await k.addLearner("링크");
    const issued = await json<{ url: string }>(k.postJson(k.teacher, `/api/teacher/learners/${id}/invitations`, {}));
    expect(issued.url).toMatch(/^http:\/\/127\.0\.0\.1:4174\/join#token=[A-Za-z0-9_-]{40,}$/);
    const token = new URL(issued.url).hash.replace("#token=", "");
    const list = await (await k.teacher.request("/api/teacher/learners")).text();
    expect(list).not.toContain(token);
    expect(JSON.stringify(await k.repo.invitations([id]))).not.toContain(token);
  });

  it("logs a teacher out by ending the teacher session", async () => {
    const k = await kit();
    expect((await k.postJson(k.teacher, "/api/teacher/logout", {})).status).toBe(200);
    expect((await k.teacher.request("/api/teacher/learners")).status).toBe(401);
  });
});

describe("learner lifecycle", () => {
  const remove = (app: TestApp, id: string) =>
    app.request(`/api/teacher/learners/${id}`, {
      method: "DELETE",
      headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
      body: "{}",
    });
  type Row = { id: string; status: string; invite: { status: string }; devices: unknown[] };
  const rows = async (k: Awaited<ReturnType<typeof kit>>) =>
    (await json<{ learners: Row[] }>(k.teacher.request("/api/teacher/learners"))).learners;

  it("archives a learner: open links stop working, connected devices are blocked, and records stay", async () => {
    const k = await kit();
    const id = await k.addLearner("종료");
    // 이미 연 링크도 종료하면 막혀야 한다.
    const opened = await k.invite(id);
    const a = { id, app: (await k.claim(opened)).app };
    await k.postJson(a.app, "/api/learn/sessions", { itemKind: "pseudo" });
    expect((await k.repo.events(a.id)).length).toBe(1);

    const archived = await k.postJson(k.teacher, `/api/teacher/learners/${a.id}/archive`, {});
    expect(archived.status).toBe(200);
    expect(await archived.json()).toMatchObject({ status: "archived", revokedInvitations: 1, revokedDevices: 1 });

    const me = await a.app.request("/api/me");
    expect(me.status).toBe(401);
    expect(me.headers.get("set-cookie") ?? "").not.toMatch(new RegExp(`${DEVICE_COOKIE}=[A-Za-z0-9_-]{20,}`));
    expect((await a.app.request("/api/learn/sessions/current")).status).toBe(401);
    expect((await k.postJson(a.app, "/api/learn/sessions", { itemKind: "pseudo" })).status).toBe(401);

    const late = await k.claim(opened);
    expect(late.response.status).toBe(410);
    expect(late.cookie).toBeNull();
    expect(await json(k.postJson(k.client(null), "/api/invitations/inspect", { token: opened }))).toMatchObject({ status: "revoked" });
    await k.postJson(k.teacher, `/api/teacher/learners/${a.id}/reopen`, {});
    expect((await k.claim(opened)).response.status).toBe(410);
    await k.postJson(k.teacher, `/api/teacher/learners/${a.id}/archive`, {});

    expect((await k.repo.events(a.id)).length).toBe(1);
    const row = (await rows(k)).find((item) => item.id === a.id);
    expect(row).toMatchObject({ status: "archived", invite: { status: "revoked" }, devices: [] });
    // 종료한 학습자의 기록 보기는 계속 열린다.
    expect((await k.teacher.request(`/api/teacher/learners/${a.id}`)).status).toBe(200);
  });

  it("clears the device cookie when an archived learner's device comes back", async () => {
    const k = await kit();
    const a = await k.addConnectedLearner("쿠키");
    // 기기 세션은 살아 있지만 학습자만 종료된 경우(종료와 같은 때 들어온 요청)도 막는다.
    await k.repo.setLearnerStatus(a.id, "archived");
    const me = await a.app.request("/api/me");
    expect(me.status).toBe(401);
    expect(me.headers.get("set-cookie")).toMatch(new RegExp(`${DEVICE_COOKIE}=;`));
    expect((await a.app.request("/api/learn/words")).status).toBe(401);
  });

  it("refuses a new link while archived, and reconnects to the same learner after reopening", async () => {
    const k = await kit();
    const a = await k.addConnectedLearner("다시");
    const started = await json<{ session: SessionView }>(k.postJson(a.app, "/api/learn/sessions", { itemKind: "pseudo" }));
    await k.postJson(k.teacher, `/api/teacher/learners/${a.id}/archive`, {});

    const refused = await k.postJson(k.teacher, `/api/teacher/learners/${a.id}/invitations`, {});
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: "learner_archived" });

    const reopened = await k.postJson(k.teacher, `/api/teacher/learners/${a.id}/reopen`, {});
    expect(reopened.status).toBe(200);
    expect((await rows(k)).find((item) => item.id === a.id)).toMatchObject({ status: "active", devices: [] });
    // 다시 열어도 예전 기기는 그대로 끊긴 상태다. 링크는 따로 만든다.
    expect((await a.app.request("/api/me")).status).toBe(401);

    const fresh = await k.claim(await k.invite(a.id));
    expect(fresh.response.status).toBe(200);
    expect(await json(fresh.app.request("/api/me"))).toMatchObject({ learner: { id: a.id, nickname: "다시" } });
    const current = await json<{ session: SessionView | null }>(fresh.app.request("/api/learn/sessions/current"));
    expect(current.session?.sessionId).toBe(started.session.sessionId);
  });

  it("deletes only archived or test learners, together with their records", async () => {
    const k = await kit();
    const a = await k.addConnectedLearner("지우기");
    await k.postJson(a.app, "/api/learn/sessions", { itemKind: "pseudo" });

    const refused = await remove(k.teacher, a.id);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: "archive_first" });
    expect(await k.repo.learner(a.id)).not.toBeNull();

    await k.postJson(k.teacher, `/api/teacher/learners/${a.id}/archive`, {});
    const deleted = await remove(k.teacher, a.id);
    expect(deleted.status).toBe(200);
    expect(await k.repo.learner(a.id)).toBeNull();
    expect(await k.repo.events(a.id)).toEqual([]);
    expect(await k.repo.invitations([a.id])).toEqual([]);
    expect((await rows(k)).some((item) => item.id === a.id)).toBe(false);
    expect((await k.teacher.request(`/api/teacher/learners/${a.id}`)).status).toBe(404);
    expect((await a.app.request("/api/me")).status).toBe(401);
    expect((await remove(k.teacher, a.id)).status).toBe(404);

    // 시험 학습자는 진행 중이어도 바로 지울 수 있다.
    const testId = await k.addLearner("시험 지우기", { isTest: true });
    await k.invite(testId);
    expect((await remove(k.teacher, testId)).status).toBe(200);
    expect(await k.repo.learner(testId)).toBeNull();
    expect(await k.repo.invitations([testId])).toEqual([]);
  });

  it("blocks archive, reopen, and delete for another teacher's learner", async () => {
    const k = await kit();
    const a = await k.addConnectedLearner("남의 학생");
    const testId = await k.addLearner("남의 시험", { isTest: true });
    const other = await k.otherTeacher();
    expect((await k.postJson(other, `/api/teacher/learners/${a.id}/archive`, {})).status).toBe(404);
    expect((await k.repo.learner(a.id))?.status).toBe("active");
    expect((await a.app.request("/api/me")).status).toBe(200);

    await k.postJson(k.teacher, `/api/teacher/learners/${a.id}/archive`, {});
    expect((await k.postJson(other, `/api/teacher/learners/${a.id}/reopen`, {})).status).toBe(404);
    expect((await k.repo.learner(a.id))?.status).toBe("archived");
    expect((await remove(other, a.id)).status).toBe(404);
    expect((await remove(other, testId)).status).toBe(404);
    expect(await k.repo.learner(a.id)).not.toBeNull();
    expect(await k.repo.learner(testId)).not.toBeNull();
    expect((await k.postJson(other, `/api/teacher/learners/${a.id}/invitations`, {})).status).toBe(404);
    expect((await other.request(`/api/teacher/learners/${a.id}`)).status).toBe(404);
    // 학습자 기기로는 교사 동작을 부를 수 없다.
    const b = await k.addConnectedLearner("기기");
    expect((await k.postJson(b.app, `/api/teacher/learners/${b.id}/archive`, {})).status).toBe(401);
    expect((await remove(b.app, b.id)).status).toBe(401);
  });

  it("limits invitation inspect and claim by client address, apart from teacher login", async () => {
    const k = await kit();
    const send = (path: string, body: unknown, ip = "203.0.113.10", forwarded = "1.1.1.1") =>
      k.client(null).request(path, {
        method: "POST",
        headers: {
          origin: TEST_ORIGIN,
          "content-type": "application/json",
          "cf-connecting-ip": ip,
          "x-forwarded-for": forwarded,
        },
        body: JSON.stringify(body),
      });
    const token = "a".repeat(24);
    for (let count = 0; count < 30; count += 1) {
      const response = await send("/api/invitations/inspect", { token });
      expect(response.status).toBe(200);
    }
    const blocked = await send("/api/invitations/claim", { token, claimKey: crypto.randomUUID() });
    expect(blocked.status).toBe(429);
    expect(await blocked.json()).toEqual({ error: "too_many_attempts" });
    // 같은 주소라도 교사 로그인은 다른 제한기다.
    const login = await send("/api/teacher/login", { email: "teacher@example.test", password: "wrong-password" });
    expect(login.status).toBe(401);
    // 다른 주소는 다시 확인할 수 있다.
    expect((await send("/api/invitations/inspect", { token }, "203.0.113.11")).status).toBe(200);

    for (let count = 0; count < 10; count += 1) {
      expect((await send("/api/teacher/login", { email: "teacher@example.test", password: "wrong-password" }, "203.0.113.20", `9.9.9.${count}`)).status).toBe(401);
    }
    const limited = await send("/api/teacher/login", { email: "teacher@example.test", password: "wrong-password" }, "203.0.113.20", "8.8.8.8");
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ error: "too_many_attempts" });
    expect((await send("/api/teacher/login", { email: "teacher@example.test", password: "wrong-password" }, "203.0.113.21")).status).toBe(401);
  });
});

describe("home language and teacher notes", () => {
  type Row = { id: string; homeLanguage: string | null; summary: { languages: string } };
  const rowOf = async (k: Awaited<ReturnType<typeof kit>>, id: string) =>
    (await json<{ learners: Row[] }>(k.teacher.request("/api/teacher/learners"))).learners.find((row) => row.id === id);

  it("starts blank, saves free text, and clears it back to 모어 미기록", async () => {
    const k = await kit();
    const id = await k.addLearner("모어");
    expect(await rowOf(k, id)).toMatchObject({ homeLanguage: null, summary: { languages: expect.stringContaining("모어 미기록") } });
    expect((await k.postJson(k.teacher, `/api/teacher/learners/${id}/settings`, { homeLanguage: "  우즈베크어  " })).status).toBe(200);
    expect(await rowOf(k, id)).toMatchObject({ homeLanguage: "우즈베크어", summary: { languages: expect.stringContaining("우즈베크어") } });
    expect((await k.postJson(k.teacher, `/api/teacher/learners/${id}/settings`, { homeLanguage: "" })).status).toBe(200);
    expect(await rowOf(k, id)).toMatchObject({ homeLanguage: null });
    expect((await k.postJson(k.teacher, `/api/teacher/learners/${id}/settings`, { homeLanguage: "가".repeat(41) })).status).toBe(400);
    expect((await k.postJson(k.teacher, `/api/teacher/learners/${id}/settings`, { homeLanguage: 3 })).status).toBe(400);
    const typed = await k.addLearner("입력", { homeLanguage: "영어" });
    expect(await rowOf(k, typed)).toMatchObject({ homeLanguage: "영어" });
  });

  it("reads the old value 'ru' as 러시아어", async () => {
    const calls: string[] = [];
    const fetcher = (async (url: string) => {
      calls.push(String(url));
      const row = { id: "00000000-0000-4000-8000-000000000001", teacher_id: "t", nickname: "가", home_language: "ru", dict_languages: ["ru"], created_at: "2026-12-01T00:00:00Z" };
      return new Response(JSON.stringify([row]), { status: 200 });
    }) as unknown as typeof fetch;
    const repo = createSupabaseRepo({ url: "http://db.test", secretKey: "k" }, fetcher);
    expect((await repo.learner("00000000-0000-4000-8000-000000000001"))?.homeLanguage).toBe("러시아어");
  });

  it("stacks dated notes newest first, edits one in place, and keeps them to the learner's teacher", async () => {
    let clock = Date.parse("2026-12-08T09:00:00Z");
    const k = await kit(() => new Date(clock));
    const id = await k.addLearner("메모");
    const path = `/api/teacher/learners/${id}/notes`;
    expect(await json(k.teacher.request(path))).toEqual({ notes: [] });
    expect((await k.postJson(k.teacher, path, { body: "   " })).status).toBe(400);
    const first = await json<{ note: { id: string } }>(k.postJson(k.teacher, path, { body: "ㅈ·ㅊ 헷갈림" }));
    clock += 60_000;
    await k.postJson(k.teacher, path, { body: "첫 줄\n둘째 줄" });
    const listed = await json<{ notes: Array<{ id: string; body: string }> }>(k.teacher.request(path));
    expect(listed.notes.map((row) => row.body)).toEqual(["첫 줄\n둘째 줄", "ㅈ·ㅊ 헷갈림"]);
    const edited = await json<{ note: { body: string; createdAt: string; updatedAt: string } }>(
      k.postJson(k.teacher, `${path}/${first.note.id}`, { body: "ㅈ·ㅊ 많이 나아짐" }),
    );
    expect(edited.note.body).toBe("ㅈ·ㅊ 많이 나아짐");
    expect(edited.note.updatedAt > edited.note.createdAt).toBe(true);
    expect((await k.postJson(k.teacher, `${path}/no-such-note`, { body: "x" })).status).toBe(404);

    const other = await k.otherTeacher();
    expect((await other.request(path)).status).toBe(404);
    expect((await k.postJson(other, path, { body: "남의 메모" })).status).toBe(404);
    expect((await k.postJson(other, `${path}/${first.note.id}`, { body: "덮어쓰기" })).status).toBe(404);

    // 학습자 기기로는 메모를 읽을 수 없고, 학습자에게 가는 응답에도 들어가지 않는다.
    const token = await k.invite(id);
    const learner = await k.claim(token);
    expect((await learner.app.request(path)).status).toBe(401);
    expect(await (await learner.app.request("/api/me")).text()).not.toContain("나아짐");
  });

  it("refuses another learner's note id, bad text, and limits the note length", async () => {
    const k = await kit();
    const a = await k.addLearner("가");
    const b = await k.addLearner("나");
    const ofB = await json<{ note: { id: string } }>(k.postJson(k.teacher, `/api/teacher/learners/${b}/notes`, { body: "나의 메모" }));
    expect((await k.postJson(k.teacher, `/api/teacher/learners/${a}/notes/${ofB.note.id}`, { body: "덮기" })).status).toBe(404);
    expect((await k.repo.notes(b))[0]?.body).toBe("나의 메모");
    const path = `/api/teacher/learners/${a}/notes`;
    expect((await k.postJson(k.teacher, path, { body: "가".repeat(2000) })).status).toBe(201);
    expect((await k.postJson(k.teacher, path, { body: "가".repeat(2001) })).status).toBe(400);
    expect((await k.postJson(k.teacher, path, { body: 3 })).status).toBe(400);
    expect((await k.postJson(k.teacher, path, { body: "\ud800" })).status).toBe(400);
    expect((await k.postJson(k.teacher, `/api/teacher/learners/${a}/settings`, { homeLanguage: "\udc00" })).status).toBe(400);
    const kept = await json<{ note: { body: string } }>(k.postJson(k.teacher, path, { body: "ㅈ\tㅊ\r\n둘째\u0007 줄" }));
    expect(kept.note.body).toBe("ㅈ ㅊ\n둘째 줄");
  });

  it("orders notes made at the same moment newest first", async () => {
    const k = await kit(() => new Date("2026-12-08T09:00:00Z"));
    const id = await k.addLearner("같은 시각");
    for (const body of ["하나", "둘", "셋"]) await k.postJson(k.teacher, `/api/teacher/learners/${id}/notes`, { body });
    expect((await k.repo.notes(id)).map((row) => row.body)).toEqual(["셋", "둘", "하나"]);
  });

  it("does not send a malformed id to the database", async () => {
    const calls: string[] = [];
    const fetcher = (async (url: string) => {
      calls.push(String(url));
      return new Response("[]", { status: 200 });
    }) as unknown as typeof fetch;
    const repo = createSupabaseRepo({ url: "http://db.test", secretKey: "k" }, fetcher);
    const bad = "a".repeat(36);
    expect(await repo.learner(bad)).toBeNull();
    expect(await repo.notes(bad)).toEqual([]);
    expect(await repo.updateNote("00000000-0000-4000-8000-000000000001", bad, "x")).toBeNull();
    expect(await repo.updateLearner(bad, { homeLanguage: null })).toBeNull();
    expect(calls).toEqual([]);
    await repo.notes("00000000-0000-4000-8000-000000000001");
    expect(calls[0]).toContain("order=created_at.desc,id.desc");
  });

  it("removes a learner's notes when the learner is deleted", async () => {
    const k = await kit();
    const id = await k.addLearner("지움", { isTest: true });
    await k.postJson(k.teacher, `/api/teacher/learners/${id}/notes`, { body: "곧 지움" });
    const removed = await k.teacher.request(`/api/teacher/learners/${id}`, {
      method: "DELETE",
      headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
      body: "{}",
    });
    expect(removed.status).toBe(200);
    expect(await k.repo.notes(id)).toEqual([]);
  });
});

describe("people cards (sori app and haeon listen per person)", () => {
  type Row = { id: string; nickname: string; usesSori: boolean; status: string; dictLanguages: string[]; homeLanguage: string | null; invite: { status: string } };
  type Invite = { id: string; learnerId: string | null; label: string; status: string };
  const rows = async (k: Awaited<ReturnType<typeof kit>>) =>
    (await json<{ learners: Row[] }>(k.teacher.request("/api/teacher/learners"))).learners;
  const invites = async (k: Awaited<ReturnType<typeof kit>>) =>
    (await json<{ enabled: true; invites: Invite[] }>(k.teacher.request("/api/teacher/listen-invites"))).invites;
  const openListen = (k: Awaited<ReturnType<typeof kit>>, learnerId: string, from: TestApp = k.teacher) =>
    k.postJson(from, "/api/teacher/listen-invites", { learnerId });

  it("adds a listen-only person who gets no sori invitation but one listen link", async () => {
    const k = await kit();
    const id = await k.addLearner("먼지", { usesSori: false });
    expect((await rows(k)).find((row) => row.id === id)).toMatchObject({ nickname: "먼지", usesSori: false, status: "active" });

    const sori = await k.postJson(k.teacher, `/api/teacher/learners/${id}/invitations`, {});
    expect(sori.status).toBe(409);
    expect(await sori.json()).toEqual({ error: "sori_not_used" });

    const opened = await openListen(k, id);
    expect(opened.status).toBe(201);
    expect(await invites(k)).toEqual([expect.objectContaining({ learnerId: id, label: "먼지", status: "active" })]);
    expect((await openListen(k, id)).status).toBe(409);

    // 예전 화면처럼 usesSori를 보내지 않으면 소리 앱을 쓰는 사람, 틀린 값은 거절
    const plain = await k.addLearner("알렉세이");
    expect((await rows(k)).find((row) => row.id === plain)?.usesSori).toBe(true);
    const wrong = await k.postJson(k.teacher, "/api/teacher/learners", { nickname: "틀림", usesSori: "no" });
    expect(wrong.status).toBe(400);
  });

  it("opens the sori app later with dictionary languages and a first invitation", async () => {
    const k = await kit();
    const id = await k.addLearner("다니야르", { usesSori: false });
    const bad = await k.postJson(k.teacher, `/api/teacher/learners/${id}/sori`, { dictLanguages: ["xx"] });
    expect(bad.status).toBe(400);
    expect((await rows(k)).find((row) => row.id === id)?.usesSori).toBe(false);
    expect((await k.postJson(await k.otherTeacher(), `/api/teacher/learners/${id}/sori`, {})).status).toBe(404);

    const opened = await k.postJson(k.teacher, `/api/teacher/learners/${id}/sori`, { dictLanguages: ["en", "ru"], homeLanguage: "카자흐어" });
    expect(opened.status).toBe(201);
    const { url } = (await opened.json()) as { url: string };
    expect(url).toMatch(/\/join#token=/);
    expect((await rows(k)).find((row) => row.id === id)).toMatchObject({
      usesSori: true,
      dictLanguages: ["en", "ru"],
      homeLanguage: "카자흐어",
      invite: { status: "open" },
    });
    expect((await k.postJson(k.teacher, `/api/teacher/learners/${id}/sori`, {})).status).toBe(409);
    const claimed = await k.claim(new URL(url).hash.replace("#token=", ""));
    expect(claimed.cookie).toBeTruthy();
  });

  it("cuts the listen link on archive only when asked, and reopens the same link row later", async () => {
    const k = await kit();
    const kept = await k.addLearner("나탈리아");
    const cut = await k.addLearner("보리스");
    await openListen(k, kept);
    const { id: linkId } = (await (await openListen(k, cut)).json()) as { id: string };

    const archivedKept = await json<{ revokedListen: boolean }>(k.postJson(k.teacher, `/api/teacher/learners/${kept}/archive`, {}));
    expect(archivedKept.revokedListen).toBe(false);
    const archivedCut = await json<{ revokedListen: boolean }>(k.postJson(k.teacher, `/api/teacher/learners/${cut}/archive`, { listen: true }));
    expect(archivedCut.revokedListen).toBe(true);
    expect((await invites(k)).map((row) => [row.learnerId, row.status])).toEqual([
      [kept, "active"],
      [cut, "revoked"],
    ]);

    // 종료한 사람에게는 듣기를 열지 않는다. 다시 열어도 듣기 링크는 저절로 살아나지 않는다.
    expect((await openListen(k, cut)).status).toBe(409);
    await k.postJson(k.teacher, `/api/teacher/learners/${cut}/reopen`, {});
    expect((await invites(k)).find((row) => row.learnerId === cut)?.status).toBe("revoked");
    const reopened = await openListen(k, cut);
    expect(reopened.status).toBe(200);
    expect(((await reopened.json()) as { id: string }).id).toBe(linkId);
    expect(k.listen.epochOf(linkId)).toBe(2);
  });

  it("deletes the person's listen link with the person, and never opens listen for another teacher's person", async () => {
    const k = await kit();
    const id = await k.addLearner("시험 먼지", { usesSori: false, isTest: true });
    await openListen(k, id);
    expect((await openListen(k, id, await k.otherTeacher())).status).toBe(404);
    const removed = await k.teacher.request(`/api/teacher/learners/${id}`, {
      method: "DELETE",
      headers: { origin: TEST_ORIGIN, "content-type": "application/json" },
      body: "{}",
    });
    expect(removed.status).toBe(200);
    expect(await invites(k)).toEqual([]);
  });

  it("maps uses_sori in the Supabase repo and reads a missing column as a sori user", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const fetcher = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
      sent.push(body);
      return new Response(
        JSON.stringify([{ id: "00000000-0000-4000-8000-000000000001", teacher_id: "t", nickname: "가", created_at: "2026-12-19T00:00:00.000Z", ...body }]),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const repo = createSupabaseRepo({ url: "https://db.example.test", secretKey: "test" }, fetcher);
    const base = { teacherId: "t", nickname: "가", classLabel: null, homeLanguage: null, isTest: false, dictLanguages: ["ru" as const] };
    expect((await repo.createLearner({ ...base, usesSori: false })).usesSori).toBe(false);
    expect(sent.at(-1)).toMatchObject({ uses_sori: false });
    expect((await repo.createLearner({ ...base, usesSori: true })).usesSori).toBe(true);
    await repo.updateLearner("00000000-0000-4000-8000-000000000001", { usesSori: true });
    expect(sent.at(-1)).toMatchObject({ uses_sori: true });
    // 열이 없는 DB의 행은 소리 앱을 쓰는 사람으로 읽는다.
    const old = (async () => new Response(JSON.stringify([{ id: "00000000-0000-4000-8000-000000000001", teacher_id: "t", nickname: "가", created_at: "x" }]), { status: 200 })) as unknown as typeof fetch;
    expect((await createSupabaseRepo({ url: "https://db.example.test", secretKey: "test" }, old).learner("00000000-0000-4000-8000-000000000001"))?.usesSori).toBe(true);
  });
});
