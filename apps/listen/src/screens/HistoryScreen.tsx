// 작업 내역(시안 '받기와 작업 내역'). 만든 글과 소리를 다시 듣고, 받고, 지운다.
import { useCallback, useEffect, useState } from "react";
import { describeRecipe } from "../../shared/voices.ts";
import type { WorkSummary } from "../../shared/works.ts";
import { api, ApiError, soundUrl, textUrl, type MeView } from "../api.ts";
import { lengthText, madeOn, number, roughText, workSeconds } from "../format.ts";
import { Header } from "./Header.tsx";
import { BackIcon, PlayIcon, Spinner } from "./icons.tsx";
import { AskMore, Dialog, GetButton } from "./Receive.tsx";

type List = { kind: "loading" } | { kind: "error" } | { kind: "ready"; works: WorkSummary[] };

export function HistoryScreen(props: {
  me: MeView;
  /** 그 글을 이어 듣기로 연다. fill이면 나머지도 만들기 시작한다. */
  onOpen: (id: string, options: { play: boolean; fill: boolean }) => Promise<void>;
  onDeleted: (id: string) => void;
  /** 올리던 소리가 있으면 끝난 뒤에 목록을 읽는다. */
  settle: () => Promise<void>;
  onHome: () => void;
  onNew: () => void;
  onLost: () => void;
}) {
  const [list, setList] = useState<List>({ kind: "loading" });
  const [asking, setAsking] = useState<WorkSummary | null>(null);
  const [removing, setRemoving] = useState<WorkSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { onLost, settle } = props;

  const load = useCallback(async () => {
    try {
      const works = await api.works();
      setList({ kind: "ready", works });
    } catch (error) {
      if (error instanceof ApiError && error.code === "not_connected") onLost();
      else setList((current) => (current.kind === "ready" ? current : { kind: "error" }));
    }
  }, [onLost]);
  useEffect(() => {
    let alive = true;
    void load();
    void settle().then(() => {
      if (alive) void load();
    });
    return () => {
      alive = false;
    };
  }, [load, settle]);

  /** 다른 기기에서 지웠을 수 있다. 목록을 다시 읽어 맞춘다. */
  const failed = (error: unknown, text: string) => {
    if (error instanceof ApiError && error.code === "not_connected") {
      onLost();
      return;
    }
    const gone = error instanceof ApiError && error.code === "work_gone";
    setProblem(gone ? "이미 지운 글이에요." : text);
    if (gone) void load();
  };

  const open = async (work: WorkSummary, fill = false) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await props.onOpen(work.id, { play: !fill, fill });
    } catch (error) {
      failed(error, "글을 열지 못했어요. 다시 눌러 주세요.");
      setBusy(false);
    }
  };

  const remove = async (work: WorkSummary) => {
    setBusy(true);
    setProblem(null);
    try {
      await api.deleteWork(work.id);
      props.onDeleted(work.id);
      setList((current) => (current.kind === "ready" ? { kind: "ready", works: current.works.filter((row) => row.id !== work.id) } : current));
    } catch (error) {
      failed(error, "지우지 못했어요. 다시 해 주세요.");
    }
    setBusy(false);
    setRemoving(null);
  };

  const works = list.kind === "ready" ? list.works : [];
  return (
    <div className="ls-page ls-history-page">
      <Header>
        <button type="button" className="ls-pill is-strong" onClick={props.onNew}>
          새 글
        </button>
      </Header>
      <div className="ls-mo-bar ls-mo">
        <button type="button" className="ls-text-btn is-ink" onClick={props.onHome}>
          <BackIcon />글 넣기
        </button>
      </div>
      <main className="ls-history">
        <div>
          <h1 className="ls-title">작업 내역</h1>
          {works.length > 0 ? (
            <p className="ls-lede">
              만든 글과 소리는 지울 때까지 여기에 있어요. <span className="ls-nowrap">다시 듣거나 받아도 남은 양은 줄지 않아요.</span>
            </p>
          ) : null}
        </div>
        {problem ? (
          <p className="ls-hint ls-error" role="alert">
            {problem}
          </p>
        ) : null}
        {list.kind === "loading" ? (
          <div className="ls-history-empty" role="status">
            <Spinner size={40} />
            <p className="ls-hint">불러오는 중이에요…</p>
          </div>
        ) : list.kind === "error" ? (
          <div className="ls-history-empty" role="alert">
            <p className="ls-history-none">작업 내역을 불러오지 못했어요.</p>
            <button
              type="button"
              className="ls-btn"
              onClick={() => {
                setList({ kind: "loading" });
                void load();
              }}
            >
              다시 시도
            </button>
          </div>
        ) : works.length === 0 ? (
          <div className="ls-history-empty">
            <p className="ls-history-none">아직 만든 소리가 없어요.</p>
            <p className="ls-hint">
              글을 넣고 듣기를 누르면,
              <br />
              글과 소리가 여기에 모여요.
            </p>
            <button type="button" className="ls-btn is-wide" onClick={props.onHome}>
              글 넣으러 가기
            </button>
          </div>
        ) : (
          <>
            <div className="ls-works-head ls-pc" aria-hidden="true">
              <span>듣기</span>
              <span>글</span>
              <span>길이</span>
              <span>만든 날</span>
              <span>받기</span>
            </div>
            <ul className="ls-works">
              {works.map((work) => (
                <Row key={work.id} work={work} busy={busy} onOpen={() => void open(work)} onAsk={() => setAsking(work)} onRemove={() => setRemoving(work)} />
              ))}
            </ul>
            <p className="ls-hint">글 제목을 누르면 글을 보면서 들을 수 있어요. 같은 링크로 연 휴대폰과 PC에서 똑같이 보여요.</p>
          </>
        )}
      </main>
      {asking ? (
        <AskMore
          me={props.me}
          lack={{ ...asking, parts: asking.partCount - asking.madeCount, needChars: asking.chars - asking.madeChars }}
          onFill={() => {
            const work = asking;
            setAsking(null);
            void open(work, true);
          }}
          onClose={() => setAsking(null)}
        />
      ) : null}
      {removing ? (
        <Dialog title="이 글과 소리를 지울까요?" closeLabel={null} onClose={() => (busy ? undefined : setRemoving(null))}>
          <div className="ls-ask-target">
            <span className="ls-work-title">{removing.title}</span>
            <span className="ls-hint">
              {removing.bytes > 0 ? `${lengthText(workSeconds(removing).made)} · ` : ""}
              {number(removing.chars)}자
            </span>
          </div>
          <p className="ls-ask-text">
            지우면 되돌릴 수 없어요.
            <br />
            이미 받아 둔 파일은 그대로 있어요.
          </p>
          <div className="ls-row is-fill">
            <button type="button" className="ls-btn is-quiet is-wide" disabled={busy} onClick={() => setRemoving(null)}>
              그대로 두기
            </button>
            <button type="button" className="ls-btn is-wide" disabled={busy} onClick={() => void remove(removing)}>
              지우기
            </button>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}

function Row({ work, busy, onOpen, onAsk, onRemove }: { work: WorkSummary; busy: boolean; onOpen: () => void; onAsk: () => void; onRemove: () => void }) {
  const complete = work.madeCount >= work.partCount;
  const { made, total } = workSeconds(work);
  const short = work.title.length > 16 ? `${work.title.slice(0, 16)}…` : work.title;
  const length = work.madeCount === 0 ? "아직 만든 소리 없음" : complete ? lengthText(made) : `${lengthText(made)} 만듦`;
  return (
    <li className="ls-work">
      <button type="button" className="ls-play is-small" disabled={busy} aria-label={`${short} ${complete ? "다시 듣기" : "이어 듣기"}`} onClick={onOpen}>
        <PlayIcon />
      </button>
      <div className="ls-work-text">
        <button type="button" className="ls-work-title is-link" disabled={busy} title={work.title} onClick={onOpen}>
          {work.title}
        </button>
        <span className="ls-hint ls-pc">
          {describeRecipe(work.recipe)} · {number(work.chars)}자
        </span>
      </div>
      <div className="ls-work-length">
        <span>{length}</span>
        {complete ? <span className="ls-hint ls-mo-inline">{number(work.chars)}자</span> : <span className="ls-hint">전체는 {roughText(total)}</span>}
      </div>
      <span className="ls-work-date">{madeOn(work.createdAt)}</span>
      <div className="ls-work-get">
        <GetButton
          url={soundUrl(work.id)}
          label="소리 받기"
          name={short}
          className="ls-pill is-strong"
          before={() => {
            if (!complete) onAsk();
            return complete;
          }}
        />
        <GetButton url={textUrl(work.id)} label="글 받기" name={short} className="ls-pill" />
        <button type="button" className="ls-text-btn ls-work-remove" aria-label={`${short} 지우기`} disabled={busy} onClick={onRemove}>
          지우기
        </button>
      </div>
    </li>
  );
}
