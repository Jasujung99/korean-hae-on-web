// 교사 관찰 '단어 카드' 갈래(07–09). 학습 기록에서 낱말 카드 활동을 센다.
// - 본 카드: word_viewed가 한 번이라도 있는 카드(학습 리포트와 같은 셈, coreProgress).
// - 카드 연 횟수: word_viewed 수. 단어·예문·짝 낱말 듣기: audio_play_start 중 wordId가 있는 것.
//   소리 기록에 wordId가 붙은 것은 WORD_PLAYS_SINCE부터라 그 앞의 듣기는 세지 못한다.
// - 목소리별 첫 응답: 듣고 고르기 첫 응답(성적에 넣는 것만)을 들은 목소리로 나눈다.
import { stageWordPlan } from "../../content/practice.ts";
import type { ContentSnapshot } from "../../content/snapshot.ts";
import { coreProgress } from "../learn/practice.ts";
import type { WordActivityView } from "./contract.ts";
import type { StoredEvent } from "./store.ts";

/** 단어 카드 소리 기록에 wordId가 붙기 시작한 날(PR #63 배포). */
export const WORD_PLAYS_SINCE = "2026-12-09";

const STAGE_KEYS = ["Stage 1", "Stage 2", "Stage 3", "Stage 4", "Stage 5"] as const;
const KIND_OF_ROLE: Record<string, "word" | "example" | "partner"> = {
  word: "word",
  example: "example",
  example_more: "example",
  partner: "partner",
};

type CardTally = {
  views: number;
  wordPlays: number;
  examplePlays: number;
  partnerPlays: number;
  dictOpens: number;
  saved: boolean;
};

export function wordActivity(
  snapshot: ContentSnapshot,
  events: ReadonlyArray<StoredEvent>,
  firstAnswers: ReadonlyArray<StoredEvent>,
  now: Date,
): WordActivityView {
  const progress = coreProgress(snapshot, events, now);
  const plans = STAGE_KEYS.map((key) => stageWordPlan(key, snapshot));
  const tally = new Map<string, CardTally>();
  const row = (id: string) => {
    let found = tally.get(id);
    if (!found) {
      found = {
        views: 0,
        wordPlays: 0,
        examplePlays: 0,
        partnerPlays: 0,
        dictOpens: 0,
        saved: false,
      };
      tally.set(id, found);
    }
    return found;
  };
  const missing = new Map<
    string,
    {
      wordId: string;
      kind: "word" | "example" | "partner";
      label: string;
      count: number;
    }
  >();

  const ordered = [...events].sort((a, b) => Date.parse(a.clientTime) - Date.parse(b.clientTime) || a.seq - b.seq);
  for (const event of ordered) {
    const wordId = typeof event.payload.wordId === "string" ? event.payload.wordId : null;
    if (!wordId) continue;
    if (event.type === "word_viewed") row(wordId).views += 1;
    else if (event.type === "dictionary_opened") row(wordId).dictOpens += 1;
    else if (event.type === "word_saved") row(wordId).saved = true;
    else if (event.type === "word_unsaved") row(wordId).saved = false;
    else if (event.type === "audio_play_start") {
      const kind = KIND_OF_ROLE[String(event.payload.role)];
      if (kind === "word") row(wordId).wordPlays += 1;
      else if (kind === "example") row(wordId).examplePlays += 1;
      else if (kind === "partner") row(wordId).partnerPlays += 1;
    } else if (event.type === "audio_error") {
      const kind = KIND_OF_ROLE[String(event.payload.role)];
      if (!kind) continue;
      const label = typeof event.payload.label === "string" ? event.payload.label : "";
      const key = `${wordId}:${kind}:${label}`;
      const entry = missing.get(key) ?? { wordId, kind, label, count: 0 };
      entry.count += 1;
      missing.set(key, entry);
    }
  }

  const empty: CardTally = {
    views: 0,
    wordPlays: 0,
    examplePlays: 0,
    partnerPlays: 0,
    dictOpens: 0,
    saved: false,
  };
  const wordOf = new Map<string, string>();
  const cards = plans.flatMap((cardsInStage, index) =>
    cardsInStage.map((card) => {
      wordOf.set(card.id, card.word);
      return {
        id: card.id,
        word: card.word,
        stage: index + 1,
        ...(tally.get(card.id) ?? empty),
      };
    }),
  );

  const voices = new Map<string, { correct: number; total: number }>();
  for (const answer of firstAnswers) {
    if (!answer.payload.countsAsScore) continue;
    const voice = typeof answer.payload.voice === "string" && answer.payload.voice ? answer.payload.voice : "알 수 없음";
    const entry = voices.get(voice) ?? { correct: 0, total: 0 };
    entry.total += 1;
    if (answer.payload.target === answer.payload.choice) entry.correct += 1;
    voices.set(voice, entry);
  }

  return {
    seen: progress.seen,
    total: progress.total,
    todayCards: progress.history.todayCards,
    stages: progress.stages.map((stage) => ({
      no: stage.no,
      seen: stage.seen,
      total: stage.total,
      next: stage.firstUnseen ? (wordOf.get(stage.firstUnseen) ?? null) : null,
    })),
    cards,
    playsSince: WORD_PLAYS_SINCE,
    voices: [...voices.entries()].map(([voice, entry]) => ({ voice, ...entry })).sort((a, b) => b.total - a.total),
    audioErrors: [...missing.values()]
      .map((entry) => ({
        word: wordOf.get(entry.wordId) ?? entry.label,
        kind: entry.kind,
        label: entry.label,
        count: entry.count,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
  };
}
