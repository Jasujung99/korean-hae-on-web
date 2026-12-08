import { describe, expect, it } from "vitest";
import { stageWordPlan } from "../../content/practice.ts";
import { snapshotFromReferenceJson } from "../../content/snapshot.ts";
import { firstAnswers, wordsInsight } from "./observe.ts";
import { wordActivity } from "./observe-words.ts";
import type { StoredEvent } from "./store.ts";

const snapshot = snapshotFromReferenceJson();
const stage1 = stageWordPlan("Stage 1", snapshot);
const stage2 = stageWordPlan("Stage 2", snapshot);
const now = new Date("2026-12-10T03:00:00Z");

let seq = 0;
function event(type: string, payload: Record<string, unknown>, sessionId: string | null = null): StoredEvent {
  seq += 1;
  const time = new Date(Date.parse("2026-12-10T01:00:00Z") + seq * 1000).toISOString();
  return { id: `e-${seq}`, learnerId: "l-1", sessionId, seq, type, clientTime: time, receivedAt: time, payload };
}

describe("wordActivity", () => {
  it("counts views, plays by kind, dictionary opens and the last saved state per card", () => {
    const a = stage1[0]!;
    const b = stage2[0]!;
    const events = [
      event("word_viewed", { wordId: a.id }),
      event("word_viewed", { wordId: a.id }),
      event("audio_play_start", { role: "word", wordId: a.id, itemId: null, label: a.word }),
      event("audio_play_start", { role: "partner", wordId: a.id, itemId: null, label: "차다" }),
      event("audio_play_start", { role: "example", wordId: a.id, itemId: null, label: "예문" }),
      event("audio_play_start", { role: "example_more", wordId: a.id, itemId: null, label: "예문 2" }),
      event("audio_play_start", { role: "answer", itemId: "item-1", label: "자다" }),
      event("dictionary_opened", { wordId: a.id, mode: "inline" }),
      event("word_saved", { wordId: a.id }),
      event("word_saved", { wordId: b.id }),
      event("word_unsaved", { wordId: b.id }),
      event("audio_error", { role: "example", wordId: b.id, itemId: null, label: "예문", reason: "missing" }),
      event("audio_error", { role: "example", wordId: b.id, itemId: null, label: "예문", reason: "missing" }),
    ];
    const view = wordActivity(snapshot, events, firstAnswers(events), now);
    const cardA = view.cards.find((card) => card.id === a.id)!;
    expect(cardA).toMatchObject({ stage: 1, views: 2, wordPlays: 1, partnerPlays: 1, examplePlays: 2, dictOpens: 1, saved: true });
    expect(view.cards.find((card) => card.id === b.id)).toMatchObject({ stage: 2, views: 0, saved: false });
    expect(view.cards).toHaveLength(view.total);
    expect(view.seen).toBe(1);
    expect(view.todayCards).toBe(1);
    expect(view.stages[0]).toMatchObject({ no: 1, seen: 1, total: stage1.length, next: stage1[1]?.word });
    expect(view.audioErrors).toEqual([{ word: b.word, kind: "example", label: "예문", count: 2 }]);
  });

  it("splits scored first answers by the voice heard", () => {
    const answer = (itemId: string, voice: string, choice: string, countsAsScore = true) =>
      event("answer_submitted", { itemId, voice, target: "ㅈ", choice, countsAsScore }, "s-1");
    const events = [
      answer("i1", "Charon", "ㅈ"),
      answer("i1", "Charon", "ㅊ"),
      answer("i2", "Charon", "ㅊ"),
      answer("i3", "Erinome", "ㅈ"),
      answer("i4", "Erinome", "ㅈ", false),
    ];
    const view = wordActivity(snapshot, events, firstAnswers(events), now);
    expect(view.voices).toEqual([
      { voice: "Charon", correct: 1, total: 2 },
      { voice: "Erinome", correct: 1, total: 1 },
    ]);
  });
});

describe("wordsInsight", () => {
  const base = { seen: 0, total: 0, todayCards: 0, cards: [], playsSince: "2026-12-09", voices: [], audioErrors: [] };
  it("says nothing was opened, or which stages are done and partly seen", () => {
    expect(wordsInsight({ ...base, stages: [{ no: 1, seen: 0, total: 26, next: "가" }] })).toBe("단어 카드는 아직 열지 않았어요.");
    expect(
      wordsInsight({
        ...base,
        seen: 27,
        stages: [
          { no: 1, seen: 26, total: 26, next: null },
          { no: 2, seen: 1, total: 21, next: "공장" },
          { no: 3, seen: 0, total: 23, next: "주다" },
        ],
      }),
    ).toBe("단어 카드는 1단계 카드를 모두 봤고, 2단계는 1/21장 봤어요.");
    expect(wordsInsight({ ...base, seen: 26, stages: [{ no: 1, seen: 26, total: 26, next: null }] })).toBe(
      "단어 카드는 1단계 카드를 모두 봤어요.",
    );
  });
});
