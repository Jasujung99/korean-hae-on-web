import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { expect, it } from "vitest";
// @ts-expect-error 공개 시험 앱의 코드는 타입이 없는 JS다
import { clean } from "../../exam/server/event.js";
import { PUBLIC_EXAMS } from "../content/public-exams.ts";
import { createTestAccounts } from "./accounts/test-kit.ts";
import { createAssetsInventoryAudio } from "./content/runtime.ts";
import { readExamActivity, type ExamDb } from "./exam-activity.ts";

const exam = PUBLIC_EXAMS["jcj-test-02"]!;
const kst = (text: string) => Date.parse(`${text}+09:00`);
const NOW = kst("2026-12-28T12:00:00");

/** 공개 시험의 실제 표(apps/exam/migrations)를 메모리에 만든다 */
function openDb() {
  const sqlite = new DatabaseSync(":memory:");
  const folder = new URL("../../exam/migrations/", import.meta.url);
  for (const file of readdirSync(folder).sort()) sqlite.exec(readFileSync(new URL(file, folder), "utf8"));
  const db: ExamDb = {
    prepare: (sql) => ({
      bind: (...values) => ({ all: async <T>() => ({ results: sqlite.prepare(sql).all(...(values as SQLInputValue[])) as T[] }) }),
    }),
  };
  let visits = 0;
  /** steps: [들어온 뒤 초, 종류, 값]. 실제로 저장할 때와 같은 검사(event.js)를 거친다. */
  const visit = (at: string, seen: object, steps: [number, string, object?][] = [], id = "jcj-2") => {
    const key = String(++visits).padStart(32, "0");
    const add = sqlite.prepare("INSERT INTO events VALUES (?, ?, ?, ?, ?, ?)");
    [[0, "visit", { device: "phone", from: "", country: "KR", ...seen }] as const, ...steps].forEach(([sec, kind, data], n) => {
      const event = clean({ visit: key, n, exam: id, kind, data }, (data as { country?: string } | undefined)?.country);
      expect(event, `${kind} 기록의 모양이 바뀌었다`).not.toBeNull();
      add.run(event.visit, event.n, kst(at) + sec * 1000, event.exam, event.kind, event.data);
    });
    return key;
  };
  return { db, visit, sqlite };
}

const read = (db: ExamDb, span: "7" | "30" | "all" = "30") => readExamActivity(db, exam, span, NOW);
const submit = (extra: object = {}) => ({ late: 0, t: 460, score: 20, picks: "1", right: "1", wrote: { 3: ["쓴 답"] }, ...extra });

it("counts each step and finds where people stopped", async () => {
  const { db, visit } = openDb();
  visit("2026-12-27T23:30:00", { from: "l.threads.com", country: "ID" });
  // 나갔다는 신호가 없어도 마지막으로 펼친 쪽으로 센다
  visit("2026-12-28T00:30:00", { from: "www.threads.com", country: "ID" }, [[5, "start"], [5, "page", { no: 1 }], [90, "page", { no: 5 }]]);
  visit("2026-12-28T01:00:00", { from: "example.com", country: "TW", device: "tablet" }, [[3, "start"], [3, "page", { no: 1 }], [30, "leave", { no: 1, t: 27, done: 0 }]]);
  visit("2026-12-28T02:00:00", { country: "" }, [[10, "start"], [10, "page", { no: 1 }], [130, "page", { no: 7 }], [200, "page", { no: 22 }], [470, "submit", submit()], [480, "self", { no: 21, n: 4 }], [500, "review"], [600, "end"], [610, "kofi"]]);

  const view = await read(db);
  expect(view.steps).toEqual({ visits: 4, starts: 3, submits: 1, reviews: 1, ends: 1 });
  expect([view.left, view.open, view.late, view.kofi, view.score, view.seconds]).toEqual([2, 0, 0, 1, 20, 460]);
  expect(view.zones.map((zone) => zone.reached)).toEqual([3, 2, 1, 1, 1, 1, 1]);
  expect(view.zones.map((zone) => zone.left)).toEqual([1, 1, 0, 0, 0, 0, 0]);
  expect(view.zones.map((zone) => zone.seconds)).toEqual([120, null, null, null, null, null, 270]);
  expect(view.sources).toEqual([{ name: "스레드", n: 2 }, { name: "바로 들어옴", n: 1 }, { name: "example.com", n: 1 }]);
  expect(view.countries[0]).toEqual({ code: "ID", n: 2 });
  expect(view.devices.map((row) => [row.device, row.visits, row.starts, row.submits])).toEqual([["phone", 3, 2, 1], ["pc", 0, 0, 0], ["tablet", 1, 1, 0]]);
  expect(view.attempts.map((row) => [row.state, row.seconds, row.zone])).toEqual([["submitted", 460, 6], ["left", 27, 0], ["left", null, 1]]);
  expect(JSON.stringify(view)).not.toContain("쓴 답");
});

