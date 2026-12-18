// 교사 화면 '사람'(사람 카드). 한 사람을 한 번 만들고, 소리 앱·해온 듣기 가운데 쓸 앱을 골라 링크를 보낸다.
// - 소리 앱: 72시간·한 번 쓰는 초대 링크, 기기 연결, 학습 기록. 해온 듣기: 한 사람에 링크 하나, 한 달 12,000자, 끊기 전까지 여러 기기.
// - 링크 원문은 만들 때 한 번만 보여 준다. 교사 인증과 담당 사람 확인은 서버가 한다.
// - 되돌리기 어려운 일(종료·삭제·기기 끊기·듣기 끊기·듣기 새 링크)은 카드 안 작은 확인 칸에서 한 번 더 묻는다.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router";
import type { ListenInviteView } from "../../../server/listen-invites.ts";
import type { DictLanguage, InviteIssued, TeacherLearnerRow, TeacherView } from "../../../server/preview/contract.ts";
import { PreviewApiError, teacherApi } from "../../preview/api";
import { LANGUAGES } from "./DictInline";

/** 해온 듣기 한 사람의 한 달 한도(서버 LISTEN_MONTHLY_CHARS)와 열어 둘 수 있는 링크 수(LISTEN_ACTIVE_MAX). 안내 글에만 쓴다. */
const LISTEN_MONTHLY_TEXT = "12,000자";
const LISTEN_ACTIVE_MAX = 30;

