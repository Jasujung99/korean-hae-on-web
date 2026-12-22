// 목소리 고르기(시안 '다듬은 안' HomeVoice·MVoice). PC는 가운데 창, 휴대폰은 아래에서 올라오는 시트(고르기 → 바꿔 듣기 → 저장).
// 단추는 고르기만 한다. 만들어 둔 맛보기가 있으면 바로 들려주고, 없으면 '만들어 듣기'를 눌러야 만든다(오늘 횟수가 빠진다).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { firstSentence } from "../../shared/text.ts";
import {
  ADJUST_SHOWN,
  ADJUST_STEPS,
  ADJUSTMENTS,
  AGES,
  baseOf,
  describeRecipe,
  GENDERS,
  hasAdjust,
  SAVED_VOICE_MAX,
  STYLES,
  VOICE_NAME_MAX,
  type Adjust,
  type Recipe,
  type SavedVoice,
} from "../../shared/voices.ts";
import type { Voice } from "../App.tsx";
import { type LimitCode } from "../limits.ts";
import { sampleKeyOf, type SamplePlayer } from "../sample.ts";
import { MakeSample, SampleError } from "./HomeScreen.tsx";
import { BackIcon, CloseIcon, PauseIcon, PlayIcon, Spinner } from "./icons.tsx";

function useNarrow(): boolean {
  const query = "(max-width: 720px)";
  const [narrow, setNarrow] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const onChange = () => setNarrow(list.matches);
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }, []);
  return narrow;
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

