// 공개 시험 활동(/teach/test/:id/activity). 첫 장에서 흐름을 보고, 옆 창에서 자세히 본다.
// 숫자는 서버(server/exam-activity.ts)가 이름 없는 기록에서 센다. 날짜와 시각은 한국 시각이다.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { publicExam, type PublicExam } from "../../../content/public-exams.ts";
import type { ExamActivityView, ExamAttempt, ExamDevice, ExamSpan } from "../../../server/exam-activity.ts";
import { teacherApi } from "../../preview/api";
import { ScreenTitle } from "../../ui";

const SPANS: { key: ExamSpan; label: string; lead: string }[] = [
  { key: "7", label: "최근 7일", lead: "최근 7일 동안" },
  { key: "30", label: "최근 30일", lead: "최근 30일 동안" },
  { key: "all", label: "전체", lead: "지금까지" },
];
const WINDOWS = { flow: "시험 경험", visit: "방문", list: "응시 기록" } as const;
type WindowKey = keyof typeof WINDOWS;
const DEVICE: Record<ExamDevice, string> = { phone: "휴대폰", pc: "PC", tablet: "태블릿" };
/** 이보다 적으면 %로 적지 않는다. 한두 명의 결과가 크게 보인다. */
const FEW = 10;
const RANKS_MAX = 10;
const PAGE = 20;

const regions = new Intl.DisplayNames(["ko"], { type: "region" });
/** 알 수 없는 곳은 빈칸이나 XX, 토르는 T1로 온다 */
const land = (code: string): string => (/^[A-Z]{2}$/.test(code) && code !== "XX" ? (regions.of(code) ?? code) : "나라 모름");

