// 교사 화면: 로그인 → 사람(사람 카드: 추가·소리 앱·해온 듣기 링크·종료·다시 열기·삭제, People.tsx) → 학습 관찰 목록.
// 교사 인증과 담당 사람 확인은 서버가 한다. 링크 원문은 만들 때 한 번만 보여 준다.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import type { TeacherView, TtsUsageView } from "../../../server/preview/contract.ts";
import { PreviewApiError, teacherApi } from "../../preview/api";
import { ScreenTitle } from "../../ui";
import { People } from "./People";
import { ListView } from "./TeacherObserve";

type GateState = { kind: "loading" } | { kind: "login" } | { kind: "error" } | { kind: "ready"; view: TeacherView };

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

export function TeacherHome() {
  return (
    <div className="tc-page">
      <TeacherGate>
        {(view, reload) => (
          <>
            <ScreenTitle title="학습자" />
            <TeacherBar name={view.teacher.displayName} />
            <People view={view} reload={reload} />
            {/* 학습 관찰 목록에는 소리 앱을 쓰는 진행 중인 사람만 넣는다. */}
            <ListView
              learners={view.learners.filter((row) => row.usesSori && row.status !== "archived").map((row) => row.summary)}
            />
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
  { to: "/teach/test", label: "시험", match: (path: string) => path.startsWith("/teach/test") },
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
