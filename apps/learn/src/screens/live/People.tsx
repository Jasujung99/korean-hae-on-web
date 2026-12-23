// 교사 화면 '사람'(사람 카드). 한 사람을 한 번 만들고, 소리 앱·해온 듣기 가운데 쓸 앱을 골라 링크를 보낸다.
// - 두 앱 모두 한 사람에 링크 하나, 끊기 전까지 여러 기기. 새 링크를 만들면 예전 링크와 연결된 기기가 끊긴다.
// - 소리 앱에는 학습 기록이, 해온 듣기에는 하루 횟수·한 달 글자 몫이 있다.
// - 몫은 전체 한도 안에서 나눠 준다. 합이 전체보다 적어도 되고, 넘게는 저장되지 않는다(계산식은 server/listen-quota.ts).
// - 링크 원문은 만들 때 한 번만 보여 준다. 교사 인증과 담당 사람 확인은 서버가 한다.
// - 되돌리기 어려운 일(종료·삭제·두 앱의 끊기와 새 링크)은 카드 안 작은 확인 칸에서 한 번 더 묻는다.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Link } from "react-router";
import type { ListenInviteView } from "../../../server/listen-invites.ts";
import { listenRoom, listenStartQuota, type ListenQuota, type ListenTotals } from "../../../server/listen-quota.ts";
import type { DictLanguage, InviteIssued, TeacherDevice, TeacherLearnerRow, TeacherView } from "../../../server/preview/contract.ts";
import { PreviewApiError, teacherApi } from "../../preview/api";
import { LANGUAGES } from "./DictInline";

/** 열어 둘 수 있는 듣기 링크 수(서버 LISTEN_ACTIVE_MAX). 안내 글에만 쓴다. */
const LISTEN_ACTIVE_MAX = 30;

const INVITE_LABEL: Record<TeacherLearnerRow["invite"]["status"], string> = {
  none: "초대 전",
  open: "링크 전달 대기",
  used: "연결됨",
  expired: "링크 만료",
  revoked: "끊음",
};

/** 사전 1·2 고르기 값을 목록으로. 사전 2가 없거나 사전 1과 같으면 하나만. */
function dictPair(first: DictLanguage, second: DictLanguage | ""): DictLanguage[] {
  return second && second !== first ? [first, second] : [first];
}

const dictKey = (value: string): DictLanguage => LANGUAGES.find((row) => row.key === value)?.key ?? "ru";
const dictLabel = (languages: DictLanguage[]) =>
  languages.map((key) => LANGUAGES.find((row) => row.key === key)?.label ?? key).join(" · ");
const number = (value: number) => value.toLocaleString("ko-KR");

function DictOptions({ except }: { except?: DictLanguage }) {
  return (
    <>
      {LANGUAGES.filter((row) => row.key !== except).map((row) => (
        <option key={row.key} value={row.key}>
          {row.label}
        </option>
      ))}
    </>
  );
}

function validDate(iso: string | null): Date | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** '12월 17일' */
function monthDay(iso: string | null): string | null {
  const date = validDate(iso);
  return date ? `${date.getMonth() + 1}월 ${date.getDate()}일` : null;
}

/** '오늘' · '어제' · '3일 전' · '12월 3일'. 달력 날짜로 센다. */
function dayText(iso: string): string {
  const date = validDate(iso);
  if (!date) return "";
  const midnight = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((midnight(new Date()) - midnight(date)) / 86_400_000);
  if (days <= 0) return "오늘";
  if (days === 1) return "어제";
  return days < 7 ? `${days}일 전` : (monthDay(iso) ?? "");
}