it("splits days at midnight in Korea and averages only the days with records", async () => {
  const { db, visit, sqlite } = openDb();
  visit("2026-12-27T23:59:00", {});
  visit("2026-12-28T00:01:00", {});
  sqlite.exec("INSERT INTO mail_signups VALUES ('2026-12-28', 2), ('2026-11-01', 5)");
  const view = await read(db);
  expect(view.daily).toHaveLength(7);
  expect(view.daily.slice(-2)).toEqual([{ day: "2026-12-27", visits: 1, submits: 0 }, { day: "2026-12-28", visits: 1, submits: 0 }]);
  expect([view.since, view.days, view.mail]).toEqual(["2026-12-27", 2, 2]);
  expect((await read(db, "all")).mail).toBe(7);
});

it("keeps to the chosen span and exam", async () => {
  const { db, visit } = openDb();
  visit("2026-11-01T10:00:00", {});
  visit("2026-12-21T23:59:00", {});
  visit("2026-12-22T00:00:00", {});
  visit("2026-12-28T10:00:00", {}, [], "other");
  expect((await read(db, "7")).steps.visits).toBe(1);
  expect((await read(db, "30")).steps.visits).toBe(2);
  const all = await read(db, "all");
  expect([all.steps.visits, all.days, all.daily.length]).toEqual([3, 58, 58]);
});

it("tells people still taking the exam from people who left, and keeps the first paper of a visit", async () => {
  const { db, visit } = openDb();
  visit("2026-12-28T11:30:00", {}, [[5, "start"], [5, "page", { no: 1 }]]);
  visit("2026-12-28T10:30:00", {}, [[5, "start"], [5, "page", { no: 1 }]]);
  // 나갔다가 돌아와 이어 풂
  visit("2026-12-28T11:40:00", {}, [[5, "start"], [5, "page", { no: 1 }], [20, "leave", { no: 1, t: 15, done: 0 }], [60, "page", { no: 5 }]]);
  visit("2026-12-28T09:00:00", {}, [[5, "start"], [5, "page", { no: 1 }], [900, "submit", submit({ score: 40 })], [950, "start"], [950, "page", { no: 1 }], [990, "leave", { no: 1, t: 40, done: 0 }]]);
  const view = await read(db);
  expect(view.attempts.map((row) => row.state)).toEqual(["open", "open", "left", "submitted"]);
  expect([view.open, view.left, view.score]).toEqual([2, 1, 40]);
});

it("follows people who look ahead and come back", async () => {
  const { db, visit } = openDb();
  const peek: [number, string, object?][] = [[0, "start"], [0, "page", { no: 1 }], [5, "page", { no: 22 }], [240, "page", { no: 5 }]];
  visit("2026-12-28T09:00:00", {}, [...peek, [500, "page", { no: 9 }], [700, "page", { no: 13 }], [900, "page", { no: 17 }], [1100, "page", { no: 19 }], [1500, "submit", submit({ t: 1500 })]]);
  visit("2026-12-28T08:00:00", {}, [...peek, [300, "leave", { no: 5, t: 300, done: 3 }]]);
  // 앞쪽으로 돌아간 것은 나갈 때의 문항 번호로만 알 수 있다
  visit("2026-12-28T07:00:00", {}, [[0, "start"], [0, "page", { no: 1 }], [60, "page", { no: 5 }], [90, "leave", { no: 1, t: 90, done: 0 }]]);
  const view = await read(db);
  expect(view.zones.map((zone) => zone.seconds)).toEqual([60, 260, 200, 200, 200, null, null]);
  expect(view.zones.map((zone) => zone.left)).toEqual([1, 1, 0, 0, 0, 0, 0]);
  expect(view.zones.map((zone) => zone.reached)).toEqual([3, 2, 1, 1, 1, 1, 1]);
});

