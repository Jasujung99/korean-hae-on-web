// 공개 시험 활동 API (/api/teacher/exam-activity/:id). 앞단 teacher 미들웨어가 교사 인증을 확인한다.
// 공개 시험 사이트(apps/exam)가 쌓은 D1 기록을 읽기만 한다. 기록의 모양은 apps/exam/server/event.js가 정한다.
// 이름과 이메일 주소는 기록에 없다. 직접 쓴 답(wrote)은 여기서 읽지 않는다.
import { Hono } from "hono";
import { publicExam, type PublicExam } from "../content/public-exams.ts";

/** Cloudflare D1에서 쓰는 부분 */
export type ExamDb = {
  prepare(sql: string): { bind(...values: unknown[]): { all<T>(): Promise<{ results: T[] }> } };
};

export type ExamEvent = { visit: string; n: number; at: number; kind: string; data: string };
export type ExamDevice = "phone" | "pc" | "tablet";
export type ExamSpan = "7" | "30" | "all";

export type ExamAttempt = {
  at: number;
  country: string;
  /** 들어온 기록이 빠졌으면 null */
  device: ExamDevice | null;
  /** open: 시작한 지 60분이 안 됐고 나갔다는 신호도 없다 */
  state: "submitted" | "left" | "open";
  score: number | null;
  /** 제출하거나 나갈 때까지 걸린 초. 나갔다는 신호가 빠졌으면 null */
  seconds: number | null;
  /** 마지막으로 보던 구간(zones의 차례) */
  zone: number;
};

export type ExamActivityView = {
  now: number;
  /** 첫 기록의 날짜(한국 시각). 기록이 없으면 null */
  since: string | null;
  /** 하루 평균을 낼 날수. 기록을 시작하기 전은 세지 않는다. */
  days: number;
  daily: { day: string; visits: number; submits: number }[];
  steps: { visits: number; starts: number; submits: number; reviews: number; ends: number };
  left: number;
  open: number;
  late: number;
  score: number | null;
  seconds: number | null;
  kofi: number;
  mail: number;
  zones: { reached: number; left: number; seconds: number | null }[];
  devices: { device: ExamDevice; visits: number; starts: number; submits: number; score: number | null; seconds: number | null }[];
  sources: { name: string; n: number }[];
  countries: { code: string; n: number }[];
  /** 시작한 방문. 최근 것부터 */
  attempts: ExamAttempt[];
};

const DAY = 86_400_000;
const KST = 9 * 3_600_000;
const ATTEMPTS_MAX = 300;
const DEVICES: ExamDevice[] = ["phone", "pc", "tablet"];

const dayOf = (ms: number): string => new Date(ms + KST).toISOString().slice(0, 10);
const dayStart = (ms: number): number => Math.floor((ms + KST) / DAY) * DAY - KST;

/** 기간의 첫날 0시(한국 시각) */
const spanStart = (span: ExamSpan, now: number): number => (span === "all" ? 0 : dayStart(now) - (Number(span) - 1) * DAY);

const SOURCES: [RegExp, string][] = [
  [/(^|\.)threads\.(com|net)$/, "스레드"],
  [/(^|\.)instagram\.com$/, "인스타그램"],
  [/(^|\.)tiktok\.com$/, "틱톡"],
  [/(^|\.)facebook\.com$/, "페이스북"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "유튜브"],
  [/(^|\.)(t\.co|x\.com|twitter\.com)$/, "X(트위터)"],
  [/(^|\.)google\.[a-z.]+$/, "구글"],
  [/(^|\.)naver\.com$/, "네이버"],
  [/(^|\.)haeonkorean\.com$/, "해온 사이트"],
];
const sourceName = (host: string): string => (host ? (SOURCES.find(([re]) => re.test(host))?.[1] ?? host) : "바로 들어옴");

const mean = (xs: number[]): number | null => (xs.length ? Math.round(xs.reduce((sum, x) => sum + x, 0) / xs.length) : null);
const median = (xs: number[]): number | null => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]! : null);
const tally = (xs: string[]): [string, number][] => {
  const count = new Map<string, number>();
  for (const x of xs) count.set(x, (count.get(x) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1]);
};

/** 종류마다 있는 값이 다르다(apps/exam/server/event.js) */
type EventData = Partial<{ device: ExamDevice; from: string; country: string; no: number; t: number; late: number; score: number }>;

/** 읽을 수 없는 줄은 빈 값으로 본다. 한 줄 때문에 화면 전체가 멈추면 안 된다. */
function dataOf(row: ExamEvent): EventData {
  try {
    return (JSON.parse(row.data) as EventData | null) ?? {};
  } catch {
    return {};
  }
}