/** 오늘·어제는 시각까지 */
function openedText(iso: string): string {
  const day = dayText(iso);
  const date = validDate(iso);
  if (!date || (day !== "오늘" && day !== "어제")) return day;
  return `${day} ${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function errorText(error: unknown): string {
  const code = error instanceof PreviewApiError ? error.code : null;
  switch (code) {
    case "learner_archived":
      return "다시 연 뒤에 링크를 만들 수 있어요.";
    case "archive_first":
      return "진행 중인 사람은 먼저 종료해야 지울 수 있어요.";
    case "too_many_invites":
      return `열어 둔 듣기 링크가 ${LISTEN_ACTIVE_MAX}개예요. 쓰지 않는 링크를 끊은 뒤 열어 주세요.`;
    case "over_total":
      return "그사이 남은 몫이 바뀌었어요. 숫자를 다시 확인해 주세요.";
    case "already_open":
      return "이미 열려 있어요. 화면을 새로 불러왔어요.";
    case "sori_not_used":
      return "소리 앱을 쓰지 않는 사람이에요. 소리 앱 칸의 ‘열기’로 먼저 열어 주세요.";
    case "listen_not_ready":
      return "해온 듣기가 아직 준비되지 않았어요.";
    default:
      return "처리하지 못했어요. 다시 시도해 주세요.";
  }
}

// ---- 해온 듣기 링크 목록 ----

type ListenState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "off"; reason: "no_origin" | "not_ready" }
  | { kind: "ready"; totals: ListenTotals; invites: ListenInviteView[] };

function useListenInvites() {
  const [state, setState] = useState<ListenState>({ kind: "loading" });
  // 연달아 다시 받을 때 늦게 온 옛 응답이 새 목록을 덮지 않도록 마지막 요청만 반영한다.
  const latest = useRef(0);
  const load = useCallback(() => {
    const ticket = ++latest.current;
    teacherApi
      .listenInvites()
      .then((view) => {
        if (ticket !== latest.current) return;
        setState(view.enabled ? { kind: "ready", totals: view.totals, invites: view.invites } : { kind: "off", reason: view.reason });
      })
      .catch(() => {
        if (ticket === latest.current) setState({ kind: "failed" });
      });
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { state, load };
}

function ListenNote({ state, onRetry }: { state: ListenState; onRetry: () => void }) {
  if (state.kind === "failed") {
    return (
      <p className="acct-error" role="alert">
        해온 듣기 링크를 불러오지 못했어요.{" "}
        <button type="button" className="tc-ul ppl-inline-btn" onClick={onRetry}>
          다시 불러오기
        </button>
      </p>
    );
  }
  if (state.kind === "off") {
    return (
      <p className="small" role="status">
        {state.reason === "no_origin"
          ? "해온 듣기 주소가 정해지지 않아 듣기 링크는 꺼 두었어요."
          : "해온 듣기 표가 아직 데이터베이스에 없어요. 마이그레이션을 적용하면 열려요."}
      </p>
    );
  }
  return null;
}

// ---- 보낼 링크 ----

type Issued = {
  learnerId: string;
  /** add = 추가 칸 아래에, card = 그 사람 카드 안에 보여 준다. */
  from: "add" | "card";
  nickname: string;
  sori: (InviteIssued & { renewed: boolean }) | null;
  listen: { url: string; renewed: boolean; monthlyChars: number } | null;
  /** 함께 만들지 못한 링크와 까닭 */
  problems: string[];
};

/** '안내 글과 함께 복사'로 복사되는 글. 링크가 하나면 번호를 붙이지 않는다. */
function noticeFor(issued: Issued): string {
  const blocks: Array<{ title: string; body: string }> = [];
  if (issued.sori) {
    blocks.push({
      title: "소리 앱 연습",
      body: `${issued.sori.url}\n휴대폰과 컴퓨터에서 모두 열 수 있어요. 내 이름으로 기록이 쌓이니 다른 사람에게는 보내지 마세요.`,
    });
  }
  if (issued.listen) {
    blocks.push({
      title: "해온 듣기",
      body: `${issued.listen.url}\n글을 넣으면 이어서 읽어 줘요.${
        issued.listen.monthlyChars > 0 ? ` 한 달에 ${number(issued.listen.monthlyChars)}자까지 들을 수 있어요.` : ""
      }`,
    });
  }
  const numbered = blocks.length > 1;
  return [
    `${issued.nickname} 님, 해온 한국어에서 보내는 링크예요.`,
    ...blocks.map((block, index) => `${numbered ? `${index + 1}. ` : ""}${block.title}\n${block.body}`),
  ].join("\n\n");
}

function IssuedLinkRow({ app, note, url, copied, onCopy }: { app: string; note: string; url: string; copied: boolean; onCopy: () => void }) {
  return (
    <div className="ppl-issued-link">
      <p className="ppl-issued-app">
        <b>{app}</b> <span>{note}</span>
      </p>
      <div className="ppl-issued-copy">
        <input className="acct-link" readOnly value={url} aria-label={`${app} 링크`} onFocus={(event) => event.currentTarget.select()} />
        <button type="button" onClick={onCopy}>
          {copied ? "복사했어요" : "링크 복사"}
        </button>
      </div>
    </div>
  );
}

function IssuedPanel({ issued, onClose }: { issued: Issued; onClose: () => void }) {
  const [copied, setCopied] = useState<"sori" | "listen" | "notice" | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const copy = async (key: "sori" | "listen" | "notice", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setCopyFailed(false);
    } catch {
      setCopied(null);
      setCopyFailed(true);
    }
  };
  const hasLink = Boolean(issued.sori || issued.listen);
  const notice = hasLink ? noticeFor(issued) : "";
  return (
    <div className="acct-issued ppl-issued" role="status" aria-label={`${issued.nickname} 님에게 보낼 링크`}>
      <p>
        <b>{issued.nickname}</b>
        {hasLink ? " 님에게 보낼 링크예요. 평소 쓰는 메신저로 보내 주세요. 링크는 지금 한 번만 보여 줘요." : " 님을 추가했어요."}
      </p>
      {issued.sori ? (
        <IssuedLinkRow
          app="소리 앱"
          note={
            issued.sori.renewed
              ? "새 링크예요. 예전 링크와 연결된 기기는 이제 끊겼어요. 학습 기록은 그대로예요."
              : "끊기 전까지 여러 기기에서 열 수 있어요"
          }
          url={issued.sori.url}
          copied={copied === "sori"}
          onCopy={() => void copy("sori", issued.sori!.url)}
        />
      ) : null}
      {issued.listen ? (
        <IssuedLinkRow
          app="해온 듣기"
          note={
            issued.listen.renewed
              ? "새 링크예요. 예전 링크와 그 링크로 연 기기는 이제 끊겼어요. 쓴 양과 저장한 목소리는 그대로예요."
              : `끊기 전까지 여러 기기에서 열 수 있어요 · 한 달 ${number(issued.listen.monthlyChars)}자`
          }
          url={issued.listen.url}
          copied={copied === "listen"}
          onCopy={() => void copy("listen", issued.listen!.url)}
        />
      ) : null}
      {issued.problems.map((text) => (
        <p key={text} className="acct-error">
          {text}
        </p>
      ))}
      {copyFailed ? <p className="acct-error">복사하지 못했어요. 링크 칸을 눌러 직접 복사해 주세요.</p> : null}
      {hasLink ? (
        <details className="ppl-notice">
          <summary>함께 복사되는 안내 글 보기</summary>
          <pre>{notice}</pre>
        </details>
      ) : null}
      <div className="ppl-issued-actions">
        {hasLink ? (
          <button type="button" className="primary" onClick={() => void copy("notice", notice)}>
            {copied === "notice" ? "안내 글을 복사했어요" : "안내 글과 함께 복사"}
          </button>
        ) : null}
        <button type="button" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}

// ---- 듣기 분량(몫) ----

/** 숫자 아닌 글자를 지운다. 비었으면 null */
function readCount(text: string): number | null {
  const digits = text.replace(/[^0-9]/g, "").slice(0, 7);
  return digits ? Number(digits) : null;
}

/** 쉼표를 붙여 보여 주는 숫자 칸. 가운데를 고쳐도 커서가 끝으로 튀지 않게, 커서 오른쪽 숫자 수를 지켜 준다. */
function CountInput({
  value,
  onChange,
  inputRef,
  ...rest
}: {
  value: number | null;
  onChange: (value: number | null) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
} & Pick<ComponentProps<"input">, "id" | "aria-invalid" | "aria-describedby">) {
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  // 값이 그대로여도(쉼표만 지웠을 때) 커서를 다시 놓도록 매번 새 객체를 둔다.
  const [caret, setCaret] = useState<{ digitsAfter: number } | null>(null);
  useLayoutEffect(() => {
    const input = ref.current;
    if (!caret || !input || document.activeElement !== input) return;
    let at = input.value.length;
    for (let left = caret.digitsAfter; at > 0 && left > 0; at -= 1) if (/[0-9]/.test(input.value[at - 1]!)) left -= 1;
    // 쉼표 바로 뒤라면 앞으로 옮겨, 이어 지우면 숫자가 지워지게 한다.
    if (input.value[at - 1] === ",") at -= 1;
    input.setSelectionRange(at, at);
  }, [caret, ref]);
  return (
    <input
      {...rest}
      ref={ref}
      inputMode="numeric"
      autoComplete="off"
      value={value === null ? "" : number(value)}
      onChange={(event) => {
        const { value: text, selectionStart } = event.target;
        setCaret({ digitsAfter: text.slice(selectionStart ?? text.length).replace(/[^0-9]/g, "").length });
        onChange(readCount(text));
      }}
    />
  );
}

function StepField({
  label,
  unit,
  step,
  max,
  value,
  onChange,
  hint,
  strong,
  inputRef,
}: {
  label: string;
  unit: string;
  step: number;
  max: number;
  value: number | null;
  onChange: (value: number | null) => void;
  hint: string;
  strong: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const id = useId();
  const over = value === null || value > max;
  return (
    <div className="ppl-step">
      <label htmlFor={id}>{label}</label>
      <div className="ppl-step-row">
        <button type="button" aria-label={`${label} ${number(step)}${unit} 줄이기`} disabled={!value} onClick={() => onChange(Math.max(0, (value ?? 0) - step))}>
          −
        </button>
        <span className="ppl-step-box">
          <CountInput inputRef={inputRef} id={id} value={value} aria-invalid={over} aria-describedby={`${id}-hint`} onChange={onChange} />
          <span aria-hidden="true">{unit}</span>
        </span>
        <button
          type="button"
          aria-label={`${label} ${number(step)}${unit} 늘리기`}
          disabled={value !== null && value >= max}
          onClick={() => onChange(Math.min(max, (value ?? 0) + step))}
        >
          +
        </button>
      </div>
      <p id={`${id}-hint`} className={strong ? "ppl-step-hint is-strong" : "ppl-step-hint"} aria-live="polite">
        {hint}
      </p>
    </div>
  );
}

/** 카드 안 '분량 정하기' 칸. 듣기를 처음 열거나 다시 열 때도 같은 칸을 쓴다. */
function QuotaForm({
  label,
  action,
  totals,
  current,
  start,
  used,
  busy,
  onSave,
  onCancel,
}: {
  label: string;
  action: string;
  totals: ListenTotals;
  /** 지금 열린 링크의 몫. 새로 여는 것이면 null */
  current: ListenQuota | null;
  start: ListenQuota;
  used: { today: number; month: number };
  busy: boolean;
  onSave: (quota: ListenQuota) => void;
  onCancel: () => void;
}) {
  const [day, setDay] = useState<number | null>(start.dailyRequests);
  const [month, setMonth] = useState<number | null>(start.monthlyChars);
  const firstRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    firstRef.current?.focus();
  }, []);
  const room = listenRoom(totals, current);
  const ok = day !== null && month !== null && day <= room.dailyRequests && month <= room.monthlyChars;

  const dayHint =
    day === null
      ? "숫자를 넣어 주세요."
      : day > room.dailyRequests
        ? `전체 ${number(totals.dailyRequests)}회를 넘어요. ${number(room.dailyRequests)}회까지 줄 수 있어요.`
        : day === 0
          ? "0회로 두면 새 소리를 만들 수 없어요."
          : day <= used.today
            ? `오늘 이미 ${number(used.today)}회를 썼어요. 저장하면 오후 5시쯤부터 다시 만들 수 있어요.`
            : `${number(room.dailyRequests)}회까지 줄 수 있어요.`;
  const monthHint =
    month === null
      ? "숫자를 넣어 주세요."
      : month > room.monthlyChars
        ? `전체 ${number(totals.monthlyChars)}자를 넘어요. ${number(room.monthlyChars)}자까지 줄 수 있어요.`
        : month === 0
          ? "0자로 두면 새 소리를 만들 수 없어요."
          : month <= used.month
            ? `이번 달에 이미 ${number(used.month)}자를 썼어요. 저장하면 다음 달 1일부터 다시 만들 수 있어요.`
            : `${number(room.monthlyChars)}자까지 줄 수 있어요.`;

  let after = "숫자를 고치면 저장할 수 있어요.";
  if (ok) {
    const leftDay = totals.dailyRequests - totals.assignedDaily + (current?.dailyRequests ?? 0) - day;
    const leftMonth = totals.monthlyChars - totals.assignedMonthly + (current?.monthlyChars ?? 0) - month;
    after =
      leftDay < 0 || leftMonth < 0
        ? "저장해도 나눠 준 몫이 아직 전체보다 많아요. 다른 학습자 몫도 줄여 주세요."
        : `저장하면 하루 ${number(leftDay)}회, 한 달 ${number(leftMonth)}자가 안 나눠 준 몫으로 남아요.`;
  }

  return (
    <form
      className="ppl-ask"
      aria-label={label}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (ok && !busy) onSave({ dailyRequests: day, monthlyChars: month });
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <StepField
        label="하루에 만들 수 있는 횟수"
        unit="회"
        step={5}
        max={room.dailyRequests}
        value={day}
        onChange={setDay}
        hint={dayHint}
        strong={day === null || day > room.dailyRequests || day <= used.today}
        inputRef={firstRef}
      />
      <StepField
        label="한 달에 만들 수 있는 글자"
        unit="자"
        step={5000}
        max={room.monthlyChars}
        value={month}
        onChange={setMonth}
        hint={monthHint}
        strong={month === null || month > room.monthlyChars || month <= used.month}
      />
      <p className="ppl-quota-after" role="status">
        {after}
      </p>
      <div className="ppl-ask-actions">
        <button type="button" disabled={busy} onClick={onCancel}>
          취소
        </button>
        <button type="submit" className="primary" disabled={busy || !ok}>
          {action}
        </button>
      </div>
    </form>
  );
}

const percent = (part: number, whole: number) => `${whole > 0 ? Math.min(100, Math.round((part / whole) * 100)) : 0}%`;

function Meter({ part, whole }: { part: number; whole: number }) {
  return (
    <span className="ppl-meter" aria-hidden="true">
      <i style={{ width: percent(part, whole) }} />
    </span>
  );
}

/** 카드 위 요약: 전체 한도 가운데 얼마나 나눠 줬는지 */
function ListenTotalsStrip({ totals }: { totals: ListenTotals }) {
  const item = (label: string, assigned: number, total: number, unit: string) => (
    <div className="ppl-total">
      <p>
        <span>
          {label}{" "}
          <b>
            {number(assigned)} / {number(total)}
            {unit}
          </b>
        </span>
        <small>
          {assigned > total ? `전체보다 ${number(assigned - total)}${unit} 많아요` : `안 나눠 준 몫 ${number(total - assigned)}${unit}`}
        </small>
      </p>
      <Meter part={assigned} whole={total} />
    </div>
  );
  return (
    <section className="ppl-totals" aria-label="해온 듣기에 나눠 준 분량">
      <div className="ppl-totals-head">
        <h3>해온 듣기에 나눠 준 분량</h3>
        <span>
          실제로 쓴 양: 오늘 {number(totals.usedToday)}회 · 이번 달 {number(totals.usedMonth)}자
        </span>
      </div>
      <div className="ppl-totals-row">
        {item("하루", totals.assignedDaily, totals.dailyRequests, "회")}
        {item("한 달", totals.assignedMonthly, totals.monthlyChars, "자")}
      </div>
    </section>
  );
}

// ---- 사람 추가 ----

function listenProblem(error: unknown): string {
  return error instanceof PreviewApiError && error.code === "too_many_invites"
    ? `열어 둔 듣기 링크가 ${LISTEN_ACTIVE_MAX}개라 해온 듣기 링크는 만들지 못했어요. 쓰지 않는 링크를 끊은 뒤 카드에서 열어 주세요.`
    : error instanceof PreviewApiError && error.code === "over_total"
      ? "그사이 남은 몫이 바뀌어 해온 듣기 링크는 만들지 못했어요. 카드의 ‘열기’에서 분량을 다시 정해 주세요."
      : "해온 듣기 링크를 만들지 못했어요. 카드의 ‘열기’로 다시 만들어 주세요.";
}

function AddPerson({ listen, onAdded }: { listen: ListenState; onAdded: (issued: Issued) => void }) {
  const [nickname, setNickname] = useState("");
  const [classLabel, setClassLabel] = useState("");
  // 쓸 앱 기본값: 소리 앱만(2026-12-18 사용자 결정).
  const [useSori, setUseSori] = useState(true);
  const [useListen, setUseListen] = useState(false);
  // 손대지 않은 동안(undefined)은 남은 몫에 맞춘 처음 값을 보여 준다.
  const [dayDraft, setDayDraft] = useState<number | null | undefined>(undefined);
  const [monthDraft, setMonthDraft] = useState<number | null | undefined>(undefined);
  const [homeLanguage, setHomeLanguage] = useState("");
  const [dict1, setDict1] = useState<DictLanguage>("ru");
  const [dict2, setDict2] = useState<DictLanguage | "">("");
  const [isTest, setIsTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const listenReady = listen.kind === "ready";
  const room = listen.kind === "ready" ? listenRoom(listen.totals, null) : null;
  const start = listen.kind === "ready" ? listenStartQuota(listen.totals) : null;
  const day = dayDraft === undefined ? (start?.dailyRequests ?? null) : dayDraft;
  const month = monthDraft === undefined ? (start?.monthlyChars ?? null) : monthDraft;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = nickname.trim();
    if (!name) {
      setMessage("이름이나 별칭을 넣어 주세요.");
      return;
    }
    const wantListen = useListen && listenReady;
    if (wantListen && room) {
      if (day === null || month === null) {
        setMessage("하루 횟수와 한 달 글자를 숫자로 넣어 주세요.");
        return;
      }
      if (day > room.dailyRequests || month > room.monthlyChars) {
        setMessage(`남은 몫을 넘어요. 하루 ${number(room.dailyRequests)}회, 한 달 ${number(room.monthlyChars)}자까지 줄 수 있어요.`);
        return;
      }
    }
    if (!useSori && !wantListen) {
      setMessage("쓸 앱을 하나 이상 골라 주세요.");
      return;
    }
    setBusy(true);
    setMessage(null);
    let id: string;
    try {
      ({ id } = await teacherApi.addLearner({
        nickname: name,
        classLabel: classLabel.trim(),
        usesSori: useSori,
        homeLanguage: homeLanguage.trim() || null,
        dictLanguages: dictPair(dict1, dict2),
        isTest: useSori && isTest,
      }));
    } catch {
      setMessage("사람을 추가하지 못했어요. 다시 시도해 주세요.");
      setBusy(false);
      return;
    }
    const issued: Issued = { learnerId: id, from: "add", nickname: name, sori: null, listen: null, problems: [] };
    if (useSori) {
      try {
        issued.sori = { ...(await teacherApi.invite(id)), renewed: false };
      } catch {
        issued.problems.push("소리 앱 링크를 만들지 못했어요. 카드의 ⋯ 메뉴에서 다시 만들어 주세요.");
      }
    }
    if (wantListen && day !== null && month !== null) {
      try {
        const result = await teacherApi.addListenInvite(id, { dailyRequests: day, monthlyChars: month });
        issued.listen = { url: result.url, renewed: false, monthlyChars: month };
      } catch (error) {
        issued.problems.push(listenProblem(error));
      }
    }
    setNickname("");
    setClassLabel("");
    setHomeLanguage("");
    setDict1("ru");
    setDict2("");
    setIsTest(false);
    setUseSori(true);
    setUseListen(false);
    setDayDraft(undefined);
    setMonthDraft(undefined);
    setBusy(false);
    onAdded(issued);
  };

  return (
    <form className="ppl-add" onSubmit={(event) => void submit(event)} noValidate aria-label="사람 추가">
      <label className="acct-field">
        <span>이름이나 별칭</span>
        <input value={nickname} maxLength={40} onChange={(event) => setNickname(event.target.value)} placeholder="알렉세이" />
      </label>
      <label className="acct-field">
        <span>반</span>
        <input value={classLabel} maxLength={40} onChange={(event) => setClassLabel(event.target.value)} placeholder="화목 저녁반" />
      </label>
      <fieldset className="ppl-apps">
        <legend>쓸 앱</legend>
        <div className="ppl-apps-row">
          <label className="acct-check">
            <input type="checkbox" checked={useSori} onChange={(event) => setUseSori(event.target.checked)} />
            <span>소리 앱</span>
          </label>
          <label className="acct-check">
            <input
              type="checkbox"
              checked={useListen && listenReady}
              disabled={!listenReady}
              onChange={(event) => setUseListen(event.target.checked)}
            />
            <span>
              해온 듣기
            </span>
          </label>
        </div>
      </fieldset>
      {useSori ? (
        <>
          <label className="acct-field ppl-narrow">
            <span>모어</span>
            <input value={homeLanguage} maxLength={40} onChange={(event) => setHomeLanguage(event.target.value)} placeholder="적지 않음" />
          </label>
          <label className="acct-field ppl-narrow">
            <span>사전 1</span>
            <select
              value={dict1}
              onChange={(event) => {
                const next = dictKey(event.target.value);
                setDict1(next);
                if (dict2 === next) setDict2("");
              }}
            >
              <DictOptions />
            </select>
          </label>
          <label className="acct-field ppl-narrow">
            <span>사전 2</span>
            <select value={dict2} onChange={(event) => setDict2(event.target.value ? dictKey(event.target.value) : "")}>
              <option value="">없음</option>
              <DictOptions except={dict1} />
            </select>
          </label>
          <label className="acct-check">
            <input type="checkbox" checked={isTest} onChange={(event) => setIsTest(event.target.checked)} />
            <span>시험용</span>
          </label>
        </>
      ) : null}
      {useListen && room ? (
        <div className="ppl-add-quota">
          <label className="acct-field">
            <span>하루 횟수 ({number(room.dailyRequests)}회까지)</span>
            <CountInput value={day} onChange={setDayDraft} />
          </label>
          <label className="acct-field">
            <span>한 달 글자 ({number(room.monthlyChars)}자까지)</span>
            <CountInput value={month} onChange={setMonthDraft} />
          </label>
        </div>
      ) : null}
      <button type="submit" className="primary ppl-add-submit" disabled={busy}>
        {busy ? "추가하는 중…" : "추가하고 링크 받기"}
      </button>
      {message ? (
        <p className="acct-error" role="alert">
          {message}
        </p>
      ) : null}
    </form>
  );
}

// ---- '⋯' 관리 메뉴 ----

type MenuAction = { key: string; label: string; onSelect: () => void; danger?: boolean };

/**
 * 카드 머리의 '⋯' 관리 메뉴. 무리(소리 앱·해온 듣기·그 밖)마다 칸막이로 나누고,
 * 되돌리기 어려운 일(종료·삭제)은 맨 아래 칸막이 밑에 둔다. 화면 기준(fixed)으로 띄워 화면 안에 들어오게 자리를 잡는다.
 */
function ManageMenu({
  label,
  menuId,
  disabled,
  groups,
  risky,
}: {
  label: string;
  menuId: string;
  disabled: boolean;
  groups: MenuAction[][];
  risky: MenuAction[];
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    setPlace(null);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  const items = () => [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];

  useLayoutEffect(() => {
    if (!open) return;
    const button = buttonRef.current;
    const menu = menuRef.current;
    if (!button || !menu) return;
    const gap = 4;
    const edge = 8;
    const at = button.getBoundingClientRect();
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    const viewW = document.documentElement.clientWidth || window.innerWidth;
    const viewH = window.innerHeight;
    // 버튼 오른쪽 끝에 맞추되 화면 밖으로 나가지 않게 한다. 아래 자리가 모자라면 위로 연다.
    const left = Math.max(edge, Math.min(at.right - width, viewW - width - edge));
    const below = at.bottom + gap;
    const top = below + height > viewH - edge && at.top - gap - height >= edge ? at.top - gap - height : below;
    setPlace({ top, left });
  }, [open]);

  // 자리를 잡고 보이게 된 뒤에 첫 항목으로 초점을 옮긴다(숨긴 채로는 초점이 가지 않는다).
  useEffect(() => {
    if (open && place) items()[0]?.focus({ preventScroll: true });
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent | MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      close(false);
    };
    const onMove = () => close(false);
    document.addEventListener("mousedown", onPointer);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, close]);

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const list = items();
    const index = list.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      list[(index + 1) % list.length]?.focus({ preventScroll: true });
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      list[(index - 1 + list.length) % list.length]?.focus({ preventScroll: true });
    } else if (event.key === "Home") {
      event.preventDefault();
      list[0]?.focus({ preventScroll: true });
    } else if (event.key === "End") {
      event.preventDefault();
      list[list.length - 1]?.focus({ preventScroll: true });
    } else if (event.key === "Tab") {
      close(false);
    }
  };

  const item = (action: MenuAction) => (
    <li role="none" key={action.key}>
      <button
        type="button"
        role="menuitem"
        className={action.danger ? "acct-menu-item danger" : "acct-menu-item"}
        disabled={disabled}
        onClick={() => {
          close(true);
          action.onSelect();
        }}
      >
        {action.label}
      </button>
    </li>
  );

  const filled = groups.filter((group) => group.length > 0);

  return (
    <span className="acct-more-wrap">
      <button
        ref={buttonRef}
        type="button"
        className="acct-more"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : setOpen(true))}
        onKeyDown={(event) => {
          if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <circle cx="4" cy="10" r="1.7" />
          <circle cx="10" cy="10" r="1.7" />
          <circle cx="16" cy="10" r="1.7" />
        </svg>
      </button>
      {open ? (
        <ul
          ref={menuRef}
          id={menuId}
          className="acct-menu"
          role="menu"
          aria-label={label}
          onKeyDown={onKeyDown}
          style={place ? { top: place.top, left: place.left } : { visibility: "hidden", top: 0, left: 0 }}
        >
          {filled.map((group, index) => (
            <GroupItems key={group[0]!.key} divider={index > 0}>
              {group.map(item)}
            </GroupItems>
          ))}
          {risky.length > 0 ? (
            <>
              <li role="separator" className="acct-menu-divider" />
              <li role="presentation" className="acct-menu-caption">
                되돌리기 어려운 일
              </li>
              {risky.map(item)}
            </>
          ) : null}
        </ul>
      ) : null}
    </span>
  );
}

function GroupItems({ divider, children }: { divider: boolean; children: ReactNode }) {
  return (
    <>
      {divider ? <li role="separator" className="acct-menu-divider" /> : null}
      {children}
    </>
  );
}

// ---- 카드 안 확인 칸 ----

function Ask({
  label,
  action,
  danger = false,
  busy,
  disabled = false,
  onConfirm,
  onCancel,
  children,
}: {
  label: string;
  action: string;
  danger?: boolean;
  busy: boolean;
  disabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // 열리면 적을 칸이 있으면 그곳으로, 없으면 '취소'로 초점을 옮긴다(실수로 바로 확정하지 않도록).
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('input:not([type="checkbox"]), .ppl-ask-cancel')?.focus();
  }, []);
  return (
    <div
      ref={ref}
      className="ppl-ask"
      role="group"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      {children}
      <div className="ppl-ask-actions">
        <button type="button" className="ppl-ask-cancel" disabled={busy} onClick={onCancel}>
          취소
        </button>
        <button type="button" className={danger ? "ppl-danger" : "primary"} disabled={busy || disabled} onClick={onConfirm}>
          {action}
        </button>
      </div>
    </div>
  );
}

type PersonPatch = Parameters<typeof teacherApi.updateLearner>[1];

function EditPerson({
  row,
  busy,
  onSave,
  onCancel,
}: {
  row: TeacherLearnerRow;
  busy: boolean;
  onSave: (patch: PersonPatch) => void;
  onCancel: () => void;
}) {
  const [nickname, setNickname] = useState(row.nickname);
  const [classLabel, setClassLabel] = useState(row.classLabel ?? "");
  const [homeLanguage, setHomeLanguage] = useState(row.homeLanguage ?? "");
  const [dict1, setDict1] = useState<DictLanguage>(row.dictLanguages[0] ?? "ru");
  const [dict2, setDict2] = useState<DictLanguage | "">(row.dictLanguages[1] ?? "");
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const name = nickname.trim();
    if (!name) {
      setError("이름이나 별칭을 넣어 주세요.");
      return;
    }
    const patch: PersonPatch = {};
    if (name !== row.nickname) patch.nickname = name;
    if (classLabel.trim() !== (row.classLabel ?? "")) patch.classLabel = classLabel.trim();
    if (homeLanguage.trim() !== (row.homeLanguage ?? "")) patch.homeLanguage = homeLanguage.trim() || null;
    if (row.usesSori) {
      const next = dictPair(dict1, dict2);
      if (next.join() !== row.dictLanguages.join()) patch.dictLanguages = next;
    }
    if (Object.keys(patch).length === 0) {
      onCancel();
      return;
    }
    onSave(patch);
  };

  return (
    <form
      className="ppl-ask"
      aria-label={`${row.nickname} 정보 고치기`}
      noValidate
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <div className="ppl-fields">
        <label className="acct-field">
          <span>이름이나 별칭</span>
          <input ref={firstRef} value={nickname} maxLength={40} onChange={(event) => setNickname(event.target.value)} />
        </label>
        <label className="acct-field">
          <span>반</span>
          <input value={classLabel} maxLength={40} onChange={(event) => setClassLabel(event.target.value)} placeholder="적지 않음" />
        </label>
        <label className="acct-field">
          <span>모어</span>
          <input value={homeLanguage} maxLength={40} onChange={(event) => setHomeLanguage(event.target.value)} placeholder="적지 않음" />
        </label>
        {row.usesSori ? (
          <>
            <label className="acct-field">
              <span>사전 1</span>
              <select
                value={dict1}
                onChange={(event) => {
                  const next = dictKey(event.target.value);
                  setDict1(next);
                  if (dict2 === next) setDict2("");
                }}
              >
                <DictOptions />
              </select>
            </label>
            <label className="acct-field">
              <span>사전 2</span>
              <select value={dict2} onChange={(event) => setDict2(event.target.value ? dictKey(event.target.value) : "")}>
                <option value="">없음</option>
                <DictOptions except={dict1} />
              </select>
            </label>
          </>
        ) : null}
      </div>
      {error ? (
        <p className="acct-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="ppl-ask-actions">
        <button type="button" disabled={busy} onClick={onCancel}>
          취소
        </button>
        <button type="submit" className="primary" disabled={busy}>
          저장
        </button>
      </div>
    </form>
  );
}

function OpenSori({
  row,
  busy,
  onOpen,
  onCancel,
}: {
  row: TeacherLearnerRow;
  busy: boolean;
  onOpen: (input: { dictLanguages: DictLanguage[]; homeLanguage: string | null }) => void;
  onCancel: () => void;
}) {
  const [dict1, setDict1] = useState<DictLanguage>(row.dictLanguages[0] ?? "ru");
  const [dict2, setDict2] = useState<DictLanguage | "">(row.dictLanguages[1] ?? "");
  const [homeLanguage, setHomeLanguage] = useState(row.homeLanguage ?? "");
  const firstRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    firstRef.current?.focus();
  }, []);
  return (
    <form
      className="ppl-ask"
      aria-label={`${row.nickname} 소리 앱 열기`}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        onOpen({ dictLanguages: dictPair(dict1, dict2), homeLanguage: homeLanguage.trim() || null });
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel();
        }
      }}
    >
      <p>소리 앱 초대 링크를 만들어요. 사전 언어를 골라 주세요.</p>
      <div className="ppl-fields">
        <label className="acct-field">
          <span>사전 1</span>
          <select
            ref={firstRef}
            value={dict1}
            onChange={(event) => {
              const next = dictKey(event.target.value);
              setDict1(next);
              if (dict2 === next) setDict2("");
            }}
          >
            <DictOptions />
          </select>
        </label>
        <label className="acct-field">
          <span>사전 2</span>
          <select value={dict2} onChange={(event) => setDict2(event.target.value ? dictKey(event.target.value) : "")}>
            <option value="">없음</option>
            <DictOptions except={dict1} />
          </select>
        </label>
        <label className="acct-field">
          <span>모어</span>
          <input value={homeLanguage} maxLength={40} onChange={(event) => setHomeLanguage(event.target.value)} placeholder="적지 않음" />
        </label>
      </div>
      <div className="ppl-ask-actions">
        <button type="button" disabled={busy} onClick={onCancel}>
          취소
        </button>
        <button type="submit" className="primary" disabled={busy}>
          열고 링크 받기
        </button>
      </div>
    </form>
  );
}

// ---- 카드 ----

/** 카드 첫머리의 연결 상태. 72시간짜리 옛 링크로 연결한 기기는 그 연결이 끝날 때까지만 쓴다. */
function soriLinkText({ invite, devices }: TeacherLearnerRow): string {
  if (devices.length > 0 && (invite.status === "expired" || invite.status === "revoked")) return "예전 링크로 연결됨";
  if (invite.status === "open" && invite.expiresAt) return `${INVITE_LABEL.open} · ${monthDay(invite.expiresAt)}까지`;
  return INVITE_LABEL[invite.status];
}

const DEVICES_SHOWN = 10;

/** 소리 앱 칸의 접속 기기. 평소에는 최근 기기 한 줄, 누르면 목록이 펼쳐진다. */
function Devices({ name, devices }: { name: string; devices: TeacherDevice[] }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const latest = devices[0];
  if (!latest) return null;
  const others = devices.length > 1 ? ` 외 ${devices.length - 1}대` : "";
  const text = open ? `기기 ${devices.length}대` : `${latest.label}${others} · ${dayText(latest.lastOpenedAt)}`;
  const hidden = devices.length - DEVICES_SHOWN;
  return (
    <div className="ppl-devices">
      <button
        type="button"
        className="ppl-devices-btn"
        aria-label={`${name} 접속 기기: ${text}`}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{text}</span>
        <span className="ppl-devices-mark" aria-hidden="true" />
      </button>
      {open ? (
        <ul id={listId} className="ppl-devices-list" aria-label={`${name} 접속 기기`}>
          {devices.slice(0, DEVICES_SHOWN).map((device, index) => (
            <li key={`${device.connectedAt}-${index}`} className={device.recent ? undefined : "is-old"}>
              <span>{device.label}</span>
              <span>{openedText(device.lastOpenedAt)}</span>
              <span className="ppl-devices-since">{monthDay(device.connectedAt)} 연결</span>
            </li>
          ))}
          {hidden > 0 ? <li className="is-old">그 밖에 {hidden}대</li> : null}
        </ul>
      ) : null}
    </div>
  );
}

function SoriBlock({ row }: { row: TeacherLearnerRow }) {
  const last = monthDay(row.summary.lastActive);
  const parts =
    row.status === "archived"
      ? ["종료함", last ? `${last} 마지막 학습` : "학습 기록 없음"]
      : [
          soriLinkText(row),
          last ? `${last} 학습` : null,
        ];
  return (
    <div className="ppl-app is-sori">
      <span className="ppl-app-name">소리 앱</span>
      <span>{parts.filter(Boolean).join(" · ")}</span>
      <Devices name={row.nickname} devices={row.devices} />
      <span className="ppl-app-sub">사전 {dictLabel(row.dictLanguages)}</span>
    </div>
  );
}

/** 카드 듣기 칸 아래 한 줄. 멈춤 → 달 → 오늘 차례로 하나만 보여 준다. */
function listenNote(invite: ListenInviteView): string | null {
  const { dailyRequests, monthlyChars, usedToday, usedChars } = invite;
  if (dailyRequests === 0 || monthlyChars === 0) return "잠시 멈췄어요. 링크와 저장한 목소리는 그대로예요.";
  if (usedChars >= monthlyChars) return "이번 달 몫을 다 썼어요. 다음 달 1일에 다시 채워져요.";
  if (usedToday >= dailyRequests) return "오늘 몫을 다 썼어요. 오후 5시쯤 다시 채워져요.";
  if (usedChars >= monthlyChars * 0.9) return `이번 달 ${number(monthlyChars - usedChars)}자 남았어요.`;
  if (usedChars === 0 && !invite.lastUsedAt) return "아직 안 썼어요.";
  return null;
}

function ListenBlock({
  invite,
  name,
  open,
  busy,
  onToggle,
}: {
  invite: ListenInviteView;
  name: string;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
}) {
  const note = listenNote(invite);
  return (
    <div className="ppl-app is-listen">
      <div className="ppl-listen-head">
        <span className="ppl-app-name">해온 듣기</span>
        <button type="button" className="ppl-quota-btn" aria-label={`${name} 듣기 분량 정하기`} aria-expanded={open} disabled={busy} onClick={onToggle}>
          분량 정하기
        </button>
      </div>
      <p className="ppl-use">
        <span>오늘</span>
        <span>
          {number(invite.usedToday)} / {number(invite.dailyRequests)}회
        </span>
      </p>
      <Meter part={invite.usedToday} whole={invite.dailyRequests} />
      <p className="ppl-use">
        <span>이번 달</span>
        <span>
          {number(invite.usedChars)} / {number(invite.monthlyChars)}자
        </span>
      </p>
      <Meter part={invite.usedChars} whole={invite.monthlyChars} />
      {note ? <p className="ppl-listen-note">{note}</p> : null}
    </div>
  );
}

function OffBlock({
  text,
  detail,
  action,
  busy,
}: {
  text: string;
  detail?: string | null;
  action: { label: string; aria: string; onClick: () => void } | null;
  busy: boolean;
}) {
  return (
    <div className="ppl-app is-off">
      <span className="ppl-off-text">
        {text}
        {detail ? <small>{detail}</small> : null}
      </span>
      {action ? (
        <button type="button" className="ppl-open-btn" aria-label={action.aria} disabled={busy} onClick={action.onClick}>
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

type Panel = "edit" | "openSori" | "archive" | "delete" | "soriRotate" | "soriCut" | "listenRotate" | "listenCut" | "listenOpen" | "listenQuota";

function PersonCard({
  row,
  listen,
  totals,
  issued,
  onChanged,
  onIssued,
  onCloseIssued,
}: {
  row: TeacherLearnerRow;
  /** 이 사람의 해온 듣기 링크(끊은 것도). 없으면 null */
  listen: ListenInviteView | null;
  /** 해온 듣기 전체 한도와 나눠 준 몫. 목록을 받지 못했으면 null이고, 듣기 칸을 그리지 않는다. */
  totals: ListenTotals | null;
  issued: Issued | null;
  onChanged: () => void;
  onIssued: (issued: Issued) => void;
  onCloseIssued: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [cutListen, setCutListen] = useState(true);
  const [typed, setTyped] = useState("");
  const cardRef = useRef<HTMLElement>(null);
  const archived = row.status === "archived";
  const listenActive = totals !== null && listen?.status === "active";
  const name = row.nickname;

  const openPanel = (next: Panel) => {
    setMessage(null);
    setCutListen(true);
    setTyped("");
    setPanel(next);
  };
  const closePanel = () => {
    setPanel(null);
    cardRef.current?.querySelector<HTMLButtonElement>(panel === "listenQuota" ? ".ppl-quota-btn" : ".acct-more")?.focus();
  };

  const run = async (work: () => Promise<unknown>, after?: () => void): Promise<boolean> => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
      after?.();
      return true;
    } catch (error) {
      setMessage(errorText(error));
      return false;
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  const issue = (part: Pick<Issued, "sori" | "listen">) =>
    onIssued({ learnerId: row.id, from: "card", nickname: name, problems: [], ...part });

  // 끊을 것이 남아 있는지. 있으면 새 링크를 만들기 전에 한 번 더 묻는다.
  const soriLive = row.invite.status === "open" || row.invite.status === "used" || row.devices.length > 0;
  const inviteSori = () =>
    void run(async () => {
      issue({ sori: { ...(await teacherApi.invite(row.id)), renewed: soriLive }, listen: null });
    }, closePanel);
  const openListen = (quota: ListenQuota) =>
    void run(async () => {
      const result = await teacherApi.addListenInvite(row.id, quota);
      issue({ sori: null, listen: { url: result.url, renewed: false, monthlyChars: quota.monthlyChars } });
    }, closePanel);

  const soriItems: MenuAction[] =
    !archived && row.usesSori
      ? [
          {
            key: "invite",
            label: row.invite.status === "none" ? "소리 앱 링크 만들기" : "소리 앱 새 링크",
            onSelect: soriLive ? () => openPanel("soriRotate") : inviteSori,
          },
          ...(soriLive ? [{ key: "sori-cut", label: "소리 앱 끊기", onSelect: () => openPanel("soriCut") }] : []),
        ]
      : [];
  const listenItems: MenuAction[] = listenActive
    ? [
        ...(!archived ? [{ key: "listen-rotate", label: "듣기 새 링크", onSelect: () => openPanel("listenRotate") }] : []),
        { key: "listen-cut", label: "듣기 끊기", onSelect: () => openPanel("listenCut") },
      ]
    : [];
  const groups: MenuAction[][] = archived
    ? [[{ key: "reopen", label: "다시 열기", onSelect: () => void run(() => teacherApi.reopenLearner(row.id)) }], listenItems]
    : [soriItems, listenItems, [{ key: "edit", label: "정보 고치기", onSelect: () => openPanel("edit") }]];
  const risky: MenuAction[] = archived
    ? [{ key: "delete", label: "삭제", onSelect: () => openPanel("delete"), danger: true }]
    : [
        { key: "archive", label: "종료", onSelect: () => openPanel("archive") },
        ...(row.isTest ? [{ key: "delete", label: "삭제", onSelect: () => openPanel("delete"), danger: true }] : []),
      ];

  const sub = [row.classLabel, row.homeLanguage].filter(Boolean).join(" · ");
  const lost = [row.usesSori ? "소리 앱 학습 기록" : null, listen ? "해온 듣기 링크·쓴 양·저장한 목소리" : null].filter(Boolean);

  return (
    <article ref={cardRef} className={archived ? "ppl-card is-archived" : "ppl-card"} aria-labelledby={`ppl-name-${row.id}`}>
      <div className="ppl-card-head">
        <div className="ppl-card-who">
          <h3 id={`ppl-name-${row.id}`} className="ppl-name">
            {name}
            {row.isTest ? <span className="tc-pill">시험</span> : null}
          </h3>
          {sub ? <p className="ppl-meta">{sub}</p> : null}
        </div>
        <ManageMenu label={`${name} 관리`} menuId={`ppl-menu-${row.id}`} disabled={busy} groups={groups} risky={risky} />
      </div>

      {issued ? <IssuedPanel issued={issued} onClose={onCloseIssued} /> : null}

      {row.usesSori ? (
        <SoriBlock row={row} />
      ) : panel === "openSori" ? (
        <OpenSori
          row={row}
          busy={busy}
          onCancel={closePanel}
          onOpen={(input) =>
            void run(async () => {
              issue({ sori: { ...(await teacherApi.openSori(row.id, input)), renewed: false }, listen: null });
            }, closePanel)
          }
        />
      ) : (
        <OffBlock
          text="소리 앱 안 씀"
          busy={busy}
          action={archived ? null : { label: "열기", aria: `${name} 소리 앱 열기`, onClick: () => openPanel("openSori") }}
        />
      )}

      {!totals ? null : listen?.status === "active" ? (
        <>
          <ListenBlock
            invite={listen}
            name={name}
            open={panel === "listenQuota"}
            busy={busy}
            onToggle={() => (panel === "listenQuota" ? closePanel() : openPanel("listenQuota"))}
          />
          {panel === "listenQuota" ? (
            <QuotaForm
              label={`${name} 듣기 분량 정하기`}
              action="저장"
              totals={totals}
              current={listen}
              start={listen}
              used={{ today: listen.usedToday, month: listen.usedChars }}
              busy={busy}
              onCancel={closePanel}
              onSave={(quota) => void run(() => teacherApi.setListenQuota(listen.id, quota), closePanel)}
            />
          ) : null}
        </>
      ) : panel === "listenOpen" ? (
        <QuotaForm
          label={`${name} 해온 듣기 열기`}
          action="열고 링크 받기"
          totals={totals}
          current={null}
          start={listenStartQuota(totals)}
          used={{ today: listen?.usedToday ?? 0, month: listen?.usedChars ?? 0 }}
          busy={busy}
          onCancel={closePanel}
          onSave={openListen}
        />
      ) : (
        <OffBlock
          text={listen ? "해온 듣기 끊음" : "해온 듣기 안 씀"}
          detail={listen && listen.usedChars > 0 ? `이번 달 ${number(listen.usedChars)}자 썼어요` : null}
          busy={busy}
          action={
            archived
              ? null
              : listen
                ? { label: "다시 열기", aria: `${name} 해온 듣기 다시 열기`, onClick: () => openPanel("listenOpen") }
                : { label: "열기", aria: `${name} 해온 듣기 열기`, onClick: () => openPanel("listenOpen") }
          }
        />
      )}

      {panel === "edit" ? (
        <EditPerson row={row} busy={busy} onCancel={closePanel} onSave={(patch) => void run(() => teacherApi.updateLearner(row.id, patch), closePanel)} />
      ) : null}
      {panel === "soriRotate" ? (
        <Ask label={`${name} 소리 앱 새 링크 확인`} action="새 링크 만들기" busy={busy} onCancel={closePanel} onConfirm={inviteSori}>
          <p>소리 앱 새 링크를 만들까요?</p>
          <p className="ppl-ask-note">예전 링크와 연결된 기기가 끊겨요. 학습 기록은 그대로예요.</p>
        </Ask>
      ) : null}
      {panel === "soriCut" ? (
        <Ask
          label={`${name} 소리 앱 끊기 확인`}
          action="끊기"
          busy={busy}
          onCancel={closePanel}
          onConfirm={() => void run(() => teacherApi.cutSori(row.id), closePanel)}
        >
          <p>
            <b>{name}</b> 님의 소리 앱을 끊을까요?
          </p>
          <p className="ppl-ask-note">링크와 연결된 기기가 모두 끊겨요. 학습 기록은 남아요. 다시 쓰려면 소리 앱 새 링크를 보내 주세요.</p>
        </Ask>
      ) : null}
      {panel === "listenRotate" && listen ? (
        <Ask
          label={`${name} 듣기 새 링크 확인`}
          action="새 링크 만들기"
          busy={busy}
          onCancel={closePanel}
          onConfirm={() =>
            void run(async () => {
              const result = await teacherApi.rotateListenInvite(listen.id);
              issue({ sori: null, listen: { url: result.url, renewed: true, monthlyChars: listen.monthlyChars } });
            }, closePanel)
          }
        >
          <p>해온 듣기 새 링크를 만들까요?</p>
          <p className="ppl-ask-note">예전 링크와 그 링크로 연 기기가 끊겨요. 쓴 양과 저장한 목소리는 그대로예요.</p>
        </Ask>
      ) : null}
      {panel === "listenCut" && listen ? (
        <Ask
          label={`${name} 듣기 끊기 확인`}
          action="끊기"
          busy={busy}
          onCancel={closePanel}
          onConfirm={() => void run(() => teacherApi.revokeListenInvite(listen.id), closePanel)}
        >
          <p>
            <b>{name}</b> 님의 해온 듣기 링크를 끊을까요?
          </p>
          <p className="ppl-ask-note">이 링크로는 더 못 들어요. 쓴 양과 저장한 목소리는 남고, 나눠 준 몫은 돌아와요. 카드에서 다시 열 수 있어요. 30일 안에 다시 열지 않으면 만든 글과 소리가 지워져요.</p>
        </Ask>
      ) : null}
      {panel === "archive" ? (
        <Ask
          label={`${name} 종료 확인`}
          action="종료"
          busy={busy}
          onCancel={closePanel}
          onConfirm={() => void run(() => teacherApi.archiveLearner(row.id, { listen: listenActive && cutListen }), () => setPanel(null))}
        >
          <p>
            <b>{name}</b> {row.usesSori ? "님의 학습을 종료할까요?" : "님을 종료할까요?"}
          </p>
          <p className="ppl-ask-note">
            {row.usesSori
              ? "소리 앱 링크와 기기 연결이 모두 끊기고, 기록은 남아요. 나중에 다시 열 수 있어요."
              : "종료한 사람으로 옮겨요. 나중에 다시 열 수 있어요."}
          </p>
          {listenActive && listen ? (
            <label className="acct-check ppl-ask-check">
              <input type="checkbox" checked={cutListen} onChange={(event) => setCutListen(event.target.checked)} />
              <span>
                해온 듣기 링크도 끊기
                <small>이번 달 {number(listen.usedChars)}자 썼어요. 끊지 않으면 종료한 뒤에도 계속 들을 수 있어요.</small>
              </span>
            </label>
          ) : null}
        </Ask>
      ) : null}
      {panel === "delete" ? (
        <Ask
          label={`${name} 삭제 확인`}
          action="지우기"
          danger
          busy={busy}
          disabled={typed.trim() !== name}
          onCancel={closePanel}
          onConfirm={() => void run(() => teacherApi.deleteLearner(row.id), () => setPanel(null))}
        >
          <p>
            <b>{name}</b> 님을 지워요. 되돌릴 수 없어요.
          </p>
          {lost.length > 0 ? <p className="ppl-ask-note">{lost.join("과 ")}도 함께 지워져요.</p> : null}
          <label className="acct-field">
            <span>지우려면 이름을 그대로 적어 주세요</span>
            <input value={typed} maxLength={40} onChange={(event) => setTyped(event.target.value)} autoComplete="off" />
          </label>
        </Ask>
      ) : null}

      {message ? (
        <p className="acct-error" role="alert">
          {message}
        </p>
      ) : null}

      {row.usesSori ? (
        <Link className="tc-ul ppl-record" to={`/teach/detail?learner=${encodeURIComponent(row.id)}`}>
          기록 보기
        </Link>
      ) : null}
    </article>
  );
}

export function People({ view, reload }: { view: TeacherView; reload: () => void }) {
  const { state: listen, load: loadListen } = useListenInvites();
  const [issued, setIssued] = useState<Issued | null>(null);
  const reloadAll = useCallback(() => {
    reload();
    loadListen();
  }, [reload, loadListen]);

  const totals = listen.kind === "ready" ? listen.totals : null;
  const byLearner = new Map<string, ListenInviteView>();
  if (listen.kind === "ready") {
    for (const invite of listen.invites) if (invite.learnerId) byLearner.set(invite.learnerId, invite);
  }
  const active = view.learners.filter((row) => row.status !== "archived");
  const archived = view.learners.filter((row) => row.status === "archived");
  const card = (row: TeacherLearnerRow) => (
    <li key={row.id}>
      <PersonCard
        row={row}
        listen={byLearner.get(row.id) ?? null}
        totals={totals}
        issued={issued?.from === "card" && issued.learnerId === row.id ? issued : null}
        onChanged={reloadAll}
        onIssued={setIssued}
        onCloseIssued={() => setIssued(null)}
      />
    </li>
  );

  return (
    <section className="ppl" aria-labelledby="people-title">
      <div className="tc-head">
        <div>
          <p className="tc-label">선생님 화면</p>
          <h2 id="people-title" className="tc-title">
            학습자
          </h2>
        </div>
        <p className="tc-label">한 사람을 한 번만 만들고, 쓸 앱을 골라 링크를 보내요.</p>
      </div>
      <div className="tc-rule" />
      <AddPerson
        listen={listen}
        onAdded={(next) => {
          setIssued(next);
          reloadAll();
        }}
      />
      <ListenNote state={listen} onRetry={loadListen} />
      {issued?.from === "add" ? <IssuedPanel issued={issued} onClose={() => setIssued(null)} /> : null}
      {totals ? <ListenTotalsStrip totals={totals} /> : null}
      {view.learners.length === 0 ? (
        <p className="muted">아직 사람이 없어요. 위에서 이름을 넣고 쓸 앱을 골라 추가해 주세요.</p>
      ) : active.length === 0 ? (
        <p className="muted">진행 중인 사람이 없어요. 종료한 사람은 아래에서 다시 열 수 있어요.</p>
      ) : (
        <ul className="ppl-grid" aria-label="진행 중인 사람">
          {active.map(card)}
        </ul>
      )}
      {archived.length > 0 ? (
        <details className="ppl-archived">
          <summary>종료한 사람 {archived.length}명</summary>
          <ul className="ppl-grid" aria-label="종료한 사람">
            {archived.map(card)}
          </ul>
        </details>
      ) : null}
      <p className="small">
        소리 앱 링크와 해온 듣기 링크는 끊기 전까지 여러 기기에서 쓸 수 있어요. 새로 만들면 예전 링크와 연결된 기기는 바로 끊겨요. 해온
        듣기의 하루 횟수는 매일 오후 5시쯤, 한 달 글자는 매달 1일에 다시 채워지고, 한 번에 글 800자까지 만들어요. 열어 둘 수 있는 듣기 링크는 {LISTEN_ACTIVE_MAX}개까지예요. 링크를
        받은 사람이 실제 그 사람인지는 전달 과정에 달려 있어요. 소리 앱 초대 주소: {view.inviteOrigin}
      </p>
    </section>
  );
}