it("does not count the time after the limit when a paper is handed in late", async () => {
  const { db, visit } = openDb();
  visit("2026-12-28T06:00:00", {}, [[0, "start"], [1200, "page", { no: 22 }], [10800, "submit", submit({ late: 1, t: 3600 })]]);
  const view = await read(db);
  expect([view.zones[6]!.seconds, view.seconds, view.late]).toEqual([2400, 3600, 1]);
});

it("still counts a visit when one of its records is lost", async () => {
  const { db, visit, sqlite } = openDb();
  const steps: [number, string, object?][] = [[5, "start"], [5, "page", { no: 1 }]];
  const lose = (key: string, kind: string) => sqlite.prepare("DELETE FROM events WHERE visit = ? AND kind = ?").run(key, kind);
  lose(visit("2026-12-28T08:00:00", {}, [...steps, [900, "submit", submit()]]), "visit");
  lose(visit("2026-12-28T07:00:00", {}, [...steps, [65, "leave", { no: 1, t: 60, done: 0 }]]), "start");
  lose(visit("2026-12-28T06:00:00", {}, [...steps, [900, "submit", submit()], [950, "review"], [960, "end"], [970, "kofi"]]), "submit");
  // 기간이 시작되기 전에 들어와 기간 안까지 이어진 방문
  visit("2026-12-21T23:59:50", {}, [[20, "start"], [20, "page", { no: 1 }]]);
  const view = await read(db, "7");
  expect(view.steps).toEqual({ visits: 3, starts: 3, submits: 1, reviews: 0, ends: 0 });
  expect([view.left, view.kofi, view.attempts[0]!.device, view.attempts[1]!.seconds]).toEqual([2, 0, null, 60]);
  expect(view.sources).toEqual([{ name: "바로 들어옴", n: 2 }, { name: "알 수 없음", n: 1 }]);
});

it("skips broken records and impossible scores instead of failing", async () => {
  const { db, visit, sqlite } = openDb();
  visit("2026-12-28T08:00:00", {}, [[5, "start"], [5, "page", { no: 1 }], [900, "submit", submit({ score: 100 })]]);
  const broken = visit("2026-12-28T07:00:00", {}, [[5, "start"], [5, "page", { no: 1 }], [900, "submit", submit()]]);
  sqlite.prepare("UPDATE events SET data = '{bad' WHERE visit = ?").run(broken);
  const view = await read(db);
  expect([view.steps.visits, view.steps.starts, view.steps.submits, view.score]).toEqual([2, 2, 0, null]);
});

it("matches the exam id and time limit in the exam app", () => {
  const source = (file: string) => readFileSync(new URL(`../../exam/src/${file}`, import.meta.url), "utf8");
  expect(source("log.js")).toContain(`const EXAM = '${exam.exam}';`);
  expect(source("Exam.jsx")).toContain(`const LIMIT = ${exam.minutes * 60};`);
});

it("answers with zeros before the first record", async () => {
  const view = await read(openDb().db);
  expect([view.since, view.steps.visits, view.score, view.attempts.length, view.daily.length]).toEqual([null, 0, null, 0, 7]);
});

it("needs a teacher login and a connected database", async () => {
  const { db, visit } = openDb();
  visit("2026-12-28T10:00:00", {});
  const audio = createAssetsInventoryAudio([]);
  const kit = await createTestAccounts({ audio, examDb: db, now: () => new Date(NOW) });
  const path = "/api/teacher/exam-activity/jcj-test-02";
  expect((await kit.app.request(path)).status).toBe(401);
  const ok = await kit.teacher.request(`${path}?span=all`);
  expect(((await ok.json()) as { steps: { visits: number } }).steps.visits).toBe(1);
  expect((await kit.teacher.request(`${path}?span=9`)).status).toBe(400);
  for (const id of ["jcj-test-03", "constructor", "toString", "__proto__"]) expect((await kit.teacher.request(`/api/teacher/exam-activity/${id}`)).status).toBe(404);
  expect((await (await createTestAccounts({ audio })).teacher.request(path)).status).toBe(503);
});