type Visit = {
  at: number;
  /** device와 from은 들어온 기록이 빠졌으면 null */
  device: ExamDevice | null;
  from: string | null;
  country: string;
  startedAt: number | null;
  /** 처음 펼친 차례대로. 이미 본 쪽으로 돌아간 것은 기록에 없다. */
  pages: { zone: number; at: number }[];
  /** 마지막으로 보던 구간 */
  zone: number;
  leftAfter: number | null;
  submit: { at: number; late: number; t: number; score: number } | null;
  review: boolean;
  end: boolean;
  kofi: boolean;
};

const zoneOf = (exam: PublicExam, no: number): number => Math.max(0, exam.zones.findLastIndex((zone) => zone.from <= no));

/**
 * 방문마다 한 줄로 모은다. 한 방문에서 다시 풀었으면 처음 제출한 것만 센다. rows는 visit, n 차례여야 한다.
 * 화면은 기록을 다시 보내지 않으므로 어느 줄이든 빠질 수 있다.
 */
function visitsOf(exam: PublicExam, rows: ExamEvent[]): Visit[] {
  const visits: Visit[] = [];
  let id: string | null = null;
  let v!: Visit;
  for (const row of rows) {
    if (row.visit !== id) {
      id = row.visit;
      v = { at: row.at, device: null, from: null, country: "", startedAt: null, pages: [], zone: 0, leftAfter: null, submit: null, review: false, end: false, kofi: false };
      visits.push(v);
    }
    const data = dataOf(row);
    if (row.kind === "visit") Object.assign(v, { at: row.at, device: data.device ?? null, from: data.from ?? null, country: data.country ?? "" });
    else if (row.kind === "review" || row.kind === "end" || row.kind === "kofi") v[row.kind] = true;
    else if (v.submit) continue;
    else if (row.kind === "start") Object.assign(v, { startedAt: row.at, pages: [], zone: 0, leftAfter: null });
    else if (row.kind === "page" && data.no !== undefined) {
      v.startedAt ??= row.at;
      v.zone = zoneOf(exam, data.no);
      v.pages.push({ zone: v.zone, at: row.at });
      // 나갔다가 돌아와서 이어 푼 것이다
      v.leftAfter = null;
    } else if (row.kind === "leave" && data.no !== undefined && data.t !== undefined) {
      v.startedAt ??= row.at - data.t * 1000;
      v.zone = zoneOf(exam, data.no);
      v.leftAfter = data.t;
    } else if (row.kind === "submit" && data.t !== undefined && data.score !== undefined && data.score <= exam.fullScore) {
      v.submit = { at: row.at, late: data.late ?? 0, t: data.t, score: data.score };
    }
  }
  return visits;
}

/**
 * 구간마다 머문 시간(초). 바로 다음 구간으로 넘어갔거나 마지막 구간에서 제출한 때만 잰다.
 * 건너뛰어 본 응시는 돌아온 때를 알 수 없어 그 구간을 재지 않는다. 제한 시간이 지난 뒤는 세지 않는다.
 */
function zoneSeconds(exam: PublicExam, visit: Visit, zone: number): number | null {
  const index = visit.pages.findIndex((page) => page.zone === zone);
  if (index < 0) return null;
  const next = visit.pages.slice(index).find((page) => page.zone !== zone);
  const to = next ? (next.zone === zone + 1 ? next.at : undefined) : zone === exam.zones.length - 1 ? visit.submit?.at : undefined;
  if (to === undefined) return null;
  const from = visit.pages[index]!.at;
  const limit = (visit.startedAt ?? from) + exam.minutes * 60_000;
  const seconds = Math.round((Math.min(to, limit) - from) / 1000);
  return seconds > 0 ? seconds : null;
}

