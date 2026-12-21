// 이어 듣기(시안 '다듬은 안' Listen·MListen, 알림 A·B·달 한도).
import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { mp3Seconds } from "../../shared/mp3.ts";
import type { Part } from "../../shared/text.ts";
import { sameRecipe, type Recipe } from "../../shared/voices.ts";
import type { MeView } from "../api.ts";
import { failText, limitText } from "../limits.ts";
import { estimateSeconds, ListenPlayer, type ClipCache, type PartState } from "../player/engine.ts";
import type { SamplePlayer } from "../sample.ts";
import type { Work } from "../work.ts";
import { Header } from "./Header.tsx";
import { BackIcon, DownIcon, NextIcon, PauseIcon, PlayIcon, PrevIcon, Spinner } from "./icons.tsx";
import { ReceiveBox, useReceive } from "./Receive.tsx";

const SPEEDS = [0.8, 1, 1.2, 1.5] as const;

const clock = (seconds: number) => {
  const total = Math.max(0, Math.round(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const rest = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
};

function lengthOf(part: Part, state: PartState | undefined): number {
  return state?.seconds ?? estimateSeconds(part);
}

function FailBox({ state, onRetry, onSkip }: { state: PartState; onRetry: () => void; onSkip: () => void }) {
  const limit = limitText(state.error);
  // 이번 달 몫처럼 한참 기다려야 하면 다시 시도를 권하지 않는다. 오늘 몫은 같은 화면에서 다시 눌러 볼 수 있다.
  if (limit && state.error !== "daily_limit" && state.error !== "daily_total") {
    return (
      <div className="ls-fail" role="alert">
        <p className="ls-fail-title">
          <span className="ls-dot" aria-hidden="true" />
          {limit.title}
        </p>
        <p className="ls-hint">{limit.detail}</p>
      </div>
    );
  }
  const reason =
    state.error === "busy" || state.error === "work_gone" || state.error === "too_many_works"
      ? failText(state.error)
      : limit
        ? limit.detail
        : "잠깐 연결이 끊겼을 수 있어요. 앞부분은 그대로 다시 들을 수 있어요.";
  return (
    <div className="ls-fail" role="alert">
      <p className="ls-fail-title">
        <span className="ls-dot" aria-hidden="true" />
        {limit ? limit.title : "이 부분 소리를 만들지 못했어요."}
      </p>
      <p className="ls-hint">{reason}</p>
      <div className="ls-row is-fill">
        <button type="button" className="ls-btn" onClick={onRetry}>
          다시 시도
        </button>
        <button type="button" className="ls-btn is-quiet" onClick={onSkip}>
          건너뛰고 듣기
        </button>
      </div>
    </div>
  );
}

export function ListenScreen(props: {
  work: Work;
  me: MeView;
  recipe: Recipe;
  /** 열자마자 읽기 시작할지(작업 내역에서 '마저 만들기'로 왔거나 뒤로 가기로 돌아오면 멈춘 채 연다) */
  play: boolean;
  /** 열자마자 나머지도 만들지 */
  fill: boolean;
  voiceName: string;
  cache: ClipCache;
  sample: SamplePlayer;
  pickerOpen: boolean;
  /** '듣기'를 누를 때 깨워 둔 소리 요소(iOS) */
  audio: HTMLAudioElement;
  onLost: () => void;
  onEdit: () => void;
  onNew: () => void;
  onHistory: () => void;
  onOpenPicker: () => void;
}) {
  const { work } = props;
  const { parts } = work;
  const { snap: kept, complete } = useReceive(work);
  const nameRef = useRef(props.voiceName);
  nameRef.current = props.voiceName;
  const [player] = useState(
    () =>
      new ListenPlayer(parts, parts.map((part) => work.getSnapshot().made[part.index]?.recipe ?? props.recipe), {
        cache: props.cache,
        speak: work.speak,
        onLost: props.onLost,
        audio: props.audio,
        title: () => `해온 듣기 · ${nameRef.current}`,
      }),
  );
  const snap = useSyncExternalStore(player.subscribe, player.getSnapshot);
  const partRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const startPlaying = useRef(props.play);
  const startFilling = useRef(props.fill);

  useEffect(() => {
    player.attach();
    if (startPlaying.current) player.start();
    return () => player.detach();
  }, [player]);
  // 화면을 떠나면 지금 만드는 부분까지만 마치고 그만 만든다.
  useEffect(() => {
    if (startFilling.current) void work.fill();
    return () => work.stopFill();
  }, [work]);
  // 목소리 맛보기를 틀면 읽던 글은 멈추고(두 소리가 겹치지 않게), 목소리 고르기를 닫으면 이어 읽는다.
  const pausedBySample = useRef(false);
  useEffect(
    () =>
      props.sample.subscribe(() => {
        const state = props.sample.getSnapshot();
        if ((state.busy || state.playing) && player.getSnapshot().playing) {
          pausedBySample.current = true;
          player.pause();
        }
      }),
    [player, props.sample],
  );
  useEffect(() => {
    if (props.pickerOpen || !pausedBySample.current) return;
    pausedBySample.current = false;
    if (!player.getSnapshot().playing) player.toggle();
  }, [player, props.pickerOpen]);


  // 목소리를 바꾸면 다음 부분부터 새 목소리
  const lastRecipe = useRef(props.recipe);
  useEffect(() => {
    if (lastRecipe.current === props.recipe) return;
    lastRecipe.current = props.recipe;
    player.setRecipe(props.recipe);
    // '나머지도 마저 만들기'도 바꾼 목소리로 만든다.
    work.recipe = props.recipe;
  }, [player, work, props.recipe]);

  useEffect(() => {
    partRefs.current[snap.current]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [snap.current]);

  /** 이 목소리로 이미 보관해 둔 부분. 재생기에 없어도 곧바로 가져온다. */
  const keptAt = (index: number) => {
    const made = kept.made[index];
    return made && sameRecipe(made.recipe, player.recipeAt(index)) ? made : null;
  };
  const isReady = (index: number) => snap.states[index]?.status === "ready" || keptAt(index) !== null;
  const lengths = parts.map((part, index) => {
    const made = keptAt(index);
    return snap.states[index]?.seconds ?? (made ? mp3Seconds(made.bytes) : lengthOf(part, undefined));
  });
  const exact = parts.every((_part, index) => isReady(index));
  const total = lengths.reduce((sum, value) => sum + value, 0);
  const before = lengths.slice(0, snap.current).reduce((sum, value) => sum + value, 0);
  const elapsed = snap.finished ? total : before + Math.min(snap.position, lengths[snap.current] ?? 0);
  let prepared = before;
  for (let index = snap.current; index < parts.length && isReady(index); index += 1) prepared += lengths[index]!;
  const playedPct = total > 0 ? (elapsed / total) * 100 : 0;
  const preparedPct = total > 0 ? Math.max(playedPct, (prepared / total) * 100) : 0;
  const currentState = snap.states[snap.current];
  const failed = currentState?.status === "failed";
  const showPause = snap.playing && !snap.waiting && !failed;

  const seekBar = (
    <div className="ls-progress">
      <div className="ls-track" aria-hidden="true">
        <div
          className="ls-track-fill"
          style={{
            background: `linear-gradient(90deg, var(--olive) 0 ${playedPct}%, var(--sage) ${playedPct}% ${preparedPct}%, var(--wash-sage) ${preparedPct}% 100%)`,
          }}
        />
        <span className="ls-knob" style={{ left: `calc(${playedPct}% - 8px)` }} />
      </div>
      <div className="ls-times">
        <span>{clock(elapsed)}</span>
        <span className="ls-mo">연한 곳은 준비 끝</span>
        <span>{exact ? clock(total) : `약 ${clock(total)}`}</span>
      </div>
      <div className="ls-legend ls-pc">
        <span className="ls-legend-swatch" aria-hidden="true" />
        연한 부분은 미리 준비해 둔 곳이라 끊기지 않아요.
      </div>
    </div>
  );

  const controls = (
    <div className="ls-controls">
      <button type="button" className="ls-icon-btn" aria-label="앞부분으로" onClick={() => player.previous()}>
        <PrevIcon />
      </button>
      <button type="button" className="ls-icon-btn is-mid" aria-label="15초 뒤로" onClick={() => player.seek(-15)}>
        −15
      </button>
      <button type="button" className="ls-play is-main" aria-label={failed ? "다시 시도" : showPause ? "멈추기" : snap.waiting ? "준비하는 중, 멈추기" : "재생"}
        onClick={() => (failed ? player.retry(snap.current) : player.toggle())}
      >
        {snap.waiting ? <Spinner size={28} /> : showPause ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
      </button>
      <button type="button" className="ls-icon-btn is-mid" aria-label="15초 앞으로" onClick={() => player.seek(15)}>
        +15
      </button>
      <button type="button" className="ls-icon-btn" aria-label="다음 부분으로" onClick={() => player.next()}>
        <NextIcon />
      </button>
    </div>
  );

  const speeds = (
    <div className="ls-speeds" role="group" aria-label="빠르기">
      <span className="ls-speeds-label ls-pc">빠르기</span>
      {SPEEDS.map((speed) => (
        <button key={speed} type="button" className={snap.speed === speed ? "ls-pill is-on" : "ls-pill"} aria-pressed={snap.speed === speed} onClick={() => player.setSpeed(speed)}>
          {speed}배
        </button>
      ))}
    </div>
  );

  // 첫 부분을 기다릴 때(알림 A)
  const waitingFirst = snap.waiting && snap.current === 0 && !snap.states.some((state) => state.status === "ready");

  return (
    <div className="ls-page ls-listen-page">
      <Header>
        <button type="button" className="ls-pill is-strong ls-pc" onClick={props.onEdit}>
          글 고치기
        </button>
        <button type="button" className="ls-pill is-quiet ls-pc" onClick={props.onNew}>
          새 글
        </button>
        <button type="button" className="ls-pill ls-pc" onClick={props.onHistory}>
          작업 내역
        </button>
      </Header>
      <div className="ls-mo-bar ls-mo">
        <button type="button" className="ls-text-btn is-ink" onClick={props.onEdit}>
          <BackIcon />
          글 고치기
        </button>
        <button type="button" className="ls-voice-pill" aria-label={`목소리 바꾸기, 지금은 ${props.voiceName}`} onClick={props.onOpenPicker}>
          {props.voiceName}
          <DownIcon />
        </button>
      </div>

      <main className="ls-listen-main">
        <article className="ls-article" aria-label="읽는 글">
          {parts.map((part, index) => {
            const state = snap.states[index];
            const isCurrent = index === snap.current;
            const done = index < snap.current || snap.finished;
            return (
              <Fragment key={index}>
                {part.sceneStart ? (
                  <div className="ls-scene" aria-hidden="true">
                    ⁂
                  </div>
                ) : null}
                <button
                  type="button"
                  ref={(node) => {
                    partRefs.current[index] = node;
                  }}
                  className={`ls-part${isCurrent && !snap.finished ? " is-current" : ""}${done ? " is-done" : ""}`}
                  aria-current={isCurrent && !snap.finished ? "true" : undefined}
                  onClick={() => player.tap(index)}
                >
                  {isCurrent && !snap.finished ? (
                    <span className="ls-now">{snap.waiting ? "준비하는 중" : failed || !snap.playing ? "멈춤" : "듣는 중"}</span>
                  ) : null}
                  {part.paragraphs.map((paragraph, p) => (
                    <span key={p} className="ls-para">
                      {paragraph}
                    </span>
                  ))}
                </button>
                {state?.status === "failed" && isCurrent ? <FailBox state={state} onRetry={() => player.retry(index)} onSkip={() => player.skip(index)} /> : null}
              </Fragment>
            );
          })}
          <p className="ls-hint ls-article-hint">글을 누르면 그 부분부터 들어요.</p>
        </article>

        <aside className="ls-player">
          {waitingFirst ? (
            <div className="ls-waiting" role="status">
              <Spinner size={64} />
              <p className="ls-amount-main">곧 들려드릴게요.</p>
              <p className="ls-hint">첫 부분을 짧게 나눠 두어서, 보통 몇 초면 시작해요.</p>
              <button type="button" className="ls-pill" onClick={props.onEdit}>
                그만두기
              </button>
            </div>
          ) : null}
          {waitingFirst ? null : (
            <div className="ls-mo">
              <ReceiveBox work={work} me={props.me} layout="mo" onHistory={props.onHistory} />
            </div>
          )}
          <div className={waitingFirst ? "ls-player-card is-hidden-mo" : "ls-player-card"}>
            <div className="ls-player-voice ls-pc">
              <span className="ls-voice-text">
                <span className="ls-hint">읽는 목소리</span>
                <span className="ls-voice-name">{props.voiceName}</span>
              </span>
              <button type="button" className="ls-pill is-strong" onClick={props.onOpenPicker}>
                목소리 바꾸기
              </button>
            </div>
            {seekBar}
            {controls}
            {speeds}
            {snap.finished ? (
              <p className="ls-hint" role="status">
                끝까지 들었어요. 재생을 누르면 처음부터 다시 들어요.
              </p>
            ) : null}
          </div>
          <p className="ls-hint ls-pc">목소리를 바꾸면 다음 부분부터 새 목소리로 읽어요. 빠르기는 바로 바뀌어요.</p>
          <div className="ls-pc">
            <ReceiveBox work={work} me={props.me} layout="pc" onHistory={props.onHistory} />
          </div>
          <p className="ls-hint ls-mo ls-center-text">
            {kept.filling ? (
              "화면을 닫으면 그때까지 만든 소리만 작업 내역에 남아요."
            ) : complete ? (
              <>
                나중에 받아도 돼요.{" "}
                <button type="button" className="ls-inline-link" onClick={props.onHistory}>
                  작업 내역
                </button>
                에 계속 있어요.
              </>
            ) : (
              "화면을 꺼도 이어서 들려요. 잠금 화면에서 멈추고 넘길 수 있어요."
            )}
          </p>
        </aside>
      </main>
    </div>
  );
}
