// 콘텐츠 운영 화면(/teach/content).
// 단어·예문 추가·수정·숨기기·판 기록과 목소리별 음원 상태·미리듣기를 한 화면에서 다룬다.
import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { CONTENT_VOICES } from "../../../content/practice-voices.ts";
import { READING_HINT, SENTENCE_READING_HINT, parseReading, parseSentenceReading } from "../../../content/sound-reading.ts";
import type {
  ContentAudioCell,
  ContentItemView,
  ContentPartnerRow,
  ContentReleaseStatusView,
  ContentStageSection,
  ContentStageZeroRow,
  ContentTurnsCell,
  ContentVersionRow,
  DraftAudioReviewRow,
  TeacherContentView,
} from "../../../server/preview/contract.ts";
import { PreviewApiError, teacherApi } from "../../preview/api";
import { usePractice } from "../../preview/PracticeContext";
import { ScreenTitle } from "../../ui";
import { hasBatchim } from "../canvas/parts";
import { formatDay } from "./format";

const CONTEXT_LABEL: Record<string, string> = {
  medial_vcv: "모음 사이",
  initial_high: "어두 ㅣ·ㅜ",
  initial_nonhigh: "어두 ㅏ·ㅓ·ㅗ",
};

const STATE_LABEL: Record<ContentAudioCell["state"], string> = {
  approved: "승인",
  draft: "초안",
  stale: "다시 만들어야 함",
  missing: "없음",
};

const FIELD_LABEL: Record<string, string> = {
  created: "추가",
  word: "단어",
  reading: "실제 발음",
  exampleReadings: "예문 실제 발음",
  consonant: "자음",
  stage: "단계",
  substage: "세부 단계",
  pos: "품사",
  gloss: "뜻",
  scene: "장면",
  example: "예문",
  related: "함께 쓰는 말",
  note: "메모",
  status: "상태",
};

type ConfirmGen = {
  itemId: string;
  word: string;
  kind: "word" | "sentence" | "sentence_turns";
  /** 예문이면 몇 번 예문인지(1~5) */
  exampleIndex?: number;
  voiceKey: string;
  voiceName: string;
  stalePlayUrl: string | null;
  origin: "cell" | "draft";
  draftAssetId?: string;
  /** 단어 카드 비교 낱말(단어표에 없는 낱말)이면 그 낱말. 이때 itemId는 "" */
  partnerWord?: string;
  /** Stage 0 소리(단어표에 없는 것)면 그 음원 이름(예: pw-아자). 이때 itemId는 "" */
  stage0Base?: string;
};

/** 교체 표시의 열쇠: 단어·목소리·판·몇 번 예문 */
function replaceKey(target: ConfirmGen): string {
  if (target.stage0Base) return `stage0:${target.stage0Base}:${target.voiceKey}`;
  if (target.partnerWord) return `partner:${target.partnerWord}:${target.voiceKey}`;
  return `${target.itemId}:${target.kind}:${target.exampleIndex ?? 1}:${target.voiceKey}`;
}

/** 예문 하나의 음성 한 벌: 말하듯이·또박또박 × 세 목소리 */
const EXAMPLE_KINDS = ["sentence", "sentence_turns"] as const;
const EXAMPLE_SET_SIZE = EXAMPLE_KINDS.length * CONTENT_VOICES.length;

/**
 * 글자가 바뀌어 음성을 새로 만들어야 하는 예문 번호(저장한 뒤의 번호).
 * 1번과 2~5번은 음원 이름 짓는 법이 달라서, 서로 자리를 옮긴 예문도 새로 만든다. 2~5번끼리 순서만 바꾼 것은 음성을 그대로 쓴다.
 */
function changedExamples(item: ContentItemView, example: string, extras: readonly string[]): number[] {
  const oldExtras = new Set((item.extraExamples ?? []).map((row) => row.text));
  const first = example && example !== item.example.trim() ? [1] : [];
  return [...first, ...extras.flatMap((text, index) => (oldExtras.has(text) ? [] : [index + 2]))];
}

/** 서버에 보내는 표시 칸 */
function markBody(target: ConfirmGen) {
  const untabled = target.stage0Base ?? target.partnerWord;
  if (untabled) {
    return { itemId: null, partnerWord: untabled, kind: "word" as const, exampleIndex: 1, voiceKey: target.voiceKey };
  }
  return {
    itemId: target.itemId,
    kind: target.kind,
    exampleIndex: target.kind === "word" ? 1 : (target.exampleIndex ?? 1),
    voiceKey: target.voiceKey,
  };
}

/** 승인된 음성 다시 만들기: ⟳은 교체 표시, 표시한 칸에 [지금 만들기]·✕ */
type ReplaceApi = {
  enabled: boolean;
  isMarked: (target: ConfirmGen) => boolean;
  toggle: (target: ConfirmGen) => void;
  makeNow: (target: ConfirmGen) => void;
  /** 예문을 고친 뒤 그 예문들의 음성을 한 벌씩 이어서 만든다 */
  makeExamples: (item: Pick<ContentItemView, "id" | "word">, exampleIndexes: readonly number[]) => void;
  /** 오늘 남은 한도. 아직 모르면 null */
  remaining: number | null;
  making: boolean;
};

const ReplaceContext = createContext<ReplaceApi>({
  enabled: false,
  isMarked: () => false,
  toggle: () => undefined,
  makeNow: () => undefined,
  makeExamples: () => undefined,
  remaining: null,
  making: false,
});

function ReplaceControls({ target, label }: { target: ConfirmGen; label: string }) {
  const replace = useContext(ReplaceContext);
  if (!replace.enabled) return null;
  if (replace.isMarked(target)) {
    return (
      <>
        <button
          type="button"
          className="co-replace-btn is-now"
          disabled={replace.making}
          aria-label={`${label} 지금 다시 만들기`}
          onClick={() => replace.makeNow(target)}
        >
          지금 만들기
        </button>
        <button
          type="button"
          className="co-replace-btn"
          aria-label={`${label} 교체 표시 지우기`}
          title="교체 표시 지우기"
          onClick={() => replace.toggle(target)}
        >
          ✕
        </button>
      </>
    );
  }
  return (
    <button
      type="button"
      className="co-replace-btn"
      aria-label={`${label} 교체 표시`}
      title="다시 만들 음성으로 표시"
      onClick={() => replace.toggle(target)}
    >
      ⟳
    </button>
  );
}

/** 승인 칸을 교체 표시 단추와 함께 감싼다 */
function ReplaceWrap({ target, label, children }: { target: ConfirmGen | null; label: string; children: ReactNode }) {
  const replace = useContext(ReplaceContext);
  if (!target || !replace.enabled) return <>{children}</>;
  const marked = replace.isMarked(target);
  return (
    <span className={`co-cell-wrap${marked ? " is-marked" : ""}`}>
      {children}
      {marked ? <span className="co-replace-tag">교체 예정</span> : null}
      <ReplaceControls target={target} label={label} />
    </span>
  );
}

function formatDurationSec(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "길이 미확인";
  return `${(ms / 1000).toFixed(1)}초`;
}

function formatRelativeTime(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "방금";
  const diffSec = Math.floor((Date.now() - parsed) / 1000);
  if (diffSec < 60) return "방금";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}분 전`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}시간 전`;
  return formatDay(iso);
}

function PlayIcon() {
  return (
    <svg className="co-icon" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 2.2v7.6L10 6 3 2.2Z" />
    </svg>
  );
}