export function VoicePicker(props: {
  from: "home" | "listen";
  initial: Voice;
  saved: SavedVoice[];
  /** 새 맛보기를 만들 수 없는 까닭. 만들 수 있으면 null */
  block: LimitCode | null;
  /** 오늘 남은 횟수 */
  leftToday: number;
  ownText: string;
  sample: SamplePlayer;
  onClose: () => void;
  /** listen: '이 목소리로 듣기'처럼 바로 듣기까지 원할 때 */
  onUse: (voice: Voice, listen: boolean) => void;
  onSave: (name: string, recipe: Recipe) => Promise<SavedVoice>;
  onDelete: (id: string) => Promise<void>;
}) {
  const { sample, saved } = props;
  const narrow = useNarrow();
  const [mine, setMine] = useState<string | null>(props.initial.savedId);
  const [recipe, setRecipe] = useState<Recipe>(props.initial.recipe);
  const [cmp, setCmp] = useState<"before" | "after">("after");
  const [own, setOwn] = useState(false);
  const [step, setStep] = useState<"pick" | "adjust" | "save">("pick");
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState("");
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [askDelete, setAskDelete] = useState(false);
  const [busySave, setBusySave] = useState(false);
  const snap = useSyncExternalStore(sample.subscribe, sample.getSnapshot);
  const dialog = useRef<HTMLDivElement>(null);

  const adjusted = hasAdjust(recipe);
  const sentence = firstSentence(props.ownText);
  const targetRecipe = cmp === "before" ? baseOf(recipe) : recipe;
  const targetText = own && sentence ? sentence : null;
  const targetKey = sampleKeyOf(targetRecipe, targetText);
  const active = snap.key === targetKey;
  const busy = active && snap.busy;
  const playing = active && !snap.busy && snap.playing;
  const missing = active && snap.missing;
  const savedRow = mine ? saved.find((row) => row.id === mine) ?? null : null;
  const name = savedRow ? savedRow.name : "새로 고른 목소리";
  const meta = describeRecipe(recipe);
  const canSave = !savedRow && saved.length < SAVED_VOICE_MAX;

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
    // 열릴 때 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hear = (next: Recipe, options: { own?: boolean; cmp?: "before" | "after"; soon?: boolean } = {}) => {
    const nextOwn = options.own ?? false;
    const nextCmp = options.cmp ?? "after";
    setOwn(nextOwn);
    setCmp(nextCmp);
    const target = nextCmp === "before" ? baseOf(next) : next;
    const line = nextOwn && sentence ? sentence : null;
    // 만들어 둔 소리만 찾는다. 단추를 연달아 누르면 마지막 조합만 찾는다.
    if (options.soon) sample.playSoon(target, line);
    else void sample.play(target, line);
  };

  const change = (next: Recipe) => {
    setRecipe(next);
    setMine(null);
    setJustSaved(false);
    setAskDelete(false);
    hear(next, { soon: true });
  };

  const choose = (key: "g" | "a" | "s", value: number) => {
    if (recipe[key] === value) {
      if (!busy) sample.toggle(targetRecipe, targetText);
      return;
    }
    change({ ...recipe, [key]: value });
  };

  /** 내 글로 듣기는 늘 새로 만든다. 이 페이지에서 이미 받은 것만 바로 튼다. */
  const hearOwn = () => {
    setOwn(true);
    setCmp("after");
    void sample.make(recipe, sentence);
  };

  const adjust = (index: number, value: number) => {
    if (recipe.adj[index] === value) return;
    const adj = recipe.adj.slice() as Adjust;
    adj[index] = value;
    change({ ...recipe, adj });
  };

  const pickSaved = (row: SavedVoice) => {
    setMine(row.id);
    setRecipe(row.recipe);
    setJustSaved(false);
    setSaving(false);
    setAskDelete(false);
    hear(row.recipe);
  };

  const openSave = () => {
    setSaveError(null);
    setDraft(`${STYLES[recipe.s]?.label ?? "내 목소리"} ${saved.length + 1}`);
    if (narrow) setStep("save");
    else setSaving(true);
  };

  const doSave = async (thenListen: boolean) => {
    const nameText = draft.trim() || STYLES[recipe.s]?.label || "내 목소리";
    setBusySave(true);
    setSaveError(null);
    try {
      const row = await props.onSave([...nameText].slice(0, VOICE_NAME_MAX).join(""), recipe);
      setMine(row.id);
      setSaving(false);
      setJustSaved(true);
      if (thenListen) props.onUse({ recipe, savedId: row.id }, true);
      else if (narrow) props.onUse({ recipe, savedId: row.id }, false);
    } catch {
      setSaveError("저장하지 못했어요. 다시 눌러 주세요.");
    } finally {
      setBusySave(false);
    }
  };

  const doDelete = async () => {
    if (!savedRow) return;
    try {
      await props.onDelete(savedRow.id);
      setMine(null);
      setAskDelete(false);
    } catch {
      setSaveError("지우지 못했어요. 다시 눌러 주세요.");
    }
  };

  const use = () => props.onUse({ recipe, savedId: savedRow?.id ?? null }, true);

  const status = busy
    ? snap.making
      ? "새로 만들고 있어요. 몇 초면 돼요."
      : "만들어 둔 소리를 찾고 있어요."
    : !active
      ? "듣기를 누르면 맛보기를 들려줘요."
      : own
        ? "들을 글의 첫 문장이에요."
        : cmp === "before"
          ? "바꾸기 전 소리예요."
          : "만들어 둔 소리예요. 다시 들어도 횟수는 안 빠져요.";
  const makeSample = missing ? (
    <MakeSample block={props.block} leftToday={props.leftToday} onMake={() => void sample.make(targetRecipe, targetText)} />
  ) : null;

  const pill = (on: boolean) => (on ? "ls-pill is-on" : "ls-pill");

  const playButton = (size: "big" | "small") => (
    <button
      type="button"
      className={size === "big" ? "ls-play" : "ls-play is-small"}
      disabled={missing}
      aria-label={busy ? "준비하는 중" : playing ? "멈추기" : "듣기"}
      onClick={() => {
        if (!busy) sample.toggle(targetRecipe, targetText);
      }}
    >
      {busy ? <Spinner /> : playing ? <PauseIcon /> : <PlayIcon />}
    </button>
  );

  const chooseSection = (
    <div className="ls-pick-choose">
      {saved.length > 0 ? (
        <div className="ls-group">
          <span className="ls-group-title">내 목소리</span>
          <div className="ls-pills" role="group" aria-label="내 목소리">
            {saved.map((row) => (
              <button key={row.id} type="button" className={pill(mine === row.id)} aria-pressed={mine === row.id} onClick={() => pickSaved(row)}>
                {row.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      <div className="ls-group">
        <span className="ls-group-title">누가 읽을까요?</span>
        <div className="ls-who">
          <div className="ls-pills" role="group" aria-label="성별">
            {GENDERS.map((label, index) => (
              <button key={label} type="button" className={`${pill(recipe.g === index)} is-gender`} aria-pressed={recipe.g === index} onClick={() => choose("g", index)}>
                {label}
              </button>
            ))}
          </div>
          <div className="ls-pills" role="group" aria-label="나이대">
            {AGES.map((label, index) => (
              <button key={label} type="button" className={pill(recipe.a === index)} aria-pressed={recipe.a === index} onClick={() => choose("a", index)}>
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="ls-group">
        <span className="ls-group-title">어떤 낭독으로 읽을까요?</span>
        <div className="ls-styles" role="group" aria-label="낭독 결">
          {STYLES.map((row, index) => (
            <button
              key={row.label}
              type="button"
              className={recipe.s === index ? "ls-style is-on" : "ls-style"}
              aria-pressed={recipe.s === index}
              onClick={() => choose("s", index)}
            >
              <span className="ls-style-label">{row.label}</span>
              <span className="ls-style-desc">{row.desc}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  const sampleCard = (
    <div className="ls-sample-card">
      <div className="ls-sample-head">
        {playButton("big")}
        <span className="ls-voice-text">
          <span className="ls-voice-name">{name}</span>
          <span className="ls-voice-meta">{meta}</span>
        </span>
      </div>
      <div className="ls-sample-bar ls-pc">
        <span className="ls-bar" aria-hidden="true">
          <i style={{ width: active && snap.duration > 0 ? `${Math.min(100, (snap.position / snap.duration) * 100)}%` : "0%" }} />
        </span>
        <span className="ls-hint">{active && snap.duration > 0 ? `${clock(snap.position)} / ${clock(snap.duration)}` : "0:00"}</span>
      </div>
      {makeSample}
      <div className="ls-sample-status">
        <span role="status">{missing || (active && snap.error) ? "" : status}</span>
        {sentence && !busy ? (
          <button type="button" className="ls-link" disabled={props.block !== null && !sample.has(recipe, sentence)} onClick={hearOwn}>
            {sample.has(recipe, sentence) ? "내 글로 듣기" : "내 글로 듣기 (1번 빠짐)"}
          </button>
        ) : null}
      </div>
      {active && snap.error ? <SampleError code={snap.error} /> : null}
      {adjusted && !busy ? (
        <div className="ls-compare" role="group" aria-label="비교해 듣기">
          <span className="ls-compare-title">
            <span className="ls-pc">비교해 듣기</span>
            <span className="ls-mo">비교</span>
          </span>
          {(["before", "after"] as const).map((which) => (
            <button key={which} type="button" className={pill(cmp === which)} aria-pressed={cmp === which} onClick={() => hear(recipe, { own, cmp: which })}>
              {which === "before" ? "바꾸기 전" : "바꾼 뒤"}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );

  const adjustSection = (
    <div className="ls-adjust">
      <div className="ls-adjust-head">
        <span className="ls-side-title">들어 보니 어때요?</span>
        <button type="button" className="ls-link" disabled={!adjusted} onClick={() => change({ ...recipe, adj: [0, 0, 0, 0] })}>
          처음대로
        </button>
      </div>
      <p className="ls-hint">고르기만 해서는 횟수가 안 빠져요.</p>
      {ADJUST_SHOWN.map((index) => {
        const row = ADJUSTMENTS[index];
        return (
          <div key={row.name} className="ls-adjust-row" role="group" aria-label={row.name}>
            <span className="ls-adjust-name">{row.name}</span>
            {ADJUST_STEPS.map((value) => (
              <button key={value} type="button" className={pill(recipe.adj[index] === value)} aria-pressed={recipe.adj[index] === value} onClick={() => adjust(index, value)}>
                {row.words[value + 2]}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );

  const footNote = justSaved
    ? "저장했어요. 다음에도 내 목소리에서 바로 골라요."
    : savedRow
      ? "내 목소리를 쓰고 있어요. 바꾸면 새 목소리로 저장할 수 있어요."
      : saved.length >= SAVED_VOICE_MAX
        ? `내 목소리는 ${SAVED_VOICE_MAX}개까지 저장해요.`
        : "마음에 들면 저장해 두세요. 다음에 한 번에 골라요.";

  const useLabel = props.from === "listen" ? "이 목소리로 이어 듣기" : "이 목소리로 듣기";

  // ── 휴대폰: 저장 시트 ──
  if (narrow && step === "save") {
    return (
      <div className="ls-backdrop" onClick={props.onClose}>
        <div className="ls-sheet is-short" role="dialog" aria-modal="true" aria-label="목소리 저장" tabIndex={-1} ref={dialog} onClick={(event) => event.stopPropagation()}>
          <span className="ls-grip" aria-hidden="true" />
          <span className="ls-side-title">이 목소리에 이름을 붙여요</span>
          <span className="ls-voice-meta">{meta}</span>
          <label htmlFor="voice-name" className="ls-group-title">
            이름
          </label>
          <input id="voice-name" className="ls-input" value={draft} maxLength={VOICE_NAME_MAX} onChange={(event) => setDraft(event.target.value)} />
          <span className="ls-hint">이름은 바꿔도 돼요. 다음부터 글 넣기 화면에서 한 번에 골라요.</span>
          {saveError ? <p className="ls-hint ls-error">{saveError}</p> : null}
          <button type="button" className="ls-listen" disabled={busySave} onClick={() => void doSave(true)}>
            저장하고 듣기
          </button>
          <button type="button" className="ls-text-btn" disabled={busySave} onClick={() => void doSave(false)}>
            저장만 하기
          </button>
        </div>
      </div>
    );
  }

  // ── 휴대폰: 고르기 · 바꿔 듣기 ──
  if (narrow) {
    return (
      <div className="ls-backdrop" onClick={props.onClose}>
        <div className="ls-sheet" role="dialog" aria-modal="true" aria-label="목소리 고르기" tabIndex={-1} ref={dialog} onClick={(event) => event.stopPropagation()}>
          <span className="ls-grip" aria-hidden="true" />
          <div className="ls-sheet-head">
            {step === "adjust" ? (
              <button type="button" className="ls-icon-btn is-bare" aria-label="고르기로 돌아가기" onClick={() => setStep("pick")}>
                <BackIcon />
              </button>
            ) : null}
            <span className="ls-sheet-title">{step === "adjust" ? "바꿔 듣기" : "목소리 고르기"}</span>
            <button type="button" className="ls-text-btn" onClick={props.onClose}>
              닫기
            </button>
          </div>
          <div className="ls-sheet-body">
            {step === "pick" ? (
              <>
                {chooseSection}
                <div className="ls-group">
                  <p className="ls-hint">들어 보고 높이·발음·쉼을 바꿀 수 있어요.</p>
                  <button type="button" className="ls-pill is-strong" onClick={() => setStep("adjust")}>
                    높이·발음·쉼 바꾸기
                  </button>
                </div>
              </>
            ) : (
              <>
                {sampleCard}
                {adjustSection}
              </>
            )}
          </div>
          <div className="ls-sheet-foot">
            {step === "pick" ? (
              <>
                <div className="ls-mini">
                  {playButton("small")}
                  <span className="ls-voice-text">
                    <span className="ls-mini-name">{savedRow ? savedRow.name : meta}</span>
                    {missing || (active && snap.error) ? null : <span className="ls-hint">{status}</span>}
                  </span>
                </div>
                {makeSample}
                {active && snap.error ? <SampleError code={snap.error} /> : null}
                <button type="button" className="ls-listen" onClick={use}>
                  {useLabel}
                </button>
              </>
            ) : (
              <div className="ls-row is-fill">
                {canSave ? (
                  <button type="button" className="ls-btn is-outline is-save" onClick={openSave}>
                    저장
                  </button>
                ) : null}
                <button type="button" className="ls-listen" onClick={use}>
                  {useLabel}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── PC: 가운데 창 ──
  return (
    <div className="ls-backdrop" onClick={props.onClose}>
      <div className="ls-modal" role="dialog" aria-modal="true" aria-labelledby="picker-title" tabIndex={-1} ref={dialog} onClick={(event) => event.stopPropagation()}>
        <div className="ls-modal-head">
          <div>
            <h2 id="picker-title" className="ls-modal-title">
              목소리 고르기
            </h2>
            <p className="ls-hint">만들어 둔 소리는 바로 들려요. 없으면 '만들어 듣기'를 누를 때만 만들어요.</p>
          </div>
          <button type="button" className="ls-icon-btn" aria-label="닫기" onClick={props.onClose}>
            <CloseIcon />
          </button>
        </div>
        <div className="ls-modal-body">
          {chooseSection}
          <div className="ls-pick-listen">
            {sampleCard}
            {adjustSection}
          </div>
        </div>
        <div className="ls-modal-foot">
          {saving ? (
            <div className="ls-save-inline">
              <label htmlFor="voice-name" className="ls-group-title">
                이름
              </label>
              <input
                id="voice-name"
                className="ls-input"
                value={draft}
                maxLength={VOICE_NAME_MAX}
                autoFocus
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void doSave(false);
                }}
              />
              <button type="button" className="ls-btn is-outline" disabled={busySave} onClick={() => void doSave(false)}>
                저장
              </button>
              <button type="button" className="ls-text-btn" onClick={() => setSaving(false)}>
                취소
              </button>
            </div>
          ) : (
            <div className="ls-foot-note">
              <span className="ls-hint">{saveError ?? footNote}</span>
              {savedRow && !askDelete ? (
                <button type="button" className="ls-link" onClick={() => setAskDelete(true)}>
                  이 목소리 지우기
                </button>
              ) : null}
              {savedRow && askDelete ? (
                <span className="ls-row">
                  <button type="button" className="ls-btn is-outline" onClick={() => void doDelete()}>
                    지우기
                  </button>
                  <button type="button" className="ls-text-btn" onClick={() => setAskDelete(false)}>
                    취소
                  </button>
                </span>
              ) : null}
              {canSave && !justSaved ? (
                <button type="button" className="ls-btn is-outline" onClick={openSave}>
                  이 목소리 저장
                </button>
              ) : null}
            </div>
          )}
          <button type="button" className="ls-listen is-auto" onClick={use}>
            <PlayIcon size={13} />
            {useLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