const kst = (ms: number) => new Date(ms + 9 * 3_600_000);
const two = (n: number) => String(n).padStart(2, "0");
const whenText = (ms: number) => {
  const d = kst(ms);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
};
const nowText = (ms: number) => {
  const d = kst(ms);
  const h = d.getUTCHours();
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${h < 12 ? "오전" : "오후"} ${h % 12 || 12}시 ${d.getUTCMinutes()}분 기준`;
};
const dayParts = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  return { m: d.getUTCMonth() + 1, d: d.getUTCDate(), w: "일월화수목금토"[d.getUTCDay()]! };
};
const dayText = (day: string) => {
  const { m, d, w } = dayParts(day);
  return `${m}월 ${d}일 (${w})`;
};
const longParts = (seconds: number | null): [string, string] => (seconds === null ? ["-", ""] : seconds < 60 ? [`${seconds}`, "초"] : [`${Math.round(seconds / 60)}`, "분"]);
const long = (seconds: number | null) => longParts(seconds).join("");
const percent = (n: number, of: number) => (of ? `${Math.round((n / of) * 100)}%` : "0%");
const width = (n: number, of: number): CSSProperties => ({ width: `${of ? (n / of) * 100 : 0}%` });
const zoneText = (exam: PublicExam, zone: number) => `${exam.zones[zone]!.from}~${exam.zones[zone]!.to}번`;

function Bar({ n, of }: { n: number; of: number }) {
  return (
    <span className="ea-bar" aria-hidden="true">
      <span style={width(n, of)} />
    </span>
  );
}

function Section({ title, more, children }: { title: string; more?: ReactNode; children: ReactNode }) {
  return (
    <section className="ea-cell">
      <div className="ea-cell-head">
        <h3>{title}</h3>
        {more}
      </div>
      {children}
    </section>
  );
}

function Big({ name, value, unit, note }: { name: string; value: ReactNode; unit: string; note: string }) {
  return (
    <div className="ea-big">
      <span>{name}</span>
      <span>
        <strong>{value}</strong>
        <small>{unit}</small>
      </span>
      <small>{note}</small>
    </div>
  );
}

function leadText(exam: PublicExam, view: ExamActivityView, span: ExamSpan): string {
  const { visits, starts, submits } = view.steps;
  const when = SPANS.find((row) => row.key === span)!.lead;
  if (!visits) return `${when} 들어온 기록이 없어요.`;
  const most = Math.max(...view.zones.map((zone) => zone.left));
  const worst = view.zones.findIndex((zone) => zone.left === most);
  // 한 번뿐이거나 같은 곳이 또 있으면 '가장 많이'라고 하지 않는다
  const clear = most > 1 && view.zones.filter((zone) => zone.left === most).length === 1;
  return `${when} ${visits}회 들어와 ${starts}회 시작하고 ${submits}회 제출했어요.${clear ? ` ${zoneText(exam, worst)}에서 가장 많이 나갔어요.` : ""}`;
}

const stepRows = ({ steps }: ExamActivityView): [string, number][] => [
  ["방문", steps.visits],
  ["시험 시작", steps.starts],
  ["답안지 제출", steps.submits],
  ["해설 보기", steps.reviews],
  ["마무리 화면", steps.ends],
];

function Flow({ view }: { view: ExamActivityView }) {
  const { visits } = view.steps;
  return (
    <ol className="ea-flow">
      {stepRows(view).map(([name, n], index) => (
        <li key={name}>
          <span>{name}</span>
          <span className="ea-flow-n">
            <strong>{n}</strong>
            <small>회</small>
          </span>
          <Bar n={n} of={visits} />
          <small>
            {index === 0 ? `하루 평균 ${(visits / view.days).toFixed(1)}회` : visits < FEW ? `방문 ${visits}회 중 ${n}회` : `방문의 ${percent(n, visits)}`}
          </small>
        </li>
      ))}
    </ol>
  );
}

/** 두 달이 넘으면 한 주씩 묶는다 */
function chartRows(daily: ExamActivityView["daily"]) {
  const size = daily.length > 60 ? 7 : 1;
  const rows: { from: string; to: string; visits: number; submits: number }[] = [];
  for (let end = daily.length; end > 0; end -= size) {
    const part = daily.slice(Math.max(0, end - size), end);
    rows.unshift({
      from: part[0]!.day,
      to: part.at(-1)!.day,
      visits: part.reduce((sum, row) => sum + row.visits, 0),
      submits: part.reduce((sum, row) => sum + row.submits, 0),
    });
  }
  return rows;
}

const rowText = (row: { from: string; to: string }) => (row.from === row.to ? dayText(row.to) : `${dayText(row.from)} ~ ${dayText(row.to)}`);

function DailyChart({ view }: { view: ExamActivityView }) {
  const [tip, setTip] = useState<number | null>(null);
  const columns = useRef<HTMLDivElement>(null);
  // 손가락으로 연 말풍선은 막대 밖을 누르면 닫는다
  useEffect(() => {
    if (tip === null) return;
    const away = (event: PointerEvent) => {
      if (!columns.current?.contains(event.target as Node)) setTip(null);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [tip]);
  const rows = chartRows(view.daily);
  const top = Math.ceil(Math.max(...rows.map((row) => row.visits)) / 10) * 10;
  const every = rows.length <= 7 ? 1 : 5;
  const now = tip === null ? undefined : rows[tip];
  return (
    <>
      <p className="ea-legend">
        <span className="is-visit">방문</span>
        <span className="is-submit">그중 답안지 제출</span>
      </p>
      {/* 그림은 화면 낭독기가 읽지 못해 같은 숫자를 글로도 둔다 */}
      <ul className="visually-hidden">
        {rows.map((row) => (
          <li key={row.from}>
            {rowText(row)}, 방문 {row.visits}회, 제출 {row.submits}회
          </li>
        ))}
      </ul>
      <div className={rows.length > 31 ? "ea-chart is-dense" : "ea-chart"}>
        <div className="ea-plot" aria-hidden="true">
          <span className="ea-grid" style={{ bottom: "100%" }}>
            <i>{top}</i>
          </span>
          <span className="ea-grid" style={{ bottom: "50%" }}>
            <i>{top / 2}</i>
          </span>
          <div className="ea-columns" ref={columns}>
            {rows.map((row, index) => (
              <div key={row.from} data-day={row.to} onPointerEnter={() => setTip(index)} onPointerLeave={(event) => event.pointerType === "mouse" && setTip(null)}>
                <span className={tip === index ? "is-on" : undefined} style={{ height: `${(row.visits / top) * 100}%` }}>
                  <i style={{ height: row.visits ? `${(row.submits / row.visits) * 100}%` : 0 }} />
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="ea-axis" aria-hidden="true">
          {rows.map((row, index) => {
            const { m, d, w } = dayParts(row.to);
            return (
              <span key={row.from}>
                {(rows.length - 1 - index) % every === 0 ? (
                  <i>
                    {m}.{d}
                    {every === 1 ? <small> {w}</small> : null}
                  </i>
                ) : null}
              </span>
            );
          })}
        </div>
        {now ? (
          <div className="ea-tip" aria-hidden="true" style={{ left: `${Math.max(14, Math.min(84, ((tip! + 0.5) / rows.length) * 94))}%` }}>
            <p>{rowText(now)}</p>
            <p>
              방문 <strong>{now.visits}회</strong>
            </p>
            <p>
              제출 <strong>{now.submits}회</strong>
            </p>
          </div>
        ) : null}
      </div>
    </>
  );
}

function StoppedAt({ exam, view }: { exam: PublicExam; view: ExamActivityView }) {
  const most = Math.max(...view.zones.map((zone) => zone.left));
  return (
    <ul className="ea-stops">
      {view.zones.map((zone, index) => (
        <li key={exam.zones[index]!.from} className={most > 0 && zone.left === most ? "is-most" : undefined}>
          <span>
            {zoneText(exam, index)} <small>{exam.zones[index]!.to <= exam.listeningTo ? "듣기" : "읽기·쓰기"}</small>
          </span>
          <Bar n={zone.left} of={view.left} />
          <span>{zone.left}회</span>
        </li>
      ))}
    </ul>
  );
}

function Attempts({ exam, rows }: { exam: PublicExam; rows: ExamAttempt[] }) {
  const how = (row: ExamAttempt) => {
    const where = zoneText(exam, row.zone);
    if (row.state === "submitted") return long(row.seconds);
    if (row.state === "open") return where;
    return `${row.seconds === null ? "" : `${long(row.seconds)} 뒤 `}${where}에서 나감`;
  };
  return (
    <ul className="ea-attempts">
      {rows.map((row, index) => (
        <li key={`${row.at}-${index}`}>
          <span>{whenText(row.at)}</span>
          <strong>{row.state === "submitted" ? `${row.score}점` : row.state === "open" ? "푸는 중" : "나감"}</strong>
          <small>{[land(row.country), row.device ? DEVICE[row.device] : "기기 모름", how(row)].join(" · ")}</small>
        </li>
      ))}
    </ul>
  );
}

function FlowWindow({ exam, view }: { exam: PublicExam; view: ExamActivityView }) {
  const { visits, starts, submits, reviews, ends } = view.steps;
  const lost = [
    "",
    `표지만 보고 나감 ${visits - starts}회`,
    `시험 중에 나감 ${view.left}회${view.open ? ` · 푸는 중 ${view.open}회` : ""}`,
    `해설을 보지 않음 ${submits - reviews}회`,
    `마무리 화면을 보지 않음 ${submits - ends}회`,
  ];
  const most = Math.max(...view.zones.map((zone) => zone.left));
  return (
    <>
      <header>
        <h2>시험 경험</h2>
        <p>
          방문 {visits}회 · 시험 시작 {starts}회
        </p>
      </header>
      <section>
        <h3>단계마다 얼마나 남았나요</h3>
        <table className="ea-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: "26%" }}>단계</th>
              <th scope="col" style={{ width: "36%" }}>횟수</th>
              <th scope="col">빠진 횟수</th>
            </tr>
          </thead>
          <tbody>
            {stepRows(view).map(([name, n], index) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>
                  <span className="ea-barred">
                    <Bar n={n} of={visits} />
                    {n}회
                  </span>
                </td>
                <td className="is-small">{lost[index]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section>
        <h3>어디에서 오래 걸리고, 어디에서 나갔나요</h3>
        <table className="ea-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: "26%" }}>문항</th>
              <th scope="col" style={{ width: "36%" }}>남은 응시</th>
              <th scope="col">나감</th>
              <th scope="col">걸린 시간</th>
            </tr>
          </thead>
          <tbody>
            {view.zones.map((zone, index) => (
              <tr key={exam.zones[index]!.from}>
                <th scope="row">{zoneText(exam, index)}</th>
                <td>
                  <span className="ea-barred">
                    <Bar n={zone.reached} of={starts} />
                    {zone.reached}회
                  </span>
                </td>
                <td className={most > 0 && zone.left === most ? "is-most" : undefined}>{zone.left}회</td>
                <td>{long(zone.seconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="ea-note">
          나간 곳은 마지막으로 펼친 문항으로 세요. 걸린 시간은 바로 다음 문항으로 넘어간 응시의 가운데 값이에요. {exam.listeningTo}번까지는 듣기라서 음성 길이의 영향을 받아요.
        </p>
      </section>
      <section>
        <h3>기기마다 달랐나요</h3>
        <table className="ea-table">
          <thead>
            <tr>
              <th scope="col" style={{ width: "26%" }}>기기</th>
              <th scope="col">시작</th>
              <th scope="col">제출</th>
              <th scope="col">평균 점수</th>
              <th scope="col">걸린 시간</th>
            </tr>
          </thead>
          <tbody>
            {view.devices.map((row) => (
              <tr key={row.device}>
                <th scope="row">{DEVICE[row.device]}</th>
                <td>{row.starts}회</td>
                <td>{row.submits}회</td>
                <td>{row.score === null ? "-" : `${row.score}점`}</td>
                <td>{long(row.seconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="ea-note">
          {view.late ? `${exam.minutes}분이 지나 자동으로 제출된 답안지는 ${view.late}장이에요.` : `${exam.minutes}분이 지나 자동으로 제출된 답안지는 없어요.`}
        </p>
      </section>
    </>
  );
}

function Ranks({ title, rows, rest, of, note }: { title: string; rows: { name: string; n: number }[]; rest?: { name: string; n: number }; of: number; note?: string }) {
  const most = Math.max(1, ...rows.map((row) => row.n));
  return (
    <section>
      <h3>{title}</h3>
      <ul className="ea-ranks">
        {/* 묶은 줄(rest)은 하나하나와 견줄 것이 아니라서 막대를 그리지 않는다 */}
        {[...rows, ...(rest ? [rest] : [])].map((row) => (
          <li key={row.name}>
            <span>
              {row.name}
              <span>
                {row.n}회 {of < FEW ? null : <small>{percent(row.n, of)}</small>}
              </span>
            </span>
            {row === rest ? null : <Bar n={row.n} of={most} />}
          </li>
        ))}
      </ul>
      {note ? <p className="ea-note">{note}</p> : null}
    </section>
  );
}

/** 많은 것부터 열 줄. 나머지는 한 줄로 묶는다. */
function topRanks(rows: { name: string; n: number }[], restName: string) {
  const rest = rows.slice(RANKS_MAX);
  if (rest.length < 2) return { rows };
  return { rows: rows.slice(0, RANKS_MAX), rest: { name: `${restName} ${rest.length}곳`, n: rest.reduce((sum, row) => sum + row.n, 0) } };
}

/** 코드가 달라도 이름이 같으면(나라 모름 등) 한 줄로 모은다 */
function landRows(countries: ExamActivityView["countries"]) {
  const count = new Map<string, number>();
  for (const row of countries) count.set(land(row.code), (count.get(land(row.code)) ?? 0) + row.n);
  return [...count].map(([name, n]) => ({ name, n })).sort((a, b) => b.n - a.n);
}

function VisitWindow({ view }: { view: ExamActivityView }) {
  const [open, setOpen] = useState(false);
  const { visits } = view.steps;
  return (
    <>
      <header>
        <h2>방문</h2>
        <p>
          {visits}회 · 하루 평균 {(visits / view.days).toFixed(1)}회
        </p>
      </header>
      <Ranks title="들어온 곳" {...topRanks(view.sources, "그 밖의 곳")} of={visits} note="앱 안에서 누른 링크는 앞 사이트를 알 수 없어 '바로 들어옴'으로 잡히기도 해요." />
      <Ranks title="나라" {...topRanks(landRows(view.countries), "그 밖의 나라")} of={visits} />
      <Ranks title="기기" rows={view.devices.map((row) => ({ name: DEVICE[row.device], n: row.visits })).sort((a, b) => b.n - a.n)} of={visits} />
      <section>
        <button type="button" className="ea-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "날짜별 숫자 접기" : "날짜별 숫자 보기"}
        </button>
        {open ? (
          <table className="ea-table">
            <thead>
              <tr>
                <th scope="col" style={{ width: "50%" }}>날짜</th>
                <th scope="col">방문</th>
                <th scope="col">제출</th>
              </tr>
            </thead>
            <tbody>
              {[...view.daily].reverse().map((row) => (
                <tr key={row.day}>
                  <th scope="row">{dayText(row.day)}</th>
                  <td>{row.visits}회</td>
                  <td>{row.submits}회</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>
    </>
  );
}

function ListWindow({ exam, view }: { exam: PublicExam; view: ExamActivityView }) {
  const [kind, setKind] = useState<"all" | "submitted" | "left">("all");
  const [shown, setShown] = useState(PAGE);
  const rows = view.attempts.filter((row) => kind === "all" || row.state === kind);
  return (
    <>
      <header>
        <h2>응시 기록</h2>
        <p>
          시작 {view.steps.starts}회 · 제출 {view.steps.submits}회
        </p>
      </header>
      <section>
        <Choices
          label="골라 보기"
          options={[["all", "전체"], ["submitted", "제출함"], ["left", "중간에 나감"]]}
          value={kind}
          onPick={(next) => {
            setKind(next);
            setShown(PAGE);
          }}
        />
        {rows.length ? <Attempts exam={exam} rows={rows.slice(0, shown)} /> : <p className="ea-note">아직 없어요.</p>}
        {rows.length > shown ? (
          <button type="button" className="ea-pill" onClick={() => setShown(shown + PAGE)}>
            더 보기 ({rows.length - shown}회 남음)
          </button>
        ) : null}
        {view.steps.starts > view.attempts.length ? <p className="ea-note">최근 {view.attempts.length}회까지 보여요.</p> : null}
      </section>
    </>
  );
}

function Choices<T extends string>({ label, options, value, onPick }: { label: string; options: [T, string][]; value: T; onPick: (next: T) => void }) {
  return (
    <div className="ea-choices" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={key === value} onClick={() => onPick(key)}>
          {text}
          <svg viewBox="0 0 40 10" width="40" height="10" aria-hidden="true">
            <path d="M0 10C12 3 28 0 40 0C30 6 14 11 0 10Z" />
          </svg>
        </button>
      ))}
    </div>
  );
}

/** 오른쪽에서 여는 창. 초점 가두기와 Esc는 브라우저의 dialog가 맡는다. */
function SideWindow({ name, span, onClose, children }: { name: string; span: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  // 빠르게 두 번 닫아도 뒤로 가기는 한 번만 한다
  const closed = useRef(false);
  const close = () => {
    if (closed.current) return;
    closed.current = true;
    onClose();
  };
  // 화면에서 빠지기 전에 닫아야 초점이 눌렀던 버튼으로 돌아간다
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    document.documentElement.classList.add("ea-locked");
    return () => {
      document.documentElement.classList.remove("ea-locked");
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="ea-window"
      aria-label={name}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      // 새로 고침한 바로 뒤의 Esc처럼 막을 수 없이 닫히는 때가 있다. 주소와 스크롤 잠금도 함께 되돌린다.
      onClose={() => {
        if (!ref.current?.open) close();
      }}
      onClick={(event) => {
        if (event.target === ref.current) close();
      }}
    >
      <div className="ea-window-body">
        <div className="ea-window-bar">
          <span>{span}</span>
          <button type="button" className="ea-pill" onClick={close}>
            닫기
          </button>
        </div>
        <div className="ea-window-main">{children}</div>
      </div>
    </dialog>
  );
}

function Sheet({ exam, view, open }: { exam: PublicExam; view: ExamActivityView; open: (key: WindowKey) => void }) {
  const { submits } = view.steps;
  const [time, timeUnit] = longParts(view.seconds);
  const more = (key: WindowKey, text: string) => (
    <button type="button" className="ea-more" onClick={() => open(key)}>
      {text}
    </button>
  );
  return (
    <>
      <Section title="시험 경험" more={more("flow", "자세히 보기")}>
        <Flow view={view} />
      </Section>
      <div className="ea-two">
        <Section title={view.daily.length > 60 ? "주별 방문과 제출" : "날짜별 방문과 제출"} more={more("visit", "들어온 곳 보기")}>
          <DailyChart view={view} />
        </Section>
        <div>
          <Section title="점수와 시간">
            <div className="ea-pair">
              <Big name="평균 점수" value={view.score ?? "-"} unit={view.score === null ? "" : "점"} note={`${exam.fullScore}점 만점 · 답안지 ${submits}장`} />
              <Big name="보통 걸린 시간" value={time} unit={timeUnit} note={`${exam.minutes}분 가운데`} />
            </div>
          </Section>
          <Section title="이메일과 후원">
            <div className="ea-pair">
              <Big name="이메일 신청" value={view.mail} unit="회" note={`답안지 제출 ${submits}회 가운데`} />
              <Big name="후원 버튼" value={view.kofi} unit="회" note={`답안지 제출 ${submits}회 가운데`} />
            </div>
          </Section>
        </div>
      </div>
      <div className="ea-two">
        <Section title="멈춘 곳" more={more("flow", "자세히 보기")}>
          {view.left ? <StoppedAt exam={exam} view={view} /> : <p className="ea-note">시험 중에 나간 기록이 없어요.</p>}
        </Section>
        <div>
          <Section title="최근 응시" more={view.attempts.length ? more("list", "응시 모두 보기") : null}>
            {view.attempts.length ? <Attempts exam={exam} rows={view.attempts.slice(0, 5)} /> : <p className="ea-note">아직 시작한 기록이 없어요.</p>}
          </Section>
        </div>
      </div>
    </>
  );
}

export function ExamActivityScreen() {
  const { id = "" } = useParams();
  const exam = publicExam(id);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const inApp = (useLocation().state as { opened?: boolean } | null)?.opened === true;
  const span = SPANS.find((row) => row.key === params.get("span"))?.key ?? "30";
  const win = Object.keys(WINDOWS).find((key) => key === params.get("win")) as WindowKey | undefined;
  // 기간을 바꿔도 새 숫자가 올 때까지는 앞 기간의 숫자와 이름을 함께 둔다
  const [loaded, setLoaded] = useState<{ view: ExamActivityView; span: ExamSpan } | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!exam) return;
    let alive = true;
    setBusy(true);
    setFailed(false);
    teacherApi
      .examActivity(id, span)
      .then((view) => alive && setLoaded({ view, span }))
      .catch(() => alive && setFailed(true))
      .finally(() => alive && setBusy(false));
    return () => {
      alive = false;
    };
  }, [exam, id, span]);

  const change = (key: string, value: string | null, options: { replace?: boolean; state?: unknown } = {}) =>
    setParams((now) => {
      const next = new URLSearchParams(now);
      if (value === null) next.delete(key);
      else next.set(key, value);
      return next;
    }, options);
  // 창을 주소에 두어 휴대폰의 뒤로 가기로도 닫힌다
  const open = (key: WindowKey) => change("win", key, { state: { opened: true } });
  const close = () => (inApp ? void navigate(-1) : change("win", null, { replace: true }));

  const view = loaded?.view;
  // 보여 줄 숫자가 없으면 창을 주소에서도 지운다. 남겨 두면 기간을 바꿀 때 저절로 열린다.
  const stale = win !== undefined && (failed || (!busy && !view?.steps.visits));
  useEffect(() => {
    if (stale) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale]);
  return (
    <div className="ea">
      <ScreenTitle title="공개 시험 활동" />
      <Link className="lt-back" to="/teach/test">
        ← 시험 목록
      </Link>
      {!exam ? (
        <p className="tc-label">공개한 시험이 아니에요.</p>
      ) : (
        <>
          <div className="ea-head">
            <div>
              <h2 className="tc-title">공개 시험 활동</h2>
              <p>
                {exam.title} {view ? <span>{nowText(view.now)}</span> : null}
              </p>
            </div>
            <Choices label="기간" options={SPANS.map((row) => [row.key, row.label])} value={span} onPick={(next) => change("span", next, { replace: true })} />
          </div>
          {failed ? (
            <p role="alert">기록을 불러오지 못했어요. 새로 고쳐 주세요.</p>
          ) : loaded && view ? (
            <div className="ea-sheet" aria-busy={busy}>
              <p className="ea-lead">{leadText(exam, view, loaded.span)}</p>
              {view.steps.visits ? <Sheet exam={exam} view={view} open={open} /> : null}
              <p className="ea-foot">
                {view.since ? `${dayText(view.since)}부터 쌓인 기록이에요. ` : ""}날짜와 시각은 한국 시각이에요. 같은 사람이 다시 들어와도 새 방문으로 세요. 이름과 이메일 주소는 여기에 나오지 않아요.
              </p>
            </div>
          ) : (
            <p className="tc-label">기록을 불러오는 중이에요…</p>
          )}
          {win && !failed && loaded && view?.steps.visits ? (
            <SideWindow key={win} name={WINDOWS[win]} span={SPANS.find((row) => row.key === loaded.span)!.label} onClose={close}>
              {win === "flow" ? <FlowWindow exam={exam} view={view} /> : win === "visit" ? <VisitWindow view={view} /> : <ListWindow exam={exam} view={view} />}
            </SideWindow>
          ) : null}
        </>
      )}
    </div>
  );
}