export function summarizeExam(
  exam: PublicExam,
  input: { events: ExamEvent[]; mails: { day: string; n: number }[]; first: number | null; now: number; span: ExamSpan },
): ExamActivityView {
  const { now, first } = input;
  const since = spanStart(input.span, now);
  // 기간 앞에서 시작해 기간 안까지 이어진 방문은 앞 기간의 것이다
  const visits = visitsOf(exam, input.events)
    .filter((v) => v.at >= since)
    .sort((a, b) => b.at - a.at);
  const stateOf = (v: Visit): ExamAttempt["state"] =>
    v.submit ? "submitted" : v.leftAfter === null && now - v.startedAt! < exam.minutes * 60_000 ? "open" : "left";

  const started = visits.filter((v) => v.startedAt !== null || v.submit);
  const submitted = started.filter((v) => v.submit);
  const left = started.filter((v) => stateOf(v) === "left");
  const scores = (xs: Visit[]) => mean(xs.flatMap((v) => (v.submit ? [v.submit.score] : [])));
  const times = (xs: Visit[]) => median(xs.flatMap((v) => (v.submit ? [v.submit.t] : [])));

  const today = dayStart(now);
  const from = Math.max(since, dayStart(first ?? now));
  // 기록을 시작한 지 며칠 안 됐어도 한 주는 그린다
  const chartFrom = Math.min(from, today - 6 * DAY);
  const daily = Array.from({ length: Math.round((today - chartFrom) / DAY) + 1 }, (_, i) => ({ day: dayOf(chartFrom + i * DAY), visits: 0, submits: 0 }));
  const byDay = new Map(daily.map((row) => [row.day, row]));
  for (const v of visits) {
    const row = byDay.get(dayOf(v.at));
    if (!row) continue;
    row.visits += 1;
    if (v.submit) row.submits += 1;
  }

  return {
    now,
    since: first === null ? null : dayOf(first),
    days: Math.round((today - from) / DAY) + 1,
    daily,
    steps: {
      visits: visits.length,
      starts: started.length,
      submits: submitted.length,
      // 제출 기록이 빠진 방문까지 세면 제출보다 많아질 수 있다
      reviews: submitted.filter((v) => v.review).length,
      ends: submitted.filter((v) => v.end).length,
    },
    left: left.length,
    open: started.length - submitted.length - left.length,
    late: submitted.filter((v) => v.submit!.late).length,
    score: scores(submitted),
    seconds: times(submitted),
    kofi: submitted.filter((v) => v.kofi).length,
    mail: input.mails.reduce((sum, row) => sum + row.n, 0),
    zones: exam.zones.map((_, k) => ({
      reached: started.filter((v) => v.submit || v.zone >= k).length,
      left: left.filter((v) => v.zone === k).length,
      seconds: median(started.map((v) => zoneSeconds(exam, v, k)).filter((x) => x !== null)),
    })),
    devices: DEVICES.map((device) => {
      const mine = started.filter((v) => v.device === device);
      return {
        device,
        visits: visits.filter((v) => v.device === device).length,
        starts: mine.length,
        submits: mine.filter((v) => v.submit).length,
        score: scores(mine),
        seconds: times(mine),
      };
    }),
    sources: tally(visits.map((v) => (v.from === null ? "알 수 없음" : sourceName(v.from)))).map(([name, n]) => ({ name, n })),
    countries: tally(visits.map((v) => v.country)).map(([code, n]) => ({ code, n })),
    attempts: started.slice(0, ATTEMPTS_MAX).map((v) => ({
      at: v.at,
      country: v.country,
      device: v.device,
      state: stateOf(v),
      score: v.submit?.score ?? null,
      seconds: v.submit?.t ?? v.leftAfter,
      zone: v.submit ? exam.zones.length - 1 : v.zone,
    })),
  };
}

export async function readExamActivity(db: ExamDb, exam: PublicExam, span: ExamSpan, now: number): Promise<ExamActivityView> {
  const since = spanStart(span, now);
  const all = async <T>(sql: string, ...values: unknown[]) => (await db.prepare(sql).bind(...values).all<T>()).results;
  const [events, mails, first] = await Promise.all([
    // 들어온 기록(visit)이 빠진 방문도 찾는다.
    // 직접 쓴 답은 길고 여기서 쓰지 않으니 빼고 읽는다
    all<ExamEvent>(
      `SELECT visit, n, at, kind, CASE WHEN kind = 'submit' AND json_valid(data) THEN json_remove(data, '$.wrote') WHEN kind = 'submit' THEN '' ELSE data END AS data
       FROM events
       WHERE visit IN (SELECT visit FROM events WHERE exam = ?1 AND kind IN ('visit', 'start', 'page', 'submit') AND at >= ?2) AND kind <> 'self'
       ORDER BY visit, n`,
      exam.exam,
      since,
    ),
    all<{ day: string; n: number }>("SELECT day, n FROM mail_signups WHERE day >= ?1", dayOf(since)),
    all<{ at: number | null }>("SELECT MIN(at) AS at FROM events WHERE exam = ?1 AND kind = 'visit'", exam.exam),
  ]);
  return summarizeExam(exam, { events, mails, first: first[0]?.at ?? null, now, span });
}

export function createExamActivityRoutes(deps: { db: ExamDb | null; now: () => Date }) {
  const app = new Hono();

  app.get("/:id", async (c) => {
    const exam = publicExam(c.req.param("id"));
    if (!exam) return c.json({ error: "not_found" }, 404);
    const span = c.req.query("span") ?? "30";
    if (span !== "7" && span !== "30" && span !== "all") return c.json({ error: "bad_span" }, 400);
    // 기록은 Cloudflare에만 있다. Node 서버(개발)에는 연결하지 않는다.
    if (!deps.db) return c.json({ error: "activity_not_ready" }, 503);
    return c.json(await readExamActivity(deps.db, exam, span, deps.now().getTime()));
  });

  return app;
}
