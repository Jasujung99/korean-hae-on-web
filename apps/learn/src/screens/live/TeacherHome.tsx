// 교사 화면: 로그인 → 학습자 관리(추가·초대 링크·재발급·폐기·기기 해제·종료·다시 열기·삭제) → 학습 관찰 목록.
// 교사 인증과 담당 학습자 확인은 서버가 한다. 초대 링크 원문은 만들 때 한 번만 보여 준다.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import type { DictLanguage, InviteIssued, TeacherLearnerRow, TeacherView, TtsUsageView } from "../../../server/preview/contract.ts";
import { PreviewApiError, teacherApi } from "../../preview/api";
import { ScreenTitle } from "../../ui";
import { LANGUAGES } from "./DictInline";
import { formatDay } from "./format";
import { ListView } from "./TeacherObserve";

type GateState = { kind: "loading" } | { kind: "login" } | { kind: "error" } | { kind: "ready"; view: TeacherView };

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

function useTeacherView() {
  const [state, setState] = useState<GateState>({ kind: "loading" });
  // 연달아 다시 받을 때 늦게 도착한 옛 응답이 새 목록을 덮지 않도록 마지막 요청만 반영한다.
  const latest = useRef(0);
  const load = useCallback(() => {
    const ticket = ++latest.current;
    teacherApi
      .learners()
      .then((view) => {
        if (ticket === latest.current) setState({ kind: "ready", view });
      })
      .catch((error: unknown) => {
        if (ticket !== latest.current) return;
        setState(error instanceof PreviewApiError && error.status === 401 ? { kind: "login" } : { kind: "error" });
      });
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { state, load };
}

function TeacherLogin({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!email.trim() || !password) {
      setMessage("이메일과 비밀번호를 넣어 주세요.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await teacherApi.login(email.trim(), password);
      setPassword("");
      onDone();
    } catch (error) {
      const code = error instanceof PreviewApiError ? error.code : null;
      setMessage(
        code === "not_a_teacher"
          ? "이 계정에는 교사 권한이 없어요. 관리자에게 교사 등록을 요청해 주세요."
          : code === "too_many_attempts"
            ? "시도가 너무 많았어요. 10분 뒤에 다시 해 주세요."
            : "이메일이나 비밀번호가 맞지 않아요.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel stack acct-narrow" aria-labelledby="teacher-login-title">
      <ScreenTitle title="교사 로그인" />
      <p className="eyebrow">교사</p>
      <h2 id="teacher-login-title">교사 로그인</h2>
      <p className="muted">담당 학습자의 기록을 보고 초대 링크를 만들 수 있어요.</p>
      <form className="stack" onSubmit={(event) => void submit(event)} noValidate>
        <label className="acct-field">
          <span>이메일</span>
          <input type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <label className="acct-field">
          <span>비밀번호</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {message ? (
          <p className="acct-error" role="alert">
            {message}
          </p>
        ) : null}
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "확인하는 중…" : "로그인"}
        </button>
      </form>
    </section>
  );
}

/** 교사 로그인이 필요한 화면을 감싼다. */
export function TeacherGate({ children }: { children: (view: TeacherView, reload: () => void) => ReactNode }) {
  const { state, load } = useTeacherView();
  if (state.kind === "loading") return <p className="tc-label">교사 화면을 여는 중이에요…</p>;
  if (state.kind === "login") return <TeacherLogin onDone={load} />;
  if (state.kind === "error") {
    return (
      <section className="panel stack">
        <h2>교사 화면을 열지 못했어요.</h2>
        <p className="muted">서버나 DB 연결을 확인한 뒤 다시 시도해 주세요.</p>
        <button type="button" onClick={load}>
          다시 시도
        </button>
      </section>
    );
  }
  return <>{children(state.view, load)}</>;
}

function IssuedLink({ issued, nickname, onClose }: { issued: InviteIssued; nickname: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(issued.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="acct-issued" role="status">
      <p>
        <b>{nickname}</b> 님의 초대 링크예요. 평소 쓰는 메신저로 보내 주세요. 한 번만 쓸 수 있고 {formatDay(issued.expiresAt)}까지
        유효해요. 이 링크는 지금 한 번만 보여 줘요.
      </p>
      <input className="acct-link" readOnly value={issued.url} onFocus={(event) => event.currentTarget.select()} aria-label="초대 링크" />
      <div className="row">
        <button type="button" className="primary" onClick={() => void copy()}>
          {copied ? "복사했어요" : "링크 복사"}
        </button>
        <button type="button" onClick={onClose}>
          닫기
        </button>
      </div>
    </div>
  );
}

function AddLearner({ onAdded }: { onAdded: () => void }) {
  const [nickname, setNickname] = useState("");
  const [classLabel, setClassLabel] = useState("");
  const [homeLanguage, setHomeLanguage] = useState("");
  const [dict1, setDict1] = useState<DictLanguage>("ru");
  const [dict2, setDict2] = useState<DictLanguage | "">("");
  const [isTest, setIsTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!nickname.trim()) {
      setMessage("별칭을 넣어 주세요.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      await teacherApi.addLearner({
        nickname: nickname.trim(),
        classLabel: classLabel.trim(),
        homeLanguage: homeLanguage.trim() || null,
        dictLanguages: dictPair(dict1, dict2),
        isTest,
      });
      setNickname("");
      setClassLabel("");
      setHomeLanguage("");
      setDict1("ru");
      setDict2("");
      setIsTest(false);
      onAdded();
    } catch {
      setMessage("학습자를 추가하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="acct-add" onSubmit={(event) => void submit(event)} noValidate aria-label="학습자 추가">
      <label className="acct-field">
        <span>별칭</span>
        <input value={nickname} maxLength={40} onChange={(event) => setNickname(event.target.value)} placeholder="알렉세이" />
      </label>
      <label className="acct-field">
        <span>반</span>
        <input value={classLabel} maxLength={40} onChange={(event) => setClassLabel(event.target.value)} placeholder="화목 저녁반" />
      </label>
      <label className="acct-field">
        <span>모어</span>
        <input value={homeLanguage} maxLength={40} onChange={(event) => setHomeLanguage(event.target.value)} placeholder="적지 않음" />
      </label>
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
      <label className="acct-check">
        <input type="checkbox" checked={isTest} onChange={(event) => setIsTest(event.target.checked)} />
        <span>시험용 학습자</span>
      </label>
      <button type="submit" className="primary" disabled={busy}>
        {busy ? "추가하는 중…" : "학습자 추가"}
      </button>
      {message ? (
        <p className="acct-error" role="alert">
          {message}
        </p>
      ) : null}
    </form>
  );
}

const isArchived = (row: TeacherLearnerRow) => row.status === "archived";

type MenuAction = { key: string; label: string; onSelect: () => void; danger?: boolean };

/**
 * 행 끝 '⋯' 관리 메뉴. 안전한 일 위, 되돌리기 어려운 일(종료·삭제)은 칸막이 아래.
 * 표 상자(가로 스크롤)에 잘리지 않도록 메뉴는 화면 기준(fixed)으로 띄우고, 화면 안에 들어오게 자리를 잡는다.
 */
function ManageMenu({
  label,
  menuId,
  disabled,
  safe,
  risky,
}: {
  label: string;
  menuId: string;
  disabled: boolean;
  safe: MenuAction[];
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
          {safe.map(item)}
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

/** 모어 칸: 자유 입력 + 저장. 비우고 저장하면 '모어 미기록'. */
function HomeLanguageCell({
  nickname,
  saved,
  disabled,
  onSave,
}: {
  nickname: string;
  saved: string | null;
  disabled: boolean;
  onSave: (homeLanguage: string | null) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(saved ?? "");
  // 이 칸이 알고 있는 저장값. 저장에 성공하면 목록을 다시 받기 전에 바로 바꿔 둔다.
  const [committed, setCommitted] = useState(saved ?? "");
  const committedRef = useRef(saved ?? "");
  const saving = useRef(false);
  const [note, setNote] = useState<"saved" | "cleared" | null>(null);
  const dirty = draft.trim() !== committed;
  // 목록을 다시 받아 저장값이 바뀌면, 고치는 중이 아닐 때(입력이 이전 저장값과 같을 때)만 입력 칸을 맞춘다.
  useEffect(() => {
    const next = saved ?? "";
    const before = committedRef.current;
    if (next === before) return;
    committedRef.current = next;
    setCommitted(next);
    setDraft((current) => (current.trim() === before ? next : current));
  }, [saved]);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!dirty || disabled || saving.current) return;
    const next = draft.trim();
    saving.current = true;
    try {
      if (await onSave(next || null)) {
        committedRef.current = next;
        setCommitted(next);
        setDraft((current) => (current.trim() === next ? next : current));
        setNote(next ? "saved" : "cleared");
      }
    } finally {
      saving.current = false;
    }
  };
  return (
    <form className="acct-inline-save" onSubmit={(event) => void save(event)} noValidate>
      <div className="acct-inline-row">
        <input
          aria-label={`${nickname} 모어`}
          value={draft}
          maxLength={40}
          disabled={disabled}
          placeholder="적지 않음"
          onChange={(event) => {
            setDraft(event.target.value);
            setNote(null);
          }}
        />
        <button type="submit" className="acct-inline-btn" disabled={disabled || !dirty}>
          저장
        </button>
      </div>
      {dirty ? (
        <small className="acct-sub">저장하지 않은 변경</small>
      ) : note === "saved" ? (
        <small className="acct-sub">방금 저장했어요</small>
      ) : note === "cleared" ? (
        <small className="acct-sub">지웠어요 · 모어 미기록</small>
      ) : null}
    </form>
  );
}

function RosterRow({
  row,
  onChanged,
  onIssued,
}: {
  row: TeacherLearnerRow;
  onChanged: () => void;
  onIssued: (issued: InviteIssued, nickname: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const archived = isArchived(row);
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setMessage(null);
    try {
      await work();
      return true;
    } catch (error) {
      setMessage(
        error instanceof PreviewApiError && error.code === "learner_archived"
          ? "다시 연 뒤에 링크를 만들 수 있어요."
          : error instanceof PreviewApiError && error.code === "archive_first"
            ? "진행 중인 학습자는 먼저 종료해야 지울 수 있어요."
            : "처리하지 못했어요. 다시 시도해 주세요.",
      );
      return false;
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  const invite = () =>
    run(async () => {
      const issued = await teacherApi.invite(row.id);
      onIssued(issued, row.nickname);
    });
  const archive = () => {
    if (
      !window.confirm(
        `${row.nickname} 님의 학습을 종료할까요? 링크와 기기 연결이 모두 끊기고, 기록은 남아요. 나중에 다시 열 수 있어요.`,
      )
    ) {
      return;
    }
    void run(() => teacherApi.archiveLearner(row.id));
  };
  const remove = () => {
    const typed = window.prompt(
      `${row.nickname} 님과 모든 학습 기록을 지워요. 되돌릴 수 없어요. 지우려면 별칭을 그대로 입력해 주세요.`,
    );
    if (typed === null) return;
    if (typed.trim() !== row.nickname) {
      setMessage("별칭이 맞지 않아 지우지 않았어요.");
      return;
    }
    void run(() => teacherApi.deleteLearner(row.id));
  };
  const status = row.invite.status;
  // 표 안의 고르기 칸은 바꾸는 즉시 저장되므로, 잘못 건드린 경우를 막으려고 한 번 묻는다.
  const confirmChange = (field: string, label: string, save: () => Promise<unknown>) => {
    if (!window.confirm(`${row.nickname} 님의 ${field}을(를) ${label}(으)로 바꿀까요?`)) return;
    void run(save);
  };
  const [rowDict1 = "ru", rowDict2] = row.dictLanguages;
  const changeDict = (dictLanguages: DictLanguage[]) =>
    confirmChange("사전 언어", dictLabel(dictLanguages), () => teacherApi.updateLearner(row.id, { dictLanguages }));
  const revokeDevices = () => {
    if (!window.confirm(`${row.nickname} 님의 기기 연결 ${row.devices}대를 모두 끊을까요? 학습 기록은 남아요.`)) return;
    void run(() => teacherApi.revokeDevices(row.id));
  };
  // 위험도 순서: 안전한 일 → (칸막이) → 종료 → 삭제
  const safeActions: MenuAction[] = archived
    ? [{ key: "reopen", label: "다시 열기", onSelect: () => void run(() => teacherApi.reopenLearner(row.id)) }]
    : [
        { key: "invite", label: status === "none" ? "초대 링크 만들기" : "링크 새로 만들기", onSelect: () => void invite() },
        ...(status === "open"
          ? [{ key: "revoke", label: "링크 폐기", onSelect: () => void run(() => teacherApi.revokeInvites(row.id)) }]
          : []),
        ...(row.devices > 0 ? [{ key: "devices", label: "기기 연결 끊기", onSelect: revokeDevices }] : []),
      ];
  const riskyActions: MenuAction[] = archived
    ? [{ key: "delete", label: "삭제", onSelect: remove, danger: true }]
    : [
        { key: "archive", label: "종료", onSelect: archive },
        ...(row.isTest ? [{ key: "delete", label: "삭제", onSelect: remove, danger: true }] : []),
      ];

  return (
    <tr>
      <th scope="row">
        {row.nickname}
        {row.isTest ? <span className="tc-pill">시험</span> : null}
        {row.classLabel ? <small className="acct-sub">{row.classLabel}</small> : null}
      </th>
      <td data-label="모어">
        <HomeLanguageCell
          nickname={row.nickname}
          saved={row.homeLanguage}
          disabled={busy || archived}
          onSave={(homeLanguage) => run(() => teacherApi.updateLearner(row.id, { homeLanguage }))}
        />
      </td>
      <td data-label="사전 언어">
        <select
          aria-label={`${row.nickname} 사전 1`}
          value={rowDict1}
          disabled={busy || archived}
          onChange={(event) => changeDict(dictPair(dictKey(event.target.value), rowDict2 ?? ""))}
        >
          <DictOptions />
        </select>
        <select
          aria-label={`${row.nickname} 사전 2`}
          value={rowDict2 ?? ""}
          disabled={busy || archived}
          onChange={(event) => changeDict(dictPair(rowDict1, event.target.value ? dictKey(event.target.value) : ""))}
        >
          <option value="">없음</option>
          <DictOptions except={rowDict1} />
        </select>
      </td>
      <td data-label="초대">
        {archived ? "종료함" : INVITE_LABEL[status]}
        {!archived && status === "open" && row.invite.expiresAt ? (
          <small className="acct-sub">{formatDay(row.invite.expiresAt)}까지</small>
        ) : null}
      </td>
      <td data-label="연결된 기기" className="num">
        {row.devices}대
      </td>
      <td data-label="마지막 학습">{row.summary.lastActive ? formatDay(row.summary.lastActive) : "기록 없음"}</td>
      <td className="acct-actions-cell">
        <div className="acct-actions">
          <Link className="tc-ul" to={`/teach/detail?learner=${encodeURIComponent(row.id)}`}>
            기록 보기
          </Link>
          <ManageMenu
            label={`${row.nickname} 관리`}
            menuId={`acct-menu-${row.id}`}
            disabled={busy}
            safe={safeActions}
            risky={riskyActions}
          />
        </div>
        {message ? (
          <p className="acct-error" role="alert">
            {message}
          </p>
        ) : null}
      </td>
    </tr>
  );
}

function RosterTable({
  caption,
  rows,
  onChanged,
  onIssued,
}: {
  caption: string;
  rows: TeacherLearnerRow[];
  onChanged: () => void;
  onIssued: (issued: InviteIssued, nickname: string) => void;
}) {
  return (
    <div className="tc-table-wrap">
      <table className="tc-table acct-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">학습자</th>
            <th scope="col">모어</th>
            <th scope="col">사전 언어</th>
            <th scope="col">초대</th>
            <th scope="col" className="num">
              연결된 기기
            </th>
            <th scope="col">마지막 학습</th>
            <th scope="col">
              <span className="visually-hidden">할 일</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <RosterRow key={row.id} row={row} onChanged={onChanged} onIssued={onIssued} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Roster({ view, reload }: { view: TeacherView; reload: () => void }) {
  const [issued, setIssued] = useState<{ issued: InviteIssued; nickname: string } | null>(null);
  const active = view.learners.filter((row) => !isArchived(row));
  const archived = view.learners.filter(isArchived);
  const onIssued = (next: InviteIssued, nickname: string) => setIssued({ issued: next, nickname });
  return (
    <section className="acct-roster" aria-labelledby="roster-title">
      <h3 id="roster-title">학습자 관리</h3>
      <AddLearner onAdded={reload} />
      {issued ? <IssuedLink issued={issued.issued} nickname={issued.nickname} onClose={() => setIssued(null)} /> : null}
      {view.learners.length === 0 ? (
        <p className="muted">아직 학습자가 없어요. 위에서 별칭을 넣고 추가한 뒤 초대 링크를 만들어 주세요.</p>
      ) : active.length === 0 ? (
        <p className="muted">진행 중인 학습자가 없어요. 종료한 학습자는 아래에서 다시 열 수 있어요.</p>
      ) : (
        <RosterTable caption="담당 학습자와 초대 상태" rows={active} onChanged={reload} onIssued={onIssued} />
      )}
      {archived.length > 0 ? (
        <details className="acct-archived">
          <summary>종료한 학습자 {archived.length}명</summary>
          <RosterTable caption="종료한 학습자" rows={archived} onChanged={reload} onIssued={onIssued} />
        </details>
      ) : null}
      <p className="small">
        초대 링크는 72시간 동안 한 번만 쓸 수 있어요. 새로 만들면 쓰지 않은 이전 링크는 바로 막혀요. 링크를 받은 사람이 실제 학습자인지는
        전달 과정에 달려 있어요. 초대 주소: {view.inviteOrigin}
      </p>
    </section>
  );
}

export function TeacherHome() {
  return (
    <div className="tc-page">
      <TeacherGate>
        {(view, reload) => (
          <>
            <ScreenTitle title="교사 화면" />
            <TeacherBar name={view.teacher.displayName} />
            <Roster view={view} reload={reload} />
            <ListView learners={view.learners.filter((row) => !isArchived(row)).map((row) => row.summary)} />
          </>
        )}
      </TeacherGate>
    </div>
  );
}

const TEACHER_TABS = [
  { to: "/teach", label: "학습자", match: (path: string) => path === "/teach" || path === "/teach/" },
  { to: "/teach/detail", label: "관찰", match: (path: string) => path.startsWith("/teach/detail") },
  { to: "/teach/content", label: "콘텐츠", match: (path: string) => path.startsWith("/teach/content") },
  { to: "/teach/dict", label: "사전 검수", match: (path: string) => path.startsWith("/teach/dict") },
  { to: "/teach/voices", label: "목소리·음원", match: (path: string) => path.startsWith("/teach/voices") },
] as const;

export function TeacherBar({ name }: { name: string }) {
  const location = useLocation();
  const [usage, setUsage] = useState<TtsUsageView | null>(null);
  const [usageOpen, setUsageOpen] = useState(false);

  const loadUsage = useCallback(() => {
    teacherApi
      .ttsUsage()
      .then(setUsage)
      .catch(() => {
        // 목록이 없는 환경이나 404에서는 표시를 비워 둔다.
      });
  }, []);

  useEffect(() => {
    loadUsage();
    const onRefresh = () => loadUsage();
    window.addEventListener("haeon:tts-usage-refresh", onRefresh);
    return () => window.removeEventListener("haeon:tts-usage-refresh", onRefresh);
  }, [loadUsage]);

  const logout = async () => {
    try {
      await teacherApi.logout();
    } finally {
      window.location.assign("/teach");
    }
  };

  return (
    <div className="acct-bar">
      <nav className="tc-tabs" aria-label="교사 메뉴">
        {TEACHER_TABS.map((tab) => (
          <Link key={tab.to} className="tc-tab" to={tab.to} aria-current={tab.match(location.pathname) ? "page" : undefined}>
            {tab.label}
          </Link>
        ))}
      </nav>
      <div className="acct-bar-right">
        <div className="tc-tts-wrap">
          <button
            type="button"
            className="tc-tts-chip"
            aria-expanded={usageOpen}
            onClick={() => setUsageOpen((prev) => !prev)}
            title="오늘 TTS 요청 건수"
          >
            <svg className="tc-mic" viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 1.5a2.5 2.5 0 0 0-2.5 2.5v4a2.5 2.5 0 0 0 5 0V4A2.5 2.5 0 0 0 8 1.5Zm-4 6a.75.75 0 0 0-1.5 0 5.5 5.5 0 0 0 4.75 5.45V14.5H5.5a.75.75 0 0 0 0 1.5h5a.75.75 0 0 0 0-1.5H8.75v-1.55A5.5 5.5 0 0 0 13.5 7.5a.75.75 0 0 0-1.5 0 4 4 0 0 1-8 0Z" />
            </svg>
            <span>오늘 TTS {usage ? `${usage.used} / ${usage.limit}` : "- / 100"}</span>
          </button>
          {usageOpen ? (
            <div className="tc-tts-popover" role="region" aria-label="오늘 TTS 사용 내역">
              {usage ? (
                <>
                  <p>
                    화면 단건 <strong>{usage.bySource.ui_single}건</strong> · PC 묶음{" "}
                    <strong>{usage.bySource.pc_batch}건</strong>
                  </p>
                  <p className="small">기준일 {usage.quotaDay} · 태평양 자정(오후 5시)에 초기화돼요.</p>
                </>
              ) : (
                <p className="small">사용량 정보를 아직 불러오지 못했어요.</p>
              )}
            </div>
          ) : null}
        </div>
        <span>{name} 선생님</span>
        <button type="button" onClick={() => void logout()}>
          로그아웃
        </button>
      </div>
    </div>
  );
}