const INVITE_LABEL: Record<TeacherLearnerRow["invite"]["status"], string> = {
  none: "초대 전",
  open: "링크 전달 대기",
  used: "연결됨",
  expired: "링크 만료",
  revoked: "링크 폐기",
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

/** '12월 22일 15:00' */
function monthDayTime(iso: string | null): string | null {
  const date = validDate(iso);
  if (!date) return null;
  return `${monthDay(iso)} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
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
  | { kind: "ready"; invites: ListenInviteView[] };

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
        setState(view.enabled ? { kind: "ready", invites: view.invites } : { kind: "off", reason: view.reason });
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
  sori: InviteIssued | null;
  listen: { url: string; renewed: boolean } | null;
  /** 함께 만들지 못한 링크와 까닭 */
  problems: string[];
};

/** '안내 글과 함께 복사'로 복사되는 글. 링크가 하나면 번호를 붙이지 않는다. */
function noticeFor(issued: Issued): string {
  const blocks: Array<{ title: string; body: string }> = [];
  if (issued.sori) {
    const until = monthDayTime(issued.sori.expiresAt);
    blocks.push({
      title: "소리 앱 연습",
      body: `${issued.sori.url}\n${until ? `${until}까지` : "사흘 안에"} 한 번 열 수 있어요. 처음 연 기기에서 계속 써요.`,
    });
  }
  if (issued.listen) {
    blocks.push({
      title: "해온 듣기",
      body: `${issued.listen.url}\n글을 넣으면 이어서 읽어 줘요. 한 달에 ${LISTEN_MONTHLY_TEXT}까지 들을 수 있어요.`,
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
  const soriUntil = issued.sori ? monthDayTime(issued.sori.expiresAt) : null;
  return (
    <div className="acct-issued ppl-issued" role="status" aria-label={`${issued.nickname} 님에게 보낼 링크`}>
      <p>
        <b>{issued.nickname}</b>
        {hasLink ? " 님에게 보낼 링크예요. 평소 쓰는 메신저로 보내 주세요. 링크는 지금 한 번만 보여 줘요." : " 님을 추가했어요."}
      </p>
      {issued.sori ? (
        <IssuedLinkRow
          app="소리 앱"
          note={`${soriUntil ? `${soriUntil}까지` : "사흘 안에"} 한 번만 열 수 있어요`}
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
              : `끊기 전까지 여러 기기에서 열 수 있어요 · 한 달 ${LISTEN_MONTHLY_TEXT}`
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

// ---- 사람 추가 ----

function listenProblem(error: unknown): string {
  return error instanceof PreviewApiError && error.code === "too_many_invites"
    ? `열어 둔 듣기 링크가 ${LISTEN_ACTIVE_MAX}개라 해온 듣기 링크는 만들지 못했어요. 쓰지 않는 링크를 끊은 뒤 카드에서 열어 주세요.`
    : "해온 듣기 링크를 만들지 못했어요. 카드의 ‘열기’로 다시 만들어 주세요.";
}

function AddPerson({ listen, onAdded }: { listen: ListenState; onAdded: (issued: Issued) => void }) {
  const [nickname, setNickname] = useState("");
  const [classLabel, setClassLabel] = useState("");
  // 쓸 앱 기본값: 소리 앱만(2026-12-18 사용자 결정).
  const [useSori, setUseSori] = useState(true);
  const [useListen, setUseListen] = useState(false);
  const [homeLanguage, setHomeLanguage] = useState("");
  const [dict1, setDict1] = useState<DictLanguage>("ru");
  const [dict2, setDict2] = useState<DictLanguage | "">("");
  const [isTest, setIsTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const listenReady = listen.kind === "ready";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const name = nickname.trim();
    if (!name) {
      setMessage("이름이나 별칭을 넣어 주세요.");
      return;
    }
    const wantListen = useListen && listenReady;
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
        issued.sori = await teacherApi.invite(id);
      } catch {
        issued.problems.push("소리 앱 링크를 만들지 못했어요. 카드의 ⋯ 메뉴에서 다시 만들어 주세요.");
      }
    }
    if (wantListen) {
      try {
        const result = await teacherApi.addListenInvite(id);
        issued.listen = { url: result.url, renewed: false };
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
              해온 듣기 <small>한 달 {LISTEN_MONTHLY_TEXT}</small>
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

function SoriBlock({ row }: { row: TeacherLearnerRow }) {
  const last = monthDay(row.summary.lastActive);
  const parts =
    row.status === "archived"
      ? ["종료함", last ? `${last} 마지막 학습` : "학습 기록 없음"]
      : [
          row.invite.status === "open" && row.invite.expiresAt
            ? `${INVITE_LABEL.open} · ${monthDay(row.invite.expiresAt)}까지`
            : INVITE_LABEL[row.invite.status],
          row.devices > 0 ? `기기 ${row.devices}대` : null,
          last ? `${last} 학습` : null,
        ];
  return (
    <div className="ppl-app is-sori">
      <span className="ppl-app-name">소리 앱</span>
      <span>{parts.filter(Boolean).join(" · ")}</span>
      <span className="ppl-app-sub">사전 {dictLabel(row.dictLanguages)}</span>
    </div>
  );
}

function ListenBlock({ invite }: { invite: ListenInviteView }) {
  const limit = invite.monthlyChars;
  const used = invite.usedChars;
  const ratio = limit > 0 ? Math.min(1, used / limit) : 1;
  const extra = used === 0 && !invite.lastUsedAt ? "아직 안 씀" : ratio >= 0.9 ? `${number(Math.max(0, limit - used))}자 남음` : null;
  return (
    <div className="ppl-app is-listen">
      <span className="ppl-app-name">해온 듣기</span>
      <span>
        {number(used)} / {number(limit)}자{extra ? ` · ${extra}` : ""}
      </span>
      <span className="ppl-meter" aria-hidden="true">
        <i style={{ width: `${Math.round(ratio * 100)}%` }} />
      </span>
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

type Panel = "edit" | "openSori" | "archive" | "delete" | "devices" | "listenRotate" | "listenCut";

function PersonCard({
  row,
  listen,
  listenOn,
  issued,
  onChanged,
  onIssued,
  onCloseIssued,
}: {
  row: TeacherLearnerRow;
  /** 이 사람의 해온 듣기 링크(끊은 것도). 없으면 null */
  listen: ListenInviteView | null;
  /** 해온 듣기 목록을 받았는지. 아니면 듣기 칸을 그리지 않는다. */
  listenOn: boolean;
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
  const listenActive = listenOn && listen?.status === "active";
  const name = row.nickname;

  const openPanel = (next: Panel) => {
    setMessage(null);
    setCutListen(true);
    setTyped("");
    setPanel(next);
  };
  const closePanel = () => {
    setPanel(null);
    cardRef.current?.querySelector<HTMLButtonElement>(".acct-more")?.focus();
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

  const inviteSori = () => void run(async () => issue({ sori: await teacherApi.invite(row.id), listen: null }));
  const openListen = () =>
    void run(async () => {
      const result = await teacherApi.addListenInvite(row.id);
      issue({ sori: null, listen: { url: result.url, renewed: false } });
    });

  const status = row.invite.status;
  const soriItems: MenuAction[] =
    !archived && row.usesSori
      ? [
          { key: "invite", label: status === "none" ? "소리 앱 링크 만들기" : "소리 앱 새 링크", onSelect: inviteSori },
          ...(status === "open"
            ? [{ key: "revoke", label: "소리 앱 링크 폐기", onSelect: () => void run(() => teacherApi.revokeInvites(row.id)) }]
            : []),
          ...(row.devices > 0 ? [{ key: "devices", label: "기기 연결 끊기", onSelect: () => openPanel("devices") }] : []),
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
              issue({ sori: await teacherApi.openSori(row.id, input), listen: null });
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

      {!listenOn ? null : listen?.status === "active" ? (
        <ListenBlock invite={listen} />
      ) : (
        <OffBlock
          text={listen ? "해온 듣기 끊음" : "해온 듣기 안 씀"}
          detail={listen && listen.usedChars > 0 ? `이번 달 ${number(listen.usedChars)}자 썼어요` : null}
          busy={busy}
          action={
            archived
              ? null
              : listen
                ? { label: "다시 열기", aria: `${name} 해온 듣기 다시 열기`, onClick: openListen }
                : { label: "열기", aria: `${name} 해온 듣기 열기`, onClick: openListen }
          }
        />
      )}

      {panel === "edit" ? (
        <EditPerson row={row} busy={busy} onCancel={closePanel} onSave={(patch) => void run(() => teacherApi.updateLearner(row.id, patch), closePanel)} />
      ) : null}
      {panel === "devices" ? (
        <Ask
          label={`${name} 기기 연결 끊기 확인`}
          action="끊기"
          busy={busy}
          onCancel={closePanel}
          onConfirm={() => void run(() => teacherApi.revokeDevices(row.id), closePanel)}
        >
          <p>
            <b>{name}</b> 님의 기기 연결 {row.devices}대를 모두 끊을까요?
          </p>
          <p className="ppl-ask-note">학습 기록은 남아요. 다시 쓰려면 소리 앱 새 링크를 보내 주세요.</p>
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
              issue({ sori: null, listen: { url: result.url, renewed: true } });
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
          <p className="ppl-ask-note">이 링크로는 더 못 들어요. 쓴 양과 저장한 목소리는 남고, 카드에서 다시 열 수 있어요.</p>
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

  const listenOn = listen.kind === "ready";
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
        listenOn={listenOn}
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
        소리 앱 링크는 72시간 동안 한 번만 쓸 수 있고, 새로 만들면 쓰지 않은 이전 링크는 바로 막혀요. 해온 듣기 링크는 끊기 전까지 여러
        기기에서 쓸 수 있고, 한 사람에 한 달 {LISTEN_MONTHLY_TEXT}예요. 열어 둘 수 있는 듣기 링크는 {LISTEN_ACTIVE_MAX}개까지예요. 링크를
        받은 사람이 실제 그 사람인지는 전달 과정에 달려 있어요. 소리 앱 초대 주소: {view.inviteOrigin}
      </p>
    </section>
  );
}
