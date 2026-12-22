// 글 넣기(시안 '다듬은 안' Home·MHome, 알림 C·달 한도).
import { useMemo, useRef, useState, useSyncExternalStore } from "react";
import { countChars, cutToChars, minutesFor, REQUEST_MAX_CHARS, splitParts } from "../../shared/text.ts";
import { DEFAULT_RECIPE, describeRecipe, recipeKey, type SavedVoice } from "../../shared/voices.ts";
import type { ApiErrorCode, MeView } from "../api.ts";
import { blockOf, limitText, type LimitCode } from "../limits.ts";
import type { Voice } from "../App.tsx";
import { sampleKeyOf, type SamplePlayer } from "../sample.ts";
import { Header } from "./Header.tsx";
import { PauseIcon, PlayIcon, Spinner } from "./icons.tsx";

const number = (value: number) => value.toLocaleString("ko-KR");

export function voiceMeta(voice: Voice): string {
  const parts = describeRecipe(voice.recipe).split(" · ");
  const rest = voice.savedId ? parts : parts.slice(1);
  if (!voice.savedId && recipeKey(voice.recipe) === recipeKey(DEFAULT_RECIPE)) rest.push("추천");
  return rest.join(" · ");
}

export function HomeScreen(props: {
  me: MeView;
  text: string;
  onText: (text: string) => void;
  voice: Voice;
  voiceName: string;
  sample: SamplePlayer;
  onPickSaved: (voice: SavedVoice) => void;
  onOpenPicker: () => void;
  onListen: (text: string) => void;
  onHistory: () => void;
}) {
  const { me, text, voice, sample } = props;
  const area = useRef<HTMLTextAreaElement>(null);
  const [pasteNote, setPasteNote] = useState<string | null>(null);
  const snap = useSyncExternalStore(sample.subscribe, sample.getSnapshot);
  const count = countChars(text);
  const over = count > REQUEST_MAX_CHARS;
  const minutes = minutesFor(Math.min(count, REQUEST_MAX_CHARS));
  const block = limitText(blockOf(me));
  // 한 부분을 만들 때마다 하루 횟수를 하나 쓴다.
  const partCount = useMemo(() => (over ? 0 : splitParts(text).length), [over, text]);
  const mine = snap.key === sampleKeyOf(voice.recipe, null);
  const busy = mine && snap.busy;
  const playing = mine && !snap.busy && snap.playing;
  const missing = mine && snap.missing;

  const paste = async () => {
    setPasteNote(null);
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        setPasteNote("복사해 둔 글이 없어요.");
        return;
      }
      props.onText(text.trim() ? `${text.replace(/\s+$/, "")}\n\n${clip}` : clip);
    } catch {
      setPasteNote("붙여 넣기를 허락하지 않았어요. 글 칸을 길게 누르거나 Ctrl+V로 붙여 넣어 주세요.");
      area.current?.focus();
    }
  };

  return (
    <div className="ls-page">
      <Header>
        <span className="ls-header-note">
          글을 넣으면,
          <br />
          이어서 들려줘요.
        </span>
        <button type="button" className="ls-pill is-strong" onClick={props.onHistory}>
          작업 내역
        </button>
      </Header>
      <main className="ls-home">
        <section className="ls-home-main">
          <div>
            <h1 className="ls-title">들을 글을 넣어 주세요.</h1>
            <p className="ls-lede">
              <span className="ls-pc">붙여 넣고 듣기를 누르면, 오디오북처럼 차례로 읽어 줘요.</span>
              <span className="ls-mo">붙여 넣고 듣기를 누르면 차례로 읽어 줘요.</span>
            </p>
          </div>
          <div className="ls-field-head">
            <label htmlFor="listen-text" className="ls-label">
              들을 글
            </label>
            <span className={over ? "ls-count is-over" : "ls-count"} aria-live="polite">
              {number(count)} / {number(REQUEST_MAX_CHARS)}자
            </span>
          </div>
          <textarea
            id="listen-text"
            ref={area}
            className="ls-textarea"
            value={text}
            onChange={(event) => props.onText(event.target.value)}
            placeholder="여기에 들을 글을 붙여 넣어 주세요."
            spellCheck={false}
          />
          <div className="ls-row">
            <button type="button" className="ls-pill" onClick={() => void paste()}>
              붙여 넣기
            </button>
            <button type="button" className="ls-pill is-quiet" onClick={() => props.onText("")} disabled={!text}>
              지우기
            </button>
            <span className="ls-hint ls-pc">문단과 문장 끝에서 끊어 읽어서, 이어 들어도 자연스러워요.</span>
          </div>
          {pasteNote ? (
            <p className="ls-hint" role="status">
              {pasteNote}
            </p>
          ) : null}
        </section>

        <aside className="ls-home-side">
          <span className="ls-side-title ls-pc">읽어 줄 목소리</span>
          <div className="ls-voice-card">
            <button
              type="button"
              className="ls-play is-small"
              disabled={missing}
              aria-label={`${props.voiceName} 맛보기 ${busy ? "준비하는 중" : playing ? "멈추기" : "듣기"}`}
              onClick={() => sample.toggle(voice.recipe, null)}
            >
              {busy ? <Spinner /> : playing ? <PauseIcon /> : <PlayIcon />}
            </button>
            <span className="ls-voice-text">
              <span className="ls-voice-kicker ls-mo">읽어 줄 목소리</span>
              <span className="ls-voice-name">{props.voiceName}</span>
              <span className="ls-voice-meta">{voiceMeta(voice)}</span>
            </span>
            <button type="button" className="ls-voice-change" onClick={props.onOpenPicker}>
              <span className="ls-pc">목소리 바꾸기</span>
              <span className="ls-mo">바꾸기</span>
            </button>
          </div>
          {mine && snap.error ? <SampleError code={snap.error} /> : null}
          {missing ? <MakeSample block={blockOf(me)} leftToday={me.remainingToday} onMake={() => void sample.make(voice.recipe, null)} /> : null}

          {me.voices.length > 0 ? (
            <div className="ls-mine">
              <span className="ls-hint">내 목소리에서 바로 고르기</span>
              <div className="ls-pills" role="group" aria-label="내 목소리">
                {me.voices.map((row) => {
                  const on = voice.savedId === row.id;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      className={on ? "ls-pill is-on" : "ls-pill"}
                      aria-pressed={on}
                      onClick={() => {
                        props.onPickSaved(row);
                        void sample.play(row.recipe, null);
                      }}
                    >
                      {row.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="ls-go">
            <div className="ls-rule ls-pc" />
            {over ? (
              <div className="ls-notice" role="alert">
                <p className="ls-notice-title">한 번에 {number(REQUEST_MAX_CHARS)}자까지 들을 수 있어요.</p>
                <p className="ls-hint">앞부분만 먼저 듣고, 나머지는 다음에 넣어도 돼요.</p>
                <button type="button" className="ls-btn" onClick={() => props.onListen(cutToChars(text, REQUEST_MAX_CHARS))}>
                  앞 {number(REQUEST_MAX_CHARS)}자만 듣기
                </button>
                <button type="button" className="ls-btn is-quiet" onClick={() => area.current?.focus()}>
                  글 줄이기
                </button>
              </div>
            ) : (
              <>
                {block ? (
                  <div className="ls-notice" role="status">
                    <p className="ls-notice-title">{block.title}</p>
                    <p className="ls-hint">{block.detail}</p>
                  </div>
                ) : null}
                <div className="ls-amount">
                  <span className="ls-amount-main ls-pc">
                    {count > 0 ? `약 ${Math.max(1, Math.round(minutes))}분 분량이에요.` : "글을 넣으면 분량을 알려 드려요."}
                  </span>
                  <span className="ls-hint ls-pc">누르면 몇 초 안에 시작하고, 뒷부분은 듣는 동안 준비해요.</span>
                  <span className="ls-hint ls-mo">
                    {count > 0 ? `약 ${Math.max(1, Math.round(minutes))}분 분량 · 누르면 몇 초 안에 시작해요` : "글을 넣으면 분량을 알려 드려요."}
                  </span>
                  {!block && count > me.remaining ? (
                    <span className="ls-hint">이번 달 남은 글자보다 길어서, 앞부분만 들을 수 있어요.</span>
                  ) : !block && partCount > me.remainingToday ? (
                    <span className="ls-hint">오늘 남은 횟수보다 길어서, 앞부분만 들을 수 있어요.</span>
                  ) : null}
                </div>
                <button type="button" className="ls-listen" disabled={count === 0} onClick={() => props.onListen(text)}>
                  <PlayIcon />
                  듣기
                </button>
              </>
            )}
            <p className="ls-foot">
              <span className="ls-pc">
                오늘 {number(me.remainingToday)}번, 이번 달 {number(me.remaining)}자 남았어요.
              </span>
              <span className="ls-mo">
                오늘 {number(me.remainingToday)}번 · 이번 달 {number(me.remaining)}자 남음
              </span>
              <br />
              만든 글과 소리는 지울 때까지 작업 내역에 있어요.
            </p>
          </div>
        </aside>
      </main>
    </div>
  );
}

/** 아직 만들지 않은 맛보기: 횟수가 빠진다고 알리고, 이 단추를 누를 때만 만든다. */
export function MakeSample(props: { block: LimitCode | null; leftToday: number; onMake: () => void }) {
  const limit = limitText(props.block);
  return (
    <div className="ls-make" role="status">
      <p className="ls-hint">
        {limit
          ? `아직 만들지 않은 소리예요. ${limit.title} 새 소리는 만들 수 없어요.`
          : `아직 만들지 않은 소리예요. 만들면 오늘 남은 ${number(props.leftToday)}번에서 1번 빠져요.`}
      </p>
      {limit ? null : (
        <button type="button" className="ls-btn is-outline" onClick={props.onMake}>
          만들어 듣기
        </button>
      )}
    </div>
  );
}

export function SampleError({ code }: { code: string }) {
  const limit = limitText(code as ApiErrorCode);
  const text = limit
    ? `${limit.title} ${limit.detail}`
    : code === "busy"
      ? "요청이 몰렸어요. 잠시 뒤 다시 눌러 주세요."
      : "맛보기를 만들지 못했어요. 다시 눌러 주세요.";
  return (
    <p className="ls-hint ls-error" role="status">
      {text}
    </p>
  );
}