function GenerateIcon() {
  return (
    <svg className="co-icon" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

function AudioCellButton({
  voiceShort,
  voiceName,
  kindLabel,
  cell,
  busy,
  readOnly,
  ttsReady,
  isGenerating,
  onPlay,
  onRequestGenerate,
}: {
  voiceShort: string;
  voiceName: string;
  kindLabel: string;
  cell: ContentAudioCell;
  busy: boolean;
  readOnly: boolean;
  ttsReady: boolean;
  isGenerating: boolean;
  onPlay: (url: string, label: string) => void;
  onRequestGenerate?: () => void;
}) {
  const isMissing = cell.state === "missing";
  const isStale = cell.state === "stale";
  const canGenerate = !readOnly && ttsReady && (isMissing || isStale) && Boolean(onRequestGenerate);
  const playable = !isMissing && Boolean(cell.playUrl);
  const stateText = STATE_LABEL[cell.state];
  const actionText = isGenerating
    ? "만드는 중"
    : canGenerate
      ? isStale
        ? "다시 만들기"
        : "생성"
      : playable
        ? "재생"
        : "생성 준비 안 됨";
  const label = `${voiceName} ${kindLabel} 음원, ${stateText}, ${actionText}`;
  const disabled = isGenerating || (!canGenerate && (!playable || busy));

  return (
    <button
      type="button"
      className={`co-cell is-${cell.state}${isGenerating ? " is-generating" : ""}`}
      aria-label={label}
      title={
        isGenerating
          ? "만드는 중…"
          : isMissing && !readOnly && !ttsReady
            ? "생성 준비 안 됨"
            : isStale
              ? "글자가 바뀌어 다시 만들어야 해요"
              : `${voiceName} · ${stateText}`
      }
      disabled={disabled}
      onClick={() => {
        if (canGenerate) {
          onRequestGenerate?.();
        } else if (cell.playUrl) {
          onPlay(cell.playUrl, `${voiceName} ${kindLabel}`);
        }
      }}
    >
      {isGenerating ? (
        <span>만드는 중…</span>
      ) : (
        <>
          {playable ? <PlayIcon /> : <GenerateIcon />}
          <span>{voiceShort}</span>
          {isStale ? (
            <span className="co-stale-mark" aria-hidden="true">
              !
            </span>
          ) : null}
        </>
      )}
    </button>
  );
}

function AudioVoiceRow({
  kindLabel,
  cells,
  busy,
  readOnly,
  ttsReady = false,
  generatingVoice = null,
  onPlay,
  onRequestGenerate,
  replaceTarget,
}: {
  kindLabel: string;
  cells: Record<string, ContentAudioCell>;
  busy: boolean;
  readOnly: boolean;
  ttsReady?: boolean;
  generatingVoice?: string | null;
  onPlay: (url: string, label: string) => void;
  onRequestGenerate?: (voiceKey: string, voiceName: string, cell: ContentAudioCell) => void;
  /** 승인된 칸을 다시 만들 때의 대상(교체 표시용) */
  replaceTarget?: (voiceKey: string, voiceName: string) => ConfirmGen;
}) {
  return (
    <div className="co-voices" role="group" aria-label={`${kindLabel} 목소리별 음원`}>
      {CONTENT_VOICES.map((voice) => {
        const cell = cells[voice.key] ?? {
          state: "missing" as const,
          assetId: null,
          audioId: "",
          playUrl: null,
          durationMs: null,
          generatedAt: null,
          source: null,
        };
        return (
          <ReplaceWrap
            key={voice.key}
            target={cell.state === "approved" && replaceTarget ? replaceTarget(voice.key, voice.voice) : null}
            label={`${voice.voice} ${kindLabel}`}
          >
          <AudioCellButton
            voiceShort={voice.short}
            voiceName={voice.voice}
            kindLabel={kindLabel}
            cell={cell}
            busy={busy}
            readOnly={readOnly}
            ttsReady={ttsReady}
            isGenerating={generatingVoice === voice.key}
            onPlay={onPlay}
            onRequestGenerate={
              onRequestGenerate ? () => onRequestGenerate(voice.key, voice.voice, cell) : undefined
            }
          />
          </ReplaceWrap>
        );
      })}
    </div>
  );
}

/** 누르면 아래에 상세 칸이 열리는 낱말. 글자와 다르게 읽는 소리는 옆에 작게 보인다. */
function WordButton({ word, reading, open, onToggle }: { word: string; reading?: string; open: boolean; onToggle: () => void }) {
  return (
    <span className="co-word-label">
      <button type="button" className="co-word-btn" aria-expanded={open} onClick={onToggle}>
        {word}
      </button>
      {reading ? <small className="co-reading">읽기 {reading}</small> : null}
    </span>
  );
}

function saveErrorMessage(error: unknown): string {
  return error instanceof PreviewApiError && error.serverMessage ? error.serverMessage : "저장하지 못했어요. 다시 시도해 주세요.";
}

/** 비교 낱말·Stage 0 소리의 상세 칸. 글자는 고치지 않고 실제 발음만 고친다. */
function ReadingPanel({
  word,
  reading,
  note,
  colSpan,
  save,
  onSaved,
  onCancel,
}: {
  word: string;
  reading?: string;
  note?: string;
  colSpan: number;
  save: (reading: string) => Promise<unknown>;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(reading ?? word);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!parseReading(value, word).ok) {
      setError(READING_HINT);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await save(value.trim());
      onSaved();
    } catch (failure) {
      setError(saveErrorMessage(failure));
      setBusy(false);
    }
  };

  return (
    <tr className="co-edit-row">
      <td colSpan={colSpan}>
        <form className="co-edit-form" onSubmit={(event) => void submit(event)} noValidate aria-label={`${word} 실제 발음`}>
          <div className="co-reading-line">
            <label className="acct-field">
              <span>실제 발음</span>
              <input value={value} autoFocus onChange={(event) => setValue(event.target.value)} />
            </label>
            <div className="co-edit-actions">
              <button type="submit" disabled={busy}>
                {busy ? "저장하는 중…" : "저장"}
              </button>
              <button type="button" disabled={busy} onClick={onCancel}>
                취소
              </button>
            </div>
          </div>
          {error ? (
            <p className="acct-error" role="alert">
              {error}
            </p>
          ) : null}
          {note ? <p className="co-sub">{note}</p> : null}
        </form>
      </td>
    </tr>
  );
}

/** 단어 카드 "비교해 보세요." 줄의 상대 낱말 중 단어표에 없는 것. 단어 칸처럼 듣기·⟳ 교체·초안 검수를 한다. */
function PartnerTable({
  rows,
  drafts,
  busy,
  readOnly,
  ttsReady,
  generatingKey,
  readingsReady,
  onPlay,
  onRequestGenerate,
  onApprove,
  onReject,
  onChanged,
}: {
  rows: ContentPartnerRow[];
  drafts: DraftAudioReviewRow[];
  busy: boolean;
  readOnly: boolean;
  ttsReady: boolean;
  generatingKey: string | null;
  readingsReady: boolean;
  onPlay: (url: string, label: string) => void;
  onRequestGenerate: (confirm: ConfirmGen) => void;
  onApprove: (assetId: string) => void;
  onReject: (assetId: string) => void;
  onChanged: () => void;
}) {
  const [openWord, setOpenWord] = useState<string | null>(null);
  // 초안이 생기면 펼치고, 마지막 초안을 처리해도 직접 접기 전까지 열어 둔다.
  const hasDrafts = drafts.length > 0;
  const [expanded, setExpanded] = useState(hasDrafts);
  useEffect(() => {
    if (hasDrafts) setExpanded(true);
  }, [hasDrafts]);
  if (rows.length === 0) return null;
  const target = (row: ContentPartnerRow, voiceKey: string, voiceName: string): ConfirmGen => ({
    itemId: "",
    partnerWord: row.word,
    word: row.word,
    kind: "word",
    voiceKey,
    voiceName,
    stalePlayUrl: null,
    origin: "cell",
  });
  return (
    <section className="tc-section co-partners" aria-labelledby="partners-title">
      <details open={expanded} onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary>
          <h3 id="partners-title">
            <span>비교 낱말</span>
            <small>
              단어표 밖 · {rows.length}개{drafts.length > 0 ? ` · 음원 초안 ${drafts.length}` : ""}
            </small>
          </h3>
        </summary>
        <p className="co-sub">단어 카드 "비교해 보세요." 줄에서 들려주는 낱말이에요. 단어표에 없어서 여기서 따로 관리해요.</p>
        <div className="tc-table-wrap">
          <table className="tc-table co-partners-table">
            <caption className="visually-hidden">비교 낱말 목록</caption>
            <thead>
              <tr>
                <th scope="col">낱말</th>
                <th scope="col">자음</th>
                <th scope="col">쓰이는 카드</th>
                <th scope="col">음원 E · S · C</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const prefix = `partner:${row.word}:`;
                const generatingVoice = generatingKey?.startsWith(prefix) ? generatingKey.slice(prefix.length) : null;
                const { audioBase } = row;
                const open = openWord === row.word;
                return (
                  <Fragment key={row.word}>
                    <tr>
                      <th scope="row">
                        {readingsReady && audioBase ? (
                          <WordButton
                            word={row.word}
                            reading={row.reading}
                            open={open}
                            onToggle={() => setOpenWord(open ? null : row.word)}
                          />
                        ) : (
                          row.word
                        )}
                      </th>
                      <td>{row.consonant}</td>
                      <td>{row.usedBy.join(", ")}</td>
                      <td>
                        <AudioVoiceRow
                          kindLabel={`${row.word} 비교 낱말`}
                          cells={row.audio}
                          busy={busy}
                          readOnly={readOnly}
                          ttsReady={ttsReady}
                          generatingVoice={generatingVoice}
                          onPlay={onPlay}
                          onRequestGenerate={(voiceKey, voiceName) => onRequestGenerate(target(row, voiceKey, voiceName))}
                          replaceTarget={(voiceKey, voiceName) => target(row, voiceKey, voiceName)}
                        />
                      </td>
                    </tr>
                    {open && audioBase ? (
                      <ReadingPanel
                        word={row.word}
                        reading={row.reading}
                        colSpan={4}
                        save={(reading) => teacherApi.saveSoundReading(audioBase, reading)}
                        onSaved={() => {
                          setOpenWord(null);
                          onChanged();
                        }}
                        onCancel={() => setOpenWord(null)}
                      />
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <DraftReviewList
          drafts={drafts}
          busy={busy}
          readOnly={readOnly}
          ttsReady={ttsReady}
          generatingKey={generatingKey}
          confirmGen={null}
          genError={null}
          onPlay={onPlay}
          onRequestRegenerate={onRequestGenerate}
          onConfirmGenerate={() => undefined}
          onCancelGenerate={() => undefined}
          onApprove={onApprove}
          onReject={onReject}
        />
      </details>
    </section>
  );
}

function StageZeroTable({
  rows,
  drafts,
  busy,
  readOnly,
  ttsReady,
  generatingKey,
  genError,
  readingsReady,
  onPlay,
  onRequestGenerate,
  onApprove,
  onReject,
  onChanged,
}: {
  rows: ContentStageZeroRow[];
  drafts: DraftAudioReviewRow[];
  busy: boolean;
  readOnly: boolean;
  ttsReady: boolean;
  generatingKey: string | null;
  genError: { itemId: string; message: string } | null;
  readingsReady: boolean;
  onPlay: (url: string, label: string) => void;
  onRequestGenerate: (confirm: ConfirmGen) => void;
  onApprove: (assetId: string) => void;
  onReject: (assetId: string) => void;
  onChanged: () => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  // 단어표 낱말의 음원을 쓰는 칸은 그 단어 칸과 같은 표시를 쓴다. 나머지는 음원 이름으로 가리킨다.
  const target = (row: ContentStageZeroRow, voiceKey: string, voiceName: string): ConfirmGen => ({
    itemId: row.itemId ?? "",
    ...(row.itemId ? {} : { stage0Base: row.audioBase }),
    word: row.stimulus,
    kind: "word",
    voiceKey,
    voiceName,
    stalePlayUrl: null,
    origin: "cell",
  });
  const generatingVoiceOf = (row: ContentStageZeroRow) => {
    const prefix = row.itemId ? `${row.itemId}:word:` : `stage0:${row.audioBase}:`;
    return generatingKey?.startsWith(prefix) ? generatingKey.slice(prefix.length) : null;
  };
  const failed = genError && rows.some((row) => row.audioBase === genError.itemId) ? genError.message : null;
  return (
    <section className="tc-section co-stage0" aria-labelledby="stage0-title">
      <h3 id="stage0-title">
        <span className="tc-num">00</span>
        <span>Stage 0 · 의사단어와 첫 듣기 칸</span>
        <small>{rows.length}개{drafts.length > 0 ? ` · 음원 초안 ${drafts.length}` : ""}</small>
      </h3>
      <div className="tc-table-wrap">
        <table className="tc-table co-stage0-table">
          <caption className="visually-hidden">Stage 0 의사단어와 첫 듣기 칸 목록</caption>
          <thead>
            <tr>
              <th scope="col">소리</th>
              <th scope="col">구분</th>
              <th scope="col">자음</th>
              <th scope="col">보기 낱말</th>
              <th scope="col">음원 E · S · C</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const { audioBase, itemId } = row;
              const open = openId === row.id;
              return (
                <Fragment key={row.id}>
                  <tr>
                    <th scope="row">
                      {readingsReady && audioBase ? (
                        <WordButton
                          word={row.stimulus}
                          reading={row.reading}
                          open={open}
                          onToggle={() => setOpenId(open ? null : row.id)}
                        />
                      ) : (
                        row.stimulus
                      )}
                    </th>
                    <td>
                      {row.kind === "pseudoword" ? "의사단어" : "첫 듣기"} · {CONTEXT_LABEL[row.context] ?? row.context}
                    </td>
                    <td>{row.consonant}</td>
                    <td>{row.word ? row.word : <span className="tc-none">-</span>}</td>
                    <td>
                      <AudioVoiceRow
                        kindLabel={row.stimulus}
                        cells={row.audio}
                        busy={busy}
                        readOnly={readOnly || !(itemId || audioBase)}
                        ttsReady={ttsReady}
                        generatingVoice={generatingVoiceOf(row)}
                        onPlay={onPlay}
                        onRequestGenerate={(voiceKey, voiceName) => onRequestGenerate(target(row, voiceKey, voiceName))}
                        replaceTarget={(voiceKey, voiceName) => target(row, voiceKey, voiceName)}
                      />
                    </td>
                  </tr>
                  {open && audioBase ? (
                    <ReadingPanel
                      word={row.stimulus}
                      reading={row.reading}
                      note={
                        itemId
                          ? `1~5단계 '${row.stimulus}'${hasBatchim(row.stimulus) ? "과" : "와"} 같은 음성이에요. 고치면 함께 바뀌어요.`
                          : undefined
                      }
                      colSpan={5}
                      // 단어표 낱말의 음원을 쓰는 칸은 그 단어를 고쳐서 수정 기록을 남긴다.
                      save={(reading) =>
                        itemId ? teacherApi.updateContentItem(itemId, { reading }) : teacherApi.saveSoundReading(audioBase, reading)
                      }
                      onSaved={() => {
                        setOpenId(null);
                        onChanged();
                      }}
                      onCancel={() => setOpenId(null)}
                    />
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {failed ? (
        <p className="acct-error" role="alert">
          {failed}
        </p>
      ) : null}
      {/* 소리 목록은 고치지 않고, 실제 발음 고치기와 음원 듣기·⟳ 교체·초안 검수를 한다. */}
      <DraftReviewList
        drafts={drafts}
        busy={busy}
        readOnly={readOnly}
        ttsReady={ttsReady}
        generatingKey={generatingKey}
        confirmGen={null}
        genError={null}
        onPlay={onPlay}
        onRequestRegenerate={onRequestGenerate}
        onConfirmGenerate={() => undefined}
        onCancelGenerate={() => undefined}
        onApprove={onApprove}
        onReject={onReject}
      />
    </section>
  );
}

function InlineEditPanel({
  item,
  choices,
  focusField,
  readingsReady,
  onSaved,
  onCancel,
}: {
  item: ContentItemView;
  choices: readonly string[];
  focusField: "word" | "example";
  readingsReady: boolean;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [word, setWord] = useState(item.word);
  const [reading, setReading] = useState(item.reading ?? item.word);
  const [consonant, setConsonant] = useState(item.consonant);
  const [pos, setPos] = useState(item.pos);
  const [gloss, setGloss] = useState(item.gloss);
  const [scene, setScene] = useState(item.scene);
  const [example, setExample] = useState(item.example);
  // 예문 2~5번 입력칸(빈 칸은 저장할 때 빠진다)
  const [extras, setExtras] = useState<string[]>(() => {
    const list = (item.extraExamples ?? []).map((row) => row.text);
    return [...list, "", "", "", ""].slice(0, 4);
  });
  // 예문 1~5번의 실제 발음. 처음에는 예문과 같고, 예문을 고치면 새 예문 그대로에서 다시 시작한다(단어와 같다).
  const [exampleReadings, setExampleReadings] = useState<string[]>(() => {
    const list = (item.extraExamples ?? []).map((row) => row.reading ?? row.text);
    return [item.exampleReading ?? item.example, ...list, "", "", "", ""].slice(0, 5);
  });
  const setExampleReading = (index: number, value: string) =>
    setExampleReadings((prev) => prev.map((old, i) => (i === index ? value : old)));
  const exampleReadingField = (index: number, text: string) =>
    readingsReady && text.trim() ? (
      <label className="acct-field co-span-3 co-example-reading">
        <span>예문 {index + 1} 실제 발음</span>
        <textarea rows={1} value={exampleReadings[index] ?? ""} onChange={(event) => setExampleReading(index, event.target.value)} />
      </label>
    ) : null;
  const replace = useContext(ReplaceContext);
  const extraList = extras.map((text) => text.trim()).filter(Boolean);
  const changed = replace.enabled ? changedExamples(item, example.trim(), extraList) : [];
  const [makeAudio, setMakeAudio] = useState(true);
  const [related, setRelated] = useState(item.related);
  const [note, setNote] = useState(item.note);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!word.trim()) {
      setError("단어를 비울 수 없어요.");
      return;
    }
    if (readingsReady && !parseReading(reading, word).ok) {
      setError(READING_HINT);
      return;
    }
    if (extraList.length > 0 && !example.trim()) {
      setError("예문 1을 먼저 써 주세요.");
      return;
    }
    if (new Set([example.trim(), ...extraList]).size !== extraList.length + 1) {
      setError("같은 예문이 두 번 들어 있어요.");
      return;
    }
    const spoken = [example, ...extras].flatMap((text, index) =>
      text.trim() ? [{ number: index + 1, text, reading: exampleReadings[index] ?? "" }] : [],
    );
    const wrong = readingsReady ? spoken.find((row) => !parseSentenceReading(row.reading, row.text).ok) : undefined;
    if (wrong) {
      setError(`예문 ${wrong.number}: ${SENTENCE_READING_HINT}`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await teacherApi.updateContentItem(item.id, {
        word: word.trim(),
        ...(readingsReady ? { reading: reading.trim() } : {}),
        consonant,
        pos: pos.trim(),
        gloss: gloss.trim(),
        scene: scene.trim(),
        example: example.trim(),
        extraExamples: extraList,
        ...(readingsReady ? { exampleReadings: spoken.map((row) => row.reading.trim()) } : {}),
        related: related.trim(),
        note: note.trim(),
        reason: reason.trim(),
      });
      onSaved();
      if (makeAudio && changed.length > 0) replace.makeExamples({ id: item.id, word: word.trim() }, changed);
    } catch (failure) {
      setError(saveErrorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    setBusy(true);
    setError(null);
    try {
      await teacherApi.approveContentItem(item.id);
      onSaved();
    } catch {
      setError("승인하지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  const hide = async () => {
    if (!window.confirm(`'${item.word}' 단어를 목록에서 숨길까요? 기록과 음원은 지워지지 않아요.`)) return;
    setBusy(true);
    setError(null);
    try {
      await teacherApi.hideContentItem(item.id, reason.trim() || undefined);
      onSaved();
    } catch {
      setError("숨기지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <tr className="co-edit-row">
      <td colSpan={4}>
        <form className="co-edit-form" onSubmit={(event) => void submit(event)} noValidate aria-label={`${item.word} 편집`}>
          <div className="co-edit-grid">
            <label className="acct-field">
              <span>단어</span>
              <input
                value={word}
                autoFocus={focusField === "word"}
                onChange={(event) => {
                  setWord(event.target.value);
                  // 단어를 고치면 예전 단어의 발음은 맞지 않는다. 새 단어 그대로에서 다시 시작한다.
                  setReading(event.target.value);
                }}
              />
            </label>
            {readingsReady ? (
              <label className="acct-field">
                <span>실제 발음</span>
                <input value={reading} onChange={(event) => setReading(event.target.value)} />
              </label>
            ) : null}
            <label className="acct-field">
              <span>자음</span>
              <select value={consonant} onChange={(event) => setConsonant(event.target.value)}>
                {choices.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
            </label>
            <label className="acct-field">
              <span>품사</span>
              <input value={pos} onChange={(event) => setPos(event.target.value)} placeholder="명·동·형" />
            </label>
            <label className="acct-field co-span-2">
              <span>쉬운 뜻</span>
              <input value={gloss} onChange={(event) => setGloss(event.target.value)} />
            </label>
            <label className={readingsReady ? "acct-field co-span-3" : "acct-field"}>
              <span>장면</span>
              <input value={scene} onChange={(event) => setScene(event.target.value)} />
            </label>
            <label className="acct-field co-span-3">
              <span>예문 1 (대표, 직접 작성)</span>
              <textarea
                rows={2}
                value={example}
                autoFocus={focusField === "example"}
                onChange={(event) => {
                  setExample(event.target.value);
                  setExampleReading(0, event.target.value);
                }}
              />
            </label>
            {exampleReadingField(0, example)}
            {extras.map((text, index) => (
              <Fragment key={index}>
                <label className="acct-field co-span-3">
                  <span>예문 {index + 2}</span>
                  <textarea
                    rows={1}
                    value={text}
                    onChange={(event) => {
                      setExtras((prev) => prev.map((value, i) => (i === index ? event.target.value : value)));
                      setExampleReading(index + 1, event.target.value);
                    }}
                  />
                </label>
                {exampleReadingField(index + 1, text)}
              </Fragment>
            ))}
            <label className="acct-field">
              <span>함께 쓰는 말</span>
              <input value={related} onChange={(event) => setRelated(event.target.value)} />
            </label>
            <label className="acct-field">
              <span>메모</span>
              <input value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <label className="acct-field">
              <span>고친 이유 (선택)</span>
              <input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="예: 자연스러운 표현으로 다듬음" />
            </label>
          </div>
          {error ? (
            <p className="acct-error" role="alert">
              {error}
            </p>
          ) : null}
          {changed.length > 0 ? (
            <label className="acct-check">
              <input type="checkbox" checked={makeAudio} onChange={(event) => setMakeAudio(event.target.checked)} />
              <span>
                저장하면 바뀐 예문 음성 {changed.length * EXAMPLE_SET_SIZE}개 만들기
                {replace.remaining !== null ? ` · 오늘 남은 한도 ${replace.remaining}건` : ""}
              </span>
            </label>
          ) : null}
          <div className="co-edit-actions">
            <button type="submit" disabled={busy}>
              {busy ? "저장하는 중…" : "저장"}
            </button>
            <button type="button" disabled={busy} onClick={onCancel}>
              취소
            </button>
            {item.status === "draft" ? (
              <button type="button" className="tc-ul" disabled={busy} onClick={() => void approve()}>
                승인
              </button>
            ) : null}
            <button type="button" className="tc-ul" disabled={busy} onClick={() => void hide()}>
              숨기기
            </button>
          </div>
        </form>
      </td>
    </tr>
  );
}

function HistoryPanel({ item }: { item: ContentItemView }) {
  const [versions, setVersions] = useState<ContentVersionRow[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    teacherApi
      .itemVersions(item.id)
      .then((res) => {
        if (active) setVersions(res.versions);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [item.id]);

  return (
    <tr className="co-history-row">
      <td colSpan={4}>
        <div className="co-history-box" role="region" aria-label={`${item.word} 수정 기록`}>
          <p className="co-sub">수정 기록</p>
          {failed ? <p className="acct-error">기록을 불러오지 못했어요.</p> : null}
          {!versions && !failed ? <p className="co-sub">불러오는 중…</p> : null}
          {versions && versions.length === 0 ? <p className="co-sub">아직 기록이 없어요.</p> : null}
          {versions && versions.length > 0 ? (
            <ul className="co-history-list">
              {versions.map((ver) => (
                <li key={ver.version}>
                  <strong>v{ver.version}</strong> · {formatDay(ver.createdAt)} ·{" "}
                  {ver.changedFields.map((f) => FIELD_LABEL[f] ?? f).join(", ")}
                  {ver.reason ? ` · ${ver.reason}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

function AddWordRow({
  groupId,
  stageKey,
  choices,
  existingWords,
  onAdded,
}: {
  groupId: string;
  stageKey: string;
  choices: readonly string[];
  existingWords: ReadonlySet<string>;
  onAdded: () => void;
}) {
  const [word, setWord] = useState("");
  const [consonant, setConsonant] = useState("");
  const [gloss, setGloss] = useState("");
  const [example, setExample] = useState("");
  const [wordErr, setWordErr] = useState<string | null>(null);
  const [consonantErr, setConsonantErr] = useState<string | null>(null);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [confirmDup, setConfirmDup] = useState(false);
  const [busy, setBusy] = useState(false);

  const doCreate = async () => {
    setBusy(true);
    setSubmitErr(null);
    try {
      await teacherApi.createContentItem({
        groupId,
        stage: stageKey,
        consonant,
        word: word.trim(),
        gloss: gloss.trim(),
        example: example.trim(),
      });
      setWord("");
      setConsonant("");
      setGloss("");
      setExample("");
      setConfirmDup(false);
      onAdded();
    } catch {
      setSubmitErr("추가하지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = word.trim();
    let bad = false;
    if (!trimmed) {
      setWordErr("새 단어를 써 주세요.");
      bad = true;
    } else {
      setWordErr(null);
    }
    if (!consonant) {
      setConsonantErr("자음을 골라 주세요.");
      bad = true;
    } else {
      setConsonantErr(null);
    }
    if (bad) return;

    if (existingWords.has(trimmed) && !confirmDup) {
      setConfirmDup(true);
      return;
    }
    void doCreate();
  };

  return (
    <form className="co-add-row" onSubmit={handleSubmit} noValidate aria-label={`${stageKey} 새 단어 추가`}>
      <div className="co-add-field">
        <input
          aria-label={`${stageKey} 새 단어`}
          placeholder="새 단어"
          value={word}
          onChange={(event) => {
            setWord(event.target.value);
            setWordErr(null);
            setConfirmDup(false);
          }}
        />
        {wordErr ? (
          <small className="acct-error" role="alert">
            {wordErr}
          </small>
        ) : null}
      </div>
      <div className="co-add-field">
        <select
          aria-label={`${stageKey} 자음 선택`}
          value={consonant}
          onChange={(event) => {
            setConsonant(event.target.value);
            setConsonantErr(null);
          }}
        >
          <option value="">자음 선택</option>
          {choices.map((ch) => (
            <option key={ch} value={ch}>
              {ch}
            </option>
          ))}
        </select>
        {consonantErr ? (
          <small className="acct-error" role="alert">
            {consonantErr}
          </small>
        ) : null}
      </div>
      <div className="co-add-field">
        <input
          aria-label={`${stageKey} 쉬운 뜻`}
          placeholder="쉬운 뜻"
          value={gloss}
          onChange={(event) => setGloss(event.target.value)}
        />
      </div>
      <div className="co-add-field co-add-example">
        <input
          aria-label={`${stageKey} 생활 예문`}
          placeholder="생활 예문 (직접 작성)"
          value={example}
          onChange={(event) => setExample(event.target.value)}
        />
      </div>
      <div className="co-add-submit">
        <button type="submit" disabled={busy}>
          {busy ? "추가 중…" : "추가"}
        </button>
      </div>
      {confirmDup ? (
        <div className="co-dup-confirm" role="status">
          <span>이미 있는 단어예요. 그래도 추가할까요?</span>
          <button type="button" disabled={busy} onClick={() => void doCreate()}>
            그래도 추가
          </button>
          <button type="button" disabled={busy} onClick={() => setConfirmDup(false)}>
            취소
          </button>
        </div>
      ) : null}
      {submitErr ? (
        <p className="acct-error" role="alert">
          {submitErr}
        </p>
      ) : null}
    </form>
  );
}

function ContentRow({
  item,
  busy,
  readOnly,
  ttsReady,
  editing,
  focusField,
  historyOpen,
  choices,
  readingsReady,
  generatingKey,
  confirmGen,
  genError,
  onStartEdit,
  onCancelEdit,
  onSaved,
  onToggleHistory,
  onPlay,
  onRequestGenerate,
  onConfirmGenerate,
  onCancelGenerate,
}: {
  item: ContentItemView;
  busy: boolean;
  readOnly: boolean;
  ttsReady: boolean;
  editing: boolean;
  focusField: "word" | "example";
  historyOpen: boolean;
  choices: readonly string[];
  readingsReady: boolean;
  generatingKey: string | null;
  confirmGen: ConfirmGen | null;
  genError: { itemId: string; message: string } | null;
  onStartEdit: (focus: "word" | "example") => void;
  onCancelEdit: () => void;
  onSaved: () => void;
  onToggleHistory: () => void;
  onPlay: (url: string, label: string) => void;
  onRequestGenerate: (confirm: ConfirmGen) => void;
  onConfirmGenerate: (confirm: ConfirmGen) => void;
  onCancelGenerate: () => void;
}) {
  const wordGeneratingVoice =
    generatingKey && generatingKey.startsWith(`${item.id}:word:`) ? generatingKey.slice(`${item.id}:word:`.length) : null;
  const generatingTurnsVoice = (exampleIndex: number) => {
    const prefix = `${item.id}:turns${exampleIndex}:`;
    return generatingKey && generatingKey.startsWith(prefix) ? generatingKey.slice(prefix.length) : null;
  };
  const generatingVoiceFor = (exampleIndex: number) => {
    const prefix = exampleIndex > 1 ? `${item.id}:sentence${exampleIndex}:` : `${item.id}:sentence:`;
    return generatingKey && generatingKey.startsWith(prefix) ? generatingKey.slice(prefix.length) : null;
  };
  const exampleCount = (item.example ? 1 : 0) + (item.extraExamples?.length ?? 0);
  const showCellConfirm = confirmGen && confirmGen.origin === "cell" && confirmGen.itemId === item.id;
  const showItemError = genError && genError.itemId === item.id;

  return (
    <>
      <tr>
        <th scope="row" data-label="단어">
          <div className="co-word-cell">
            {readOnly ? (
              <strong>{item.word}</strong>
            ) : (
              <WordButton
                word={item.word}
                reading={item.reading}
                open={editing}
                onToggle={() => (editing ? onCancelEdit() : onStartEdit("word"))}
              />
            )}
            <span className="co-meta-line">
              <span>{item.consonant}</span>
              {item.pos ? <span>· {item.pos}</span> : null}
              {item.status === "draft" ? <span className="tc-pill">초안</span> : null}
              {!readOnly ? (
                <button
                  type="button"
                  className="tc-ul co-history-btn"
                  aria-expanded={historyOpen}
                  aria-label={`${item.word} 기록`}
                  onClick={onToggleHistory}
                >
                  기록
                </button>
              ) : null}
            </span>
          </div>
        </th>
        <td data-label="뜻" className="co-gloss-cell">
          {item.gloss ? (
            <p>{item.gloss}</p>
          ) : (
            <p className="tc-none">뜻 없음</p>
          )}
          {item.scene ? (
            <small className="co-sub">{item.scene}</small>
          ) : null}
        </td>
        <td data-label="예문" className="co-example-cell">
          {item.example ? (
            <div className="co-example-wrap">
              {[
                { index: 1, text: item.example, reading: item.exampleReading, audio: item.exampleAudio, turnsAudio: item.turnsAudio },
                ...(item.extraExamples ?? []),
              ].map((row) => {
                const ready = row.turnsAudio && CONTENT_VOICES.some((voice) => row.turnsAudio?.[voice.key]?.ready);
                return (
                  <div key={row.index} className="co-example-item">
                    <p>
                      {(item.extraExamples?.length ?? 0) > 0 ? <span className="co-example-num">{row.index}</span> : null}
                      {row.text}
                    </p>
                    {row.reading ? <small className="co-reading">읽기 {row.reading}</small> : null}
                    <div className="co-example-audio">
                      <span className="co-sub">예문{row.index > 1 ? ` ${row.index}` : ""}</span>
                      {row.audio ? (
                        <AudioVoiceRow
                          kindLabel={`${item.word} 예문${row.index > 1 ? ` ${row.index}` : ""}`}
                          cells={row.audio}
                          busy={busy}
                          readOnly={readOnly}
                          ttsReady={ttsReady}
                          generatingVoice={generatingVoiceFor(row.index)}
                          onPlay={onPlay}
                          onRequestGenerate={(voiceKey, voiceName, cell) =>
                            onRequestGenerate({
                              itemId: item.id,
                              word: item.word,
                              kind: "sentence",
                              exampleIndex: row.index,
                              voiceKey,
                              voiceName,
                              stalePlayUrl: cell.state === "stale" ? cell.playUrl : null,
                              origin: "cell",
                            })
                          }
                          replaceTarget={(voiceKey, voiceName) => ({
                            itemId: item.id,
                            word: item.word,
                            kind: "sentence",
                            exampleIndex: row.index,
                            voiceKey,
                            voiceName,
                            stalePlayUrl: null,
                            origin: "cell",
                          })}
                        />
                      ) : null}
                      <span className="co-turns-note">
                        또박또박:{" "}
                        {!ready && (readOnly || !ttsReady)
                          ? "아직 없음"
                          : CONTENT_VOICES.map((voice) => {
                              const turns = row.turnsAudio?.[voice.key];
                              const playable = Boolean(turns?.ready && turns.playUrl && turns.state !== "stale");
                              if (playable) {
                                const approvedTurns = turns?.state !== "draft";
                                return (
                                  <ReplaceWrap
                                    key={voice.key}
                                    target={
                                      approvedTurns
                                        ? {
                                            itemId: item.id,
                                            word: item.word,
                                            kind: "sentence_turns",
                                            exampleIndex: row.index,
                                            voiceKey: voice.key,
                                            voiceName: voice.voice,
                                            stalePlayUrl: null,
                                            origin: "cell",
                                          }
                                        : null
                                    }
                                    label={`${voice.voice} ${item.word} 예문 ${row.index} 또박또박`}
                                  >
                                    <button
                                      type="button"
                                      className={`co-turns-play${turns?.state === "draft" ? " is-draft" : ""}`}
                                      disabled={busy}
                                      aria-label={`${voice.voice} ${item.word} 예문 ${row.index} 또박또박${turns?.state === "draft" ? " 초안" : ""} 재생`}
                                      onClick={() => onPlay(turns?.playUrl as string, `${voice.voice} 또박또박`)}
                                    >
                                      {voice.short}
                                    </button>
                                  </ReplaceWrap>
                                );
                              }
                              if (readOnly || !ttsReady) return null;
                              const making = generatingTurnsVoice(row.index) === voice.key;
                              return (
                                <button
                                  key={voice.key}
                                  type="button"
                                  className="co-turns-play is-missing"
                                  disabled={Boolean(generatingKey)}
                                  aria-label={`${voice.voice} ${item.word} 예문 ${row.index} 또박또박 만들기`}
                                  onClick={() =>
                                    onRequestGenerate({
                                      itemId: item.id,
                                      word: item.word,
                                      kind: "sentence_turns",
                                      exampleIndex: row.index,
                                      voiceKey: voice.key,
                                      voiceName: voice.voice,
                                      stalePlayUrl: turns?.state === "stale" ? turns.playUrl : null,
                                      origin: "cell",
                                    })
                                  }
                                >
                                  {making ? "…" : `${voice.short}+`}
                                </button>
                              );
                            })}
                      </span>
                    </div>
                  </div>
                );
              })}
              {!readOnly && exampleCount < 5 ? (
                <button type="button" className="tc-ul co-inline-link" onClick={() => onStartEdit("example")}>
                  예문 추가 ({exampleCount}/5)
                </button>
              ) : null}
            </div>
          ) : (
            <p className="tc-none">
              예문 없음
              {!readOnly ? (
                <>
                  {" · "}
                  <button
                    type="button"
                    className="tc-ul co-inline-link"
                    onClick={() => onStartEdit("example")}
                  >
                    예문 쓰기
                  </button>
                </>
              ) : null}
            </p>
          )}
        </td>
        <td data-label="음원 E · S · C" className="co-audio-col">
          <AudioVoiceRow
            kindLabel={`${item.word} 단어`}
            cells={item.wordAudio}
            busy={busy}
            readOnly={readOnly}
            ttsReady={ttsReady}
            generatingVoice={wordGeneratingVoice}
            onPlay={onPlay}
            replaceTarget={(voiceKey, voiceName) => ({
              itemId: item.id,
              word: item.word,
              kind: "word",
              voiceKey,
              voiceName,
              stalePlayUrl: null,
              origin: "cell",
            })}
            onRequestGenerate={(voiceKey, voiceName, cell) =>
              onRequestGenerate({
                itemId: item.id,
                word: item.word,
                kind: "word",
                voiceKey,
                voiceName,
                stalePlayUrl: cell.state === "stale" ? cell.playUrl : null,
                origin: "cell",
              })
            }
          />
        </td>
      </tr>
      {showCellConfirm || showItemError ? (
        <tr className="co-gen-row">
          <td colSpan={4}>
            {showCellConfirm ? (
              <div className="co-gen-confirm" role="region" aria-label={`${confirmGen.word} ${confirmGen.voiceName} 음성 생성 확인`}>
                <span>
                  {confirmGen.voiceName} · {confirmGen.kind === "word" ? "단어" : confirmGen.kind === "sentence_turns" ? "예문 또박또박" : "예문"} ·{" "}
                  <strong>1건 사용</strong>
                </span>
                <button
                  type="button"
                  disabled={Boolean(generatingKey)}
                  onClick={() => onConfirmGenerate(confirmGen)}
                >
                  만들기
                </button>
                {confirmGen.stalePlayUrl ? (
                  <button
                    type="button"
                    className="tc-ul"
                    disabled={busy}
                    onClick={() => onPlay(confirmGen.stalePlayUrl as string, `${confirmGen.voiceName} 기존 음원`)}
                  >
                    기존 듣기
                  </button>
                ) : null}
                <button type="button" className="tc-ul" disabled={Boolean(generatingKey)} onClick={onCancelGenerate}>
                  취소
                </button>
              </div>
            ) : null}
            {showItemError ? (
              <p className="acct-error" role="alert">
                {genError.message}
              </p>
            ) : null}
          </td>
        </tr>
      ) : null}
      {editing ? (
        <InlineEditPanel
          item={item}
          choices={choices}
          focusField={focusField}
          readingsReady={readingsReady}
          onSaved={onSaved}
          onCancel={onCancelEdit}
        />
      ) : null}
      {historyOpen ? <HistoryPanel item={item} /> : null}
    </>
  );
}

/** 승인·제외하지 못해 목록에 되돌아온 초안 id */
const ReviewFailedContext = createContext<ReadonlySet<string>>(new Set());

type DraftDecision = "approved" | "rejected";

/** 승인·제외를 마지막으로 누르고 이만큼 쉬면 전체를 한 번 다시 읽는다. */
const SYNC_AFTER_MS = 2500;

/**
 * 누른 승인·제외를 서버 자료 위에 얹는다. 누를 때마다 전체를 다시 읽지 않아도 줄이 바로 사라지고 칸 색이 바뀐다.
 * 서버 자료에서 아직 초안인 것만 바꾸므로, 다시 읽은 자료에 이미 반영돼 있으면 아무 일도 하지 않는다.
 * '아직 안 나간 것' 수는 여기서 어림하고, 다시 읽을 때 정확해진다.
 */
function withDecisions(view: TeacherContentView, decisions: ReadonlyMap<string, DraftDecision>): TeacherContentView {
  const waiting = [
    ...(view.stage0DraftAudios ?? []),
    ...(view.partnerDraftAudios ?? []),
    ...view.stages.flatMap((stage) => stage.draftAudios),
  ].filter((row) => decisions.has(row.assetId));
  if (waiting.length === 0) return view;
  const decided = new Map(waiting.map((row) => [row.assetId, row] as const));

  const settle = (cell: ContentAudioCell): ContentAudioCell => {
    const row = cell.assetId ? decided.get(cell.assetId) : undefined;
    if (!row) return cell;
    if (decisions.get(row.assetId) === "approved") return { ...cell, state: "approved" };
    // 제외하면 전에 쓰던 승인본으로 돌아가고, 없었으면 빈 칸이 된다.
    const playUrl = row.previousPlayUrl ?? null;
    return { ...cell, state: playUrl ? "approved" : "missing", assetId: null, playUrl, durationMs: null, generatedAt: null, source: null };
  };
  const settleTurns = (cell: ContentTurnsCell): ContentTurnsCell => {
    const row = cell.assetId ? decided.get(cell.assetId) : undefined;
    if (!row) return cell;
    if (decisions.get(row.assetId) === "approved") return { ...cell, state: "approved" };
    const playUrl = row.previousPlayUrl ?? null;
    return playUrl
      ? { ready: true, state: "approved", playUrl, assetId: null, durationMs: null }
      : { ready: false, playUrl: null, assetId: null, durationMs: null };
  };
  const each = <T,>(cells: Record<string, T>, change: (cell: T) => T): Record<string, T> =>
    Object.fromEntries(Object.entries(cells).map(([voice, cell]) => [voice, change(cell)]));
  const left = (rows: DraftAudioReviewRow[]) => rows.filter((row) => !decided.has(row.assetId));

  const approved = [...decided.keys()].filter((id) => decisions.get(id) === "approved").length;
  return {
    ...view,
    stage0: view.stage0.map((row) => ({ ...row, audio: each(row.audio, settle) })),
    ...(view.stage0DraftAudios ? { stage0DraftAudios: left(view.stage0DraftAudios) } : {}),
    ...(view.partners ? { partners: view.partners.map((row) => ({ ...row, audio: each(row.audio, settle) })) } : {}),
    ...(view.partnerDraftAudios ? { partnerDraftAudios: left(view.partnerDraftAudios) } : {}),
    stages: view.stages.map((stage) => ({
      ...stage,
      draftAudios: left(stage.draftAudios),
      items: stage.items.map((item) => ({
        ...item,
        wordAudio: each(item.wordAudio, settle),
        exampleAudio: item.exampleAudio ? each(item.exampleAudio, settle) : item.exampleAudio,
        turnsAudio: item.turnsAudio ? each(item.turnsAudio, settleTurns) : item.turnsAudio,
        ...(item.extraExamples
          ? {
              extraExamples: item.extraExamples.map((row) => ({
                ...row,
                audio: each(row.audio, settle),
                turnsAudio: each(row.turnsAudio, settleTurns),
              })),
            }
          : {}),
      })),
    })),
    release: {
      ...view.release,
      draftAudioCount: Math.max(0, view.release.draftAudioCount - decided.size),
      pendingReviewCount: Math.max(0, view.release.pendingReviewCount - decided.size),
      unpublishedApprovedCount: view.release.unpublishedApprovedCount + approved,
    },
  };
}

function DraftReviewList({
  drafts,
  busy,
  readOnly,
  ttsReady,
  generatingKey,
  confirmGen,
  genError,
  onPlay,
  onRequestRegenerate,
  onConfirmGenerate,
  onCancelGenerate,
  onApprove,
  onReject,
}: {
  drafts: DraftAudioReviewRow[];
  busy: boolean;
  readOnly: boolean;
  ttsReady: boolean;
  generatingKey: string | null;
  confirmGen: ConfirmGen | null;
  genError: { itemId: string; message: string } | null;
  onPlay: (url: string, label: string) => void;
  onRequestRegenerate: (confirm: ConfirmGen) => void;
  onConfirmGenerate: (confirm: ConfirmGen) => void;
  onCancelGenerate: () => void;
  onApprove: (assetId: string) => void;
  onReject: (assetId: string) => void;
}) {
  const failedIds = useContext(ReviewFailedContext);
  if (drafts.length === 0) return null;
  return (
    <div className="co-drafts" role="region" aria-label="음원 초안 검수">
      <p className="co-drafts-title">음원 초안 검수 · {drafts.length}건</p>
      <ul className="co-draft-list">
        {drafts.map((row) => {
          const isRegenHere =
            confirmGen?.origin === "draft" && confirmGen.draftAssetId === row.assetId;
          const isGenerating = row.stage0Base
            ? generatingKey === `stage0:${row.stage0Base}:${row.voiceKey}`
            : row.partnerWord
            ? generatingKey === `partner:${row.partnerWord}:${row.voiceKey}`
            : Boolean(row.itemId && generatingKey === `${row.itemId}:${row.kind}:${row.voiceKey}`);
          const kindSuffix = row.kind === "sentence" ? " 예문" : row.kind === "sentence_turns" ? " 예문 또박또박" : "";
          const canRegen =
            !readOnly &&
            ttsReady &&
            Boolean(row.itemId || row.partnerWord || row.stage0Base) &&
            (Boolean(row.stage0Base) || row.kind === "word" || row.kind === "sentence" || row.kind === "sentence_turns");

          return (
            <li key={row.assetId} className="co-draft-item">
              <div className="co-draft-row">
                <span className="co-draft-meta">
                  <span className="tc-pill">초안</span>{" "}
                  <strong>
                    {row.word}
                    {kindSuffix}
                  </strong>{" "}
                  · {row.voiceLabel} — {formatDurationSec(row.durationMs)} · {formatRelativeTime(row.generatedAt)}
                </span>
                <div className="co-draft-actions">
                  {row.previousPlayUrl ? (
                    <button
                      type="button"
                      disabled={busy}
                      aria-label={`${row.word}${kindSuffix} ${row.voiceLabel} 기존 승인본 듣기`}
                      onClick={() => onPlay(row.previousPlayUrl as string, `${row.word} ${row.voiceLabel} 기존`)}
                    >
                      ▶ 기존
                    </button>
                  ) : null}
                  {row.playUrl ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onPlay(row.playUrl as string, `${row.word} ${row.voiceLabel} 초안`)}
                    >
                      {row.previousPlayUrl ? "▶ 새 초안" : "듣기"}
                    </button>
                  ) : null}
                  {canRegen ? (
                    <button
                      type="button"
                      disabled={Boolean(generatingKey)}
                      onClick={() =>
                        onRequestRegenerate({
                          itemId: row.itemId ?? "",
                          ...(row.partnerWord ? { partnerWord: row.partnerWord } : {}),
                          ...(row.stage0Base ? { stage0Base: row.stage0Base } : {}),
                          word: row.word,
                          kind: row.stage0Base ? "word" : (row.kind as "word" | "sentence" | "sentence_turns"),
                          ...(row.exampleIndex ? { exampleIndex: row.exampleIndex } : {}),
                          voiceKey: row.voiceKey,
                          voiceName: row.voiceLabel,
                          stalePlayUrl: null,
                          origin: "draft",
                          draftAssetId: row.assetId,
                        })
                      }
                    >
                      {isGenerating ? "만드는 중…" : "다시"}
                    </button>
                  ) : null}
                  {!readOnly ? (
                    <>
                      {/* 누르면 줄이 바로 사라지고 다음 줄이 그 자리로 온다. 두 번 누르기의 두 번째가 다음 줄을 처리하지 않게 한다. */}
                      <button
                        type="button"
                        onClick={(event) => {
                          if (event.detail <= 1) onApprove(row.assetId);
                        }}
                      >
                        승인
                      </button>
                      <button
                        type="button"
                        className="tc-ul"
                        onClick={(event) => {
                          if (event.detail <= 1) onReject(row.assetId);
                        }}
                      >
                        제외
                      </button>
                    </>
                  ) : null}
                </div>
              </div>
              {failedIds.has(row.assetId) ? (
                <p className="acct-error" role="alert">
                  처리하지 못했어요. 다시 시도해 주세요.
                </p>
              ) : null}
              {isRegenHere ? (
                <div className="co-gen-confirm" role="region" aria-label={`${row.word} ${row.voiceLabel} 다시 만들기 확인`}>
                  <span>1건 사용</span>
                  <button
                    type="button"
                    disabled={Boolean(generatingKey)}
                    onClick={() => onConfirmGenerate(confirmGen)}
                  >
                    만들기
                  </button>
                  <button type="button" className="tc-ul" disabled={Boolean(generatingKey)} onClick={onCancelGenerate}>
                    취소
                  </button>
                </div>
              ) : null}
              {row.itemId && genError?.itemId === row.itemId && isRegenHere ? (
                <p className="acct-error" role="alert">
                  {genError.message}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function StageAccordion({
  groupId,
  choices,
  existingWords,
  stage,
  open,
  busy,
  readOnly,
  ttsReady,
  readingsReady,
  editingId,
  focusField,
  historyId,
  generatingKey,
  confirmGen,
  genError,
  onToggle,
  onStartEdit,
  onCancelEdit,
  onToggleHistory,
  onChanged,
  onPlay,
  onRequestGenerate,
  onConfirmGenerate,
  onCancelGenerate,
  onApproveDraft,
  onRejectDraft,
}: {
  groupId: string;
  choices: readonly string[];
  existingWords: ReadonlySet<string>;
  stage: ContentStageSection;
  open: boolean;
  busy: boolean;
  readOnly: boolean;
  ttsReady: boolean;
  readingsReady: boolean;
  editingId: string | null;
  focusField: "word" | "example";
  historyId: string | null;
  generatingKey: string | null;
  confirmGen: ConfirmGen | null;
  genError: { itemId: string; message: string } | null;
  onToggle: () => void;
  onStartEdit: (id: string, focus: "word" | "example") => void;
  onCancelEdit: () => void;
  onToggleHistory: (id: string) => void;
  onChanged: () => void;
  onPlay: (url: string, label: string) => void;
  onRequestGenerate: (confirm: ConfirmGen) => void;
  onConfirmGenerate: (confirm: ConfirmGen) => void;
  onCancelGenerate: () => void;
  onApproveDraft: (assetId: string) => void;
  onRejectDraft: (assetId: string) => void;
}) {
  return (
    <section className="tc-section co-stage" aria-labelledby={`stage-btn-${stage.key}`}>
      <button
        id={`stage-btn-${stage.key}`}
        type="button"
        className="co-stage-toggle"
        aria-expanded={open}
        onClick={onToggle}
      >
        <span className="co-stage-name">{stage.key}</span>{" "}
        <span className="co-stage-title">{stage.title}</span>{" "}
        <span className="co-stage-counts">
          {stage.totalCount}개 · 승인 {stage.approvedCount} · 초안 {stage.draftCount}
        </span>
      </button>
      {open ? (
        <>
          <div className="tc-table-wrap">
            <table className="tc-table co-table">
              <caption className="visually-hidden">
                {stage.key} {stage.title} 단어 목록
              </caption>
              <thead>
                <tr>
                  <th scope="col">단어</th>
                  <th scope="col">뜻</th>
                  <th scope="col">예문</th>
                  <th scope="col">음원 E · S · C</th>
                </tr>
              </thead>
              <tbody>
                {stage.items.map((item) => (
                  <Fragment key={item.id}>
                    <ContentRow
                      item={item}
                      busy={busy}
                      readOnly={readOnly}
                      ttsReady={ttsReady}
                      editing={editingId === item.id}
                      focusField={focusField}
                      historyOpen={historyId === item.id}
                      choices={choices}
                      readingsReady={readingsReady}
                      generatingKey={generatingKey}
                      confirmGen={confirmGen}
                      genError={genError}
                      onStartEdit={(focus) => onStartEdit(item.id, focus)}
                      onCancelEdit={onCancelEdit}
                      onSaved={() => {
                        onCancelEdit();
                        onChanged();
                      }}
                      onToggleHistory={() => onToggleHistory(item.id)}
                      onPlay={onPlay}
                      onRequestGenerate={onRequestGenerate}
                      onConfirmGenerate={onConfirmGenerate}
                      onCancelGenerate={onCancelGenerate}
                    />
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <DraftReviewList
            drafts={stage.draftAudios}
            busy={busy}
            readOnly={readOnly}
            ttsReady={ttsReady}
            generatingKey={generatingKey}
            confirmGen={confirmGen}
            genError={genError}
            onPlay={onPlay}
            onRequestRegenerate={onRequestGenerate}
            onConfirmGenerate={onConfirmGenerate}
            onCancelGenerate={onCancelGenerate}
            onApprove={onApproveDraft}
            onReject={onRejectDraft}
          />
          {!readOnly ? (
            <AddWordRow
              groupId={groupId}
              stageKey={stage.key}
              choices={choices}
              existingWords={existingWords}
              onAdded={onChanged}
            />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function ContentSkeleton() {
  return (
    <div className="co-skeleton" aria-label="콘텐츠를 불러오고 있어요">
      <div className="co-skel-bar" />
      <table className="tc-table co-table">
        <thead>
          <tr>
            <th scope="col">단어</th>
            <th scope="col">뜻</th>
            <th scope="col">예문</th>
            <th scope="col">음원 E · S · C</th>
          </tr>
        </thead>
        <tbody>
          {[1, 2, 3, 4].map((row) => (
            <tr key={row}>
              <td><span className="co-skel-line" /></td>
              <td><span className="co-skel-line" /></td>
              <td><span className="co-skel-line" /></td>
              <td><span className="co-skel-line" /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ContentOpsScreen() {
  const practice = usePractice();
  const [params, setParams] = useSearchParams();
  const group = params.get("group") || "j_ch_jj";
  const stageParam = params.get("stage");
  /** 서버에서 읽은 그대로. 화면에는 방금 누른 승인·제외를 얹은 view를 쓴다. */
  const [serverView, setServerView] = useState<TeacherContentView | null>(null);
  const [decisions, setDecisions] = useState<ReadonlyMap<string, DraftDecision>>(new Map());
  const view = useMemo(() => (serverView ? withDecisions(serverView, decisions) : null), [serverView, decisions]);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<{ id: string; focus: "word" | "example" } | null>(null);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [confirmGen, setConfirmGen] = useState<ConfirmGen | null>(null);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [genError, setGenError] = useState<{ itemId: string; message: string } | null>(null);
  const [reviewFailedIds, setReviewFailedIds] = useState<ReadonlySet<string>>(new Set());
  // 교체 예정 표시는 서버(DB)에 둔다. 다른 기기에서 열어도 이어서 볼 수 있다.
  const [replaceMarks, setReplaceMarks] = useState<ConfirmGen[]>([]);
  const [replaceProgress, setReplaceProgress] = useState<{ done: number; total: number } | null>(null);
  const [replaceError, setReplaceError] = useState<string | null>(null);
  /** 예문을 고친 뒤 이어서 만들 음성. 만드는 동안 다른 예문을 고치면 뒤에 붙는다. */
  const exampleQueue = useRef<ConfirmGen[]>([]);
  const [exampleProgress, setExampleProgress] = useState<{ word: string; done: number; total: number } | null>(null);
  const exampleDone = useRef(0);
  const exampleRunning = useRef(false);
  const [remaining, setRemaining] = useState<number | null>(null);

  const loadMarks = useCallback(() => {
    teacherApi
      .replaceMarks()
      .then(({ marks }) =>
        setReplaceMarks(
          marks.map((mark) => ({
            itemId: mark.itemId ?? "",
            ...(mark.stage0 ? { stage0Base: mark.partnerWord } : mark.partnerWord ? { partnerWord: mark.partnerWord } : {}),
            word: mark.word,
            kind: mark.kind,
            exampleIndex: mark.exampleIndex,
            voiceKey: mark.voiceKey,
            voiceName: mark.voiceName,
            stalePlayUrl: null,
            origin: "cell" as const,
          })),
        ),
      )
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    loadMarks();
  }, [loadMarks]);

  // 새 초안을 만들면 서버가 그 칸의 표시를 지우므로, 화면에서도 바로 뺀다.
  const unmark = (target: ConfirmGen) => {
    setReplaceMarks((prev) => prev.filter((row) => replaceKey(row) !== replaceKey(target)));
  };

  const clearMarks = () => {
    setReplaceMarks([]);
    teacherApi.clearReplaceMarks().catch(() => {
      setReplaceError("표시를 지우지 못했어요. 다시 시도해 주세요.");
      loadMarks();
    });
  };

  useEffect(() => {
    const refresh = () => {
      teacherApi
        .ttsUsage()
        .then((usage) => setRemaining(usage.remaining))
        .catch(() => setRemaining(null));
    };
    refresh();
    window.addEventListener("haeon:tts-usage-refresh", refresh);
    return () => window.removeEventListener("haeon:tts-usage-refresh", refresh);
  }, []);

  /** 가장 최근에 시작한 불러오기만 화면에 놓는다. 늦게 온 옛 답이 새 내용을 덮지 않게 한다. */
  const loadTurn = useRef(0);
  const loading = useRef(false);
  const syncTimer = useRef<number | undefined>(undefined);
  /** 서버 답을 기다리는 승인·제외 수 */
  const deciding = useRef(0);

  /** quiet: 승인·제외 뒤에 맞춰 보는 것이라, 못 읽어도 쓰던 화면을 그대로 둔다. */
  const fetchView = useCallback(
    (quiet: boolean): Promise<void> => {
      window.clearTimeout(syncTimer.current);
      const turn = ++loadTurn.current;
      loading.current = true;
      if (!quiet) setFailed(false);
      return teacherApi.content(group).then(
        (next) => {
          if (turn !== loadTurn.current) return;
          loading.current = false;
          setServerView(next);
          setFailed(false);
        },
        () => {
          if (turn !== loadTurn.current) return;
          loading.current = false;
          if (!quiet) setFailed(true);
        },
      );
    },
    [group],
  );

  /** 새 내용이 화면에 놓인 뒤에 끝난다. */
  const load = useCallback((): Promise<void> => fetchView(false), [fetchView]);

  useEffect(() => {
    void load();
    return () => window.clearTimeout(syncTimer.current);
  }, [load]);

  // 승인·제외 답은 묶음을 바꾼 뒤에 올 수도 있다. 그때는 지금 묶음을 읽어야 하므로 최신 함수를 부른다.
  // 화면을 떠난 뒤에는 읽지 않는다.
  const fetchLatest = useRef<typeof fetchView | null>(null);
  useEffect(() => {
    fetchLatest.current = fetchView;
    return () => {
      fetchLatest.current = null;
    };
  }, [fetchView]);

  const syncSoon = () => {
    window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(() => {
      if (deciding.current > 0) return; // 답이 오면 그때 다시 잡는다.
      if (loading.current) syncSoon();
      else void fetchLatest.current?.(true);
    }, SYNC_AFTER_MS);
  };

  const firstStageKey = view?.stages[0]?.key ?? "";
  const expandedSet = (() => {
    if (!view) return new Set<string>();
    if (stageParam === "none") return new Set<string>();
    if (!stageParam) return firstStageKey ? new Set([firstStageKey]) : new Set<string>();
    const valid = new Set(view.stages.map((s) => s.key));
    const parsed = stageParam.split(",").filter((key) => valid.has(key));
    return parsed.length > 0 ? new Set(parsed) : firstStageKey ? new Set([firstStageKey]) : new Set<string>();
  })();

  const selectGroup = (nextGroup: string) => {
    setServerView(null);
    setEditing(null);
    setHistoryId(null);
    setConfirmGen(null);
    setGenError(null);
    setParams({ group: nextGroup }, { replace: true });
  };

  const toggleStage = (stageKey: string) => {
    if (!view) return;
    const next = new Set(expandedSet);
    if (next.has(stageKey)) next.delete(stageKey);
    else next.add(stageKey);
    const ordered = view.stages.map((s) => s.key).filter((key) => next.has(key));
    setParams(
      {
        group,
        stage: ordered.length > 0 ? ordered.join(",") : "none",
      },
      { replace: true },
    );
  };

  const playUrl = (url: string, label: string) => {
    void practice.playRole(url, "voice", label);
  };

  /** 만들면 null, 못 만들면 오류 문구를 돌려준다. */
  const confirmGenerate = async (target: ConfirmGen, reload = true): Promise<string | null> => {
    const key = target.stage0Base
      ? `stage0:${target.stage0Base}:${target.voiceKey}`
      : target.partnerWord
      ? `partner:${target.partnerWord}:${target.voiceKey}`
      : target.kind === "sentence_turns"
        ? `${target.itemId}:turns${target.exampleIndex ?? 1}:${target.voiceKey}`
        : target.kind === "sentence" && (target.exampleIndex ?? 1) > 1
          ? `${target.itemId}:sentence${target.exampleIndex}:${target.voiceKey}`
          : `${target.itemId}:${target.kind}:${target.voiceKey}`;
    setGeneratingKey(key);
    setGenError(null);
    try {
      if (target.stage0Base) {
        await teacherApi.generateStageZeroAudio(target.stage0Base, target.voiceKey);
      } else if (target.partnerWord) {
        await teacherApi.generatePartnerAudio(target.partnerWord, target.voiceKey);
      } else {
        await teacherApi.generateContentAudio(target.itemId, {
          kind: target.kind,
          voice: target.voiceKey,
          ...(target.kind !== "word" ? { exampleIndex: target.exampleIndex ?? 1 } : {}),
        });
      }
      setConfirmGen(null);
      // 새 초안이 보일 때까지 '만드는 중'으로 둔다. 먼저 풀면 칸이 한 번 옛 모습으로 돌아갔다가 바뀐다.
      if (reload) await load();
      return null;
    } catch (error) {
      const msg =
        error instanceof PreviewApiError && error.serverMessage
          ? error.serverMessage
          : "음성을 만들지 못했어요. 다시 시도해 주세요.";
      setGenError({ itemId: target.stage0Base ?? target.itemId, message: msg });
      return msg;
    } finally {
      setGeneratingKey(null);
      window.dispatchEvent(new Event("haeon:tts-usage-refresh"));
    }
  };

  /** 누른 즉시 줄을 빼고 서버에 보낸다. 저장하지 못하면 줄을 되돌리고 알린다. */
  const decideDraft = async (assetId: string, decision: DraftDecision) => {
    window.clearTimeout(syncTimer.current);
    deciding.current += 1;
    setDecisions((prev) => new Map(prev).set(assetId, decision));
    setReviewFailedIds((prev) => {
      const next = new Set(prev);
      next.delete(assetId);
      return next;
    });
    setConfirmGen((prev) => (prev?.draftAssetId === assetId ? null : prev));
    try {
      if (decision === "approved") await teacherApi.approveContentAudio(assetId);
      else await teacherApi.rejectContentAudio(assetId);
    } catch {
      setDecisions((prev) => {
        const next = new Map(prev);
        next.delete(assetId);
        return next;
      });
      setReviewFailedIds((prev) => new Set(prev).add(assetId));
    } finally {
      deciding.current -= 1;
      if (deciding.current === 0) syncSoon();
    }
  };
  const approveDraft = (assetId: string) => decideDraft(assetId, "approved");
  const rejectDraft = (assetId: string) => decideDraft(assetId, "rejected");

  const makeReplacement = async (target: ConfirmGen, reload = true) => {
    const error = await confirmGenerate({ ...target, stalePlayUrl: null, origin: "cell" }, reload);
    if (error) {
      setReplaceError(`${target.word} ${target.voiceName}: ${error}`);
      return false;
    }
    unmark(target);
    return true;
  };

  const makeAllReplacements = async () => {
    const queue = [...replaceMarks];
    setReplaceError(null);
    setReplaceProgress({ done: 0, total: queue.length });
    for (const [index, target] of queue.entries()) {
      const ok = await makeReplacement(target, false);
      if (!ok) break;
      setReplaceProgress({ done: index + 1, total: queue.length });
    }
    await fetchLatest.current?.(false);
    setReplaceProgress(null);
  };

  const makeExamples: ReplaceApi["makeExamples"] = (item, exampleIndexes) => {
    const added = exampleIndexes.flatMap((exampleIndex) =>
      EXAMPLE_KINDS.flatMap((kind) =>
        CONTENT_VOICES.map(
          (voice): ConfirmGen => ({
            itemId: item.id, word: item.word, kind, exampleIndex, voiceKey: voice.key, voiceName: voice.voice, stalePlayUrl: null, origin: "cell",
          }),
        ),
      ),
    );
    // 만들기 전에 같은 예문을 또 고쳤으면 한 번만 만든다. 서버가 저장된 새 글자를 읽는다.
    const keys = new Set(added.map(replaceKey));
    exampleQueue.current = [...exampleQueue.current.filter((row) => !keys.has(replaceKey(row))), ...added];
    setReplaceError(null);
    if (!exampleRunning.current) void runExampleQueue();
  };

  const runExampleQueue = async () => {
    exampleRunning.current = true;
    exampleDone.current = 0;
    for (let target = exampleQueue.current.shift(); target; target = exampleQueue.current.shift()) {
      setExampleProgress({ word: target.word, done: exampleDone.current, total: exampleDone.current + 1 + exampleQueue.current.length });
      const error = await confirmGenerate(target, false);
      if (error) {
        // 못 만든 것부터 교체 예정으로 남긴다. 한도가 다시 열리면 [모두 만들기]로 이어서 만든다.
        const left = [target, ...exampleQueue.current];
        exampleQueue.current = [];
        const keys = new Set(left.map(replaceKey));
        setReplaceMarks((prev) => [...prev.filter((row) => !keys.has(replaceKey(row))), ...left]);
        setReplaceError(`${target.word} ${target.voiceName}: ${error}`);
        await Promise.all(left.map((row) => teacherApi.addReplaceMark(markBody(row)).catch(() => undefined)));
        break;
      }
      unmark(target);
      exampleDone.current += 1;
    }
    exampleRunning.current = false;
    // 표시를 저장하는 사이에 새로 들어온 것이 있으면 이어서 만든다.
    if (exampleQueue.current.length > 0) return void runExampleQueue();
    await fetchLatest.current?.(false);
    if (!exampleRunning.current) setExampleProgress(null);
  };

  const replaceApi: ReplaceApi = {
    enabled: Boolean(view?.writable && view.ttsReady),
    isMarked: (target) => replaceMarks.some((row) => replaceKey(row) === replaceKey(target)),
    toggle: (target) => {
      const key = replaceKey(target);
      const marked = replaceMarks.some((row) => replaceKey(row) === key);
      setReplaceError(null);
      setReplaceMarks(marked ? replaceMarks.filter((row) => replaceKey(row) !== key) : [...replaceMarks, target]);
      const request = marked ? teacherApi.removeReplaceMark(markBody(target)) : teacherApi.addReplaceMark(markBody(target));
      request.catch(() => {
        setReplaceError("표시를 저장하지 못했어요. 다시 시도해 주세요.");
        loadMarks();
      });
    },
    makeNow: (target) => {
      setReplaceError(null);
      void makeReplacement(target);
    },
    makeExamples,
    remaining,
    making: Boolean(generatingKey) || replaceProgress !== null || exampleProgress !== null,
  };

  const busy = practice.playing !== null;
  const existingWords = new Set(view?.stages.flatMap((s) => s.items.map((item) => item.word)) ?? []);
  const displayedStages = view?.stages ?? [];
  const readingsReady = Boolean(view?.writable && view.readingsReady);
  return (
    <ReplaceContext.Provider value={replaceApi}>
    <ReviewFailedContext.Provider value={reviewFailedIds}>
    <div className="tc-page co-page">
      <ScreenTitle title="콘텐츠 운영" />
      <div className="tc-head">
        <div>
          <p className="tc-label">선생님 화면 · 단어·예문·음원</p>
          <h2 className="tc-title">콘텐츠 운영</h2>
        </div>
        {view && !view.writable ? <p className="tc-label">읽기 전용 미리보기</p> : null}
      </div>
      <div className="tc-rule" />

      {failed ? (
        <section className="panel stack" role="alert">
          <p>불러오지 못했어요.</p>
          <button type="button" onClick={() => void load()}>
            다시 시도
          </button>
        </section>
      ) : null}

      {!view && !failed ? <ContentSkeleton /> : null}

      {view ? (
        <>
          <div className="co-top-bar">
            <div className="co-groups" role="group" aria-label="자음 묶음">
              {view.groups.map((row) => (
                <button
                  key={row.id}
                  type="button"
                  className="co-group-chip"
                  aria-pressed={row.id === view.group.id}
                  onClick={() => selectGroup(row.id)}
                >
                  <span>{row.label}</span>{" "}
                  <strong>{row.count}</strong>
                </button>
              ))}
            </div>
          </div>

          <StageZeroTable
            rows={view.stage0}
            drafts={view.stage0DraftAudios ?? []}
            busy={busy}
            readOnly={!view.writable}
            ttsReady={view.ttsReady}
            generatingKey={generatingKey}
            genError={genError}
            readingsReady={readingsReady}
            onPlay={playUrl}
            onRequestGenerate={(confirm) => {
              setGenError(null);
              void confirmGenerate(confirm);
            }}
            onApprove={(assetId) => void approveDraft(assetId)}
            onReject={(assetId) => void rejectDraft(assetId)}
            onChanged={load}
          />

          <PartnerTable
            rows={view.partners ?? []}
            drafts={view.partnerDraftAudios ?? []}
            busy={busy}
            readOnly={!view.writable}
            ttsReady={view.ttsReady}
            generatingKey={generatingKey}
            readingsReady={readingsReady}
            onPlay={playUrl}
            onRequestGenerate={(confirm) => {
              setGenError(null);
              void confirmGenerate(confirm);
            }}
            onApprove={(assetId) => void approveDraft(assetId)}
            onReject={(assetId) => void rejectDraft(assetId)}
            onChanged={load}
          />

          {displayedStages.map((stage) => (
            <StageAccordion
              key={stage.key}
              groupId={view.group.id}
              choices={view.group.choices}
              existingWords={existingWords}
              stage={stage}
              open={expandedSet.has(stage.key)}
              busy={busy}
              readOnly={!view.writable}
              ttsReady={view.ttsReady}
              readingsReady={readingsReady}
              editingId={editing?.id ?? null}
              focusField={editing?.focus ?? "word"}
              historyId={historyId}
              generatingKey={generatingKey}
              confirmGen={confirmGen}
              genError={genError}
              onToggle={() => toggleStage(stage.key)}
              onStartEdit={(id, focus) => setEditing({ id, focus })}
              onCancelEdit={() => setEditing(null)}
              onToggleHistory={(id) => setHistoryId((prev) => (prev === id ? null : id))}
              onChanged={load}
              onPlay={playUrl}
              onRequestGenerate={(confirm) => {
                setGenError(null);
                // 없는 칸과 초안 [다시]는 한 번에 만든다. 글자가 바뀐 예전 음원(stale)만 [기존 듣기]가 있는 확인 줄을 거친다.
                if (confirm.stalePlayUrl) setConfirmGen(confirm);
                else void confirmGenerate(confirm);
              }}
              onConfirmGenerate={(confirm) => void confirmGenerate(confirm)}
              onCancelGenerate={() => {
                setConfirmGen(null);
                setGenError(null);
              }}
              onApproveDraft={(assetId) => void approveDraft(assetId)}
              onRejectDraft={(assetId) => void rejectDraft(assetId)}
            />
          ))}

          <p className="co-legend" aria-label="음원 상태 범례">
            <span className="co-legend-item">
              <i className="co-swatch is-approved" /> 승인
            </span>
            <span className="co-legend-item">
              <i className="co-swatch is-draft" /> 초안·검수 대기
            </span>
            <span className="co-legend-item">
              <i className="co-swatch is-stale">!</i> 다시 만들어야 함
            </span>
            <span className="co-legend-item">
              <i className="co-swatch is-missing">+</i> 없음(누르면 생성)
            </span>
            <span className="co-legend-voices">E = Erinome · S = Sulafat · C = Charon</span>
          </p>

          {view.writable ? <ReleaseBar release={view.release} onPublished={load} /> : null}

          {/* 맨 끝에 두고 화면 아래에 붙인다. 표 위에 끼워 넣으면 표시할 때마다 본문이 밀린다. */}
          {replaceApi.enabled && exampleProgress ? (
            <div className="co-replace-bar" role="status" aria-label="예문 음성 만들기">
              <span>
                <strong>{exampleProgress.word}</strong> 예문 음성 만드는 중 {exampleProgress.done}/{exampleProgress.total}…
              </span>
              <small className="co-sub">다 만들면 초안 검수에 나와요. 그때까지 이 창을 닫지 마세요.</small>
            </div>
          ) : null}
          {replaceApi.enabled && (replaceMarks.length > 0 || replaceError) ? (
            <div className="co-replace-bar" role="region" aria-label="교체 예정 음성">
              <div className="co-replace-summary">
                <span>
                  교체 예정 <strong>{replaceMarks.length}개</strong>
                  {remaining !== null ? ` · 남은 한도 ${remaining}건` : ""}
                </span>
                <small className="co-sub">
                  {replaceMarks
                    .map(
                      (row) =>
                        `${row.word}${row.kind === "sentence" ? " 예문" : row.kind === "sentence_turns" ? " 또박또박" : ""} ${row.voiceName.slice(0, 1)}`,
                    )
                    .join(" · ")}
                </small>
              </div>
              {replaceProgress ? (
                <span className="co-sub">
                  만드는 중 {replaceProgress.done}/{replaceProgress.total}…
                </span>
              ) : replaceMarks.length > 0 ? (
                <span className="co-replace-actions">
                  <button
                    type="button"
                    disabled={replaceApi.making || (remaining !== null && remaining < 1)}
                    onClick={() => void makeAllReplacements()}
                  >
                    모두 만들기 ({replaceMarks.length}건)
                  </button>
                  <button type="button" className="tc-ul" onClick={clearMarks}>
                    표시 모두 지우기
                  </button>
                </span>
              ) : null}
              {replaceError ? (
                <p className="acct-error" role="alert">
                  {replaceError}
                </p>
              ) : null}
              {remaining !== null && replaceMarks.length > remaining ? (
                <p className="co-sub">남은 한도보다 많아요. 한도가 끝나면 거기서 멈추고, 남은 표시는 그대로 둬요.</p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}
    </div>
    </ReviewFailedContext.Provider>
    </ReplaceContext.Provider>
  );
}

/** 학습자에게 내보내기. 콘텐츠 화면과 사전 검수 화면이 함께 쓴다. */
export function ReleaseBar({
  release,
  onPublished,
  pendingLabel = "검수 대기",
}: {
  release: ContentReleaseStatusView;
  onPublished: () => void;
  /** 사전 검수 화면에서는 그 화면의 검수 대기와 헷갈리지 않게 '콘텐츠 검수 대기'로 쓴다 */
  pendingLabel?: string;
}) {
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    setDoneMessage(null);
    try {
      const res = await teacherApi.publishRelease(note.trim() || undefined);
      setConfirming(false);
      setNote("");
      setDoneMessage(`제${res.release.seq}판으로 내보냈어요.`);
      onPublished();
    } catch {
      setError("내보내지 못했어요. 다시 시도해 주세요.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="tc-section co-release-bar" aria-label="학습자에게 내보내기">
      <div className="co-release-head">
        <div className="co-release-summary">
          <p className="co-release-counts">
            {pendingLabel} {release.pendingReviewCount} · 승인했지만 아직 안 나간 것 {release.unpublishedApprovedCount}
            {release.staleAudioCount > 0 ? ` · 다시 만들 음원 ${release.staleAudioCount}` : ""}
          </p>
          <p className="co-sub">
            {release.latestSeq !== null
              ? `마지막 내보내기: 제${release.latestSeq}판 · ${formatDay(release.latestReleasedAt)}${release.latestNote ? ` · ${release.latestNote}` : ""}`
              : "아직 내보낸 판이 없어요."}
          </p>
        </div>
        {!confirming ? (
          <button
            type="button"
            className="co-release-primary"
            onClick={() => {
              setConfirming(true);
              setError(null);
              setDoneMessage(null);
            }}
          >
            학습자에게 내보내기
          </button>
        ) : null}
      </div>

      {confirming ? (
        <div className="co-release-confirm" role="region" aria-label="내보내기 확인">
          <p>
            단어 {release.nextItemCount}개, 음원 {release.nextAudioCount}개
            {release.nextDictCount ? `, 사전 검수에서 승인한 사전 풀이 ${release.nextDictCount}개` : ""}가 학습자 화면에 반영돼요.
          </p>
          <div className="co-release-confirm-row">
            <input
              type="text"
              aria-label="내보내기 메모 (선택)"
              placeholder="메모 (선택)"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
            <button type="button" className="co-release-primary" disabled={busy} onClick={() => void submit()}>
              {busy ? "내보내는 중…" : "지금 내보내기"}
            </button>
            <button
              type="button"
              className="tc-ul"
              disabled={busy}
              onClick={() => {
                setConfirming(false);
                setError(null);
              }}
            >
              취소
            </button>
          </div>
        </div>
      ) : null}

      {doneMessage ? (
        <p className="co-release-done" role="status">
          {doneMessage}
        </p>
      ) : null}
      {error ? (
        <p className="acct-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
