// 연습 음원을 묶어서 만드는 계획(2026-11-18 사용자 결정).
// - 의사단어(Stage 1)·첫소리(Stage 0): 한 글에 마침표 + <long pause>, 앞뒤 버릴 '네.', 순서 섞음 → 쉼에서 자름
// - 단어: 한 요청 안에 단어마다 칸(content)을 나눔, 칸마다 평평 낭독 지시, 앞뒤 '네.' 없음 → 쉼에서 자름
// - 예문: 두 버전. 말하듯이(<long pause>로 이음, 기본) / 또박또박(문장마다 칸을 나눔, 파일 끝에 --turns)
import { FLAT_READING_STYLE } from "./pipeline.ts";
import { syllableAudioBase } from "../core-table.ts";
import type { GroupId } from "../course-order.ts";
import { seededShuffle } from "../practice.ts";
import { voicedAudioId, type PracticeVoiceKey } from "../practice-voices.ts";
import { partnerAudioBase, untabledPartnerWords } from "../partner-audio.ts";
import type { SoundReadings } from "../sound-reading.ts";
import {
  snapshotFromReferenceJson,
  snapshotPseudowords,
  exampleSlots,
  snapshotStageZero,
  snapshotWordAudioBase,
  snapshotWords,
  type ContentSnapshot,
} from "../snapshot.ts";

/** partners: 단어 카드 비교 줄의 상대 낱말 중 단어표에 없는 것(content/partner-audio.ts). 단어처럼 평평 낭독. */
export type BatchKind = "pseudo" | "stage0" | "words" | "partners" | "sentences" | "turns";
export type BatchMethod = "pause_group" | "per_content_group";

export const BATCH_KINDS: BatchKind[] = ["pseudo", "stage0", "words", "partners", "sentences", "turns"];
export const GROUPED_METHODS: string[] = ["pause_group", "per_content_group"];
export const GROUP_FILLER = "네.";
export const WORDS_PER_GROUP = 25;
export const SENTENCES_PER_GROUP = 10;
export const TURNS_SUFFIX = "--turns";

export type BatchItem = {
  id: string;
  text: string;
  /** 글자 대신 보낼 실제 발음(content/sound-reading.ts) */
  reading?: string | null;
  unitKind: "pseudoword" | "word" | "sentence";
};

export type BatchGroup = {
  groupId: string;
  kind: BatchKind;
  method: BatchMethod;
  style: string | null;
  fillers: boolean;
  /** 쉼으로 인정하는 최소 길이(ms) */
  minGapMs: number;
  items: BatchItem[];
};

export type GroupContent = { type: "text"; text: string; annotations?: Array<{ type: "speech_metadata"; style: string }> };

/** 예문 '또박또박' 버전 파일 id */
export function turnsAudioId(voicedId: string): string {
  return `${voicedId}${TURNS_SUFFIX}`;
}

/** 묶음 요청의 content 칸들 */
export function groupContents(group: BatchGroup): GroupContent[] {
  const annotate = (text: string): GroupContent =>
    group.style ? { type: "text", text, annotations: [{ type: "speech_metadata", style: group.style }] } : { type: "text", text };
  const spoken = group.items.map((item) => (item.unitKind === "sentence" ? item.reading || item.text : `${item.reading || item.text}.`));
  const all = group.fillers ? [GROUP_FILLER, ...spoken, GROUP_FILLER] : spoken;
  if (group.method === "per_content_group") return all.map(annotate);
  return [annotate(all.join(" <long pause> "))];
}

/** 잘라 낼 조각 수(버릴 낱말 포함) */
export function groupPartCount(group: BatchGroup): number {
  return group.items.length + (group.fillers ? 2 : 0);
}

function chunk<T>(list: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let index = 0; index < list.length; index += size) out.push(list.slice(index, index + size));
  return out;
}

/** 이미 만든 음원이면 참. 글자(text)나 실제 발음(reading)이 지금 표와 다르면 다시 만들도록 거짓을 돌려준다. */
export type DoneCheck = (id: string, text: string, reading?: string | null) => boolean;

/** PC에 있는 묶음 파일이 지금 글자와 실제 발음 그대로 만든 것이면 참 */
export function isCurrentGroupedFile(
  file: { method: string; text: string; reading: string | null } | null,
  text: string,
  reading?: string | null,
): boolean {
  return Boolean(
    file && GROUPED_METHODS.includes(file.method) && file.text === text.trim() && file.reading === (reading || null),
  );
}

/**
 * 건너뛸 음원 판정. 로컬 묶음 파일(meta 글자·실제 발음 일치) 또는 DB의 draft·approved·stale 아님 자산(글자 일치)이 있으면 건너뛴다.
 * DB 자산은 실제 발음이 바뀌어도 건너뛴다. 이미 있는 음성을 바꿀지는 교사가 화면에서 듣고 정한다.
 * replace면 아무것도 건너뛰지 않는다.
 */
export function makeDoneCheck(input: {
  doneLocal: DoneCheck;
  dbActive: ReadonlyMap<string, ReadonlySet<string>>;
  replace: boolean;
}): DoneCheck {
  if (input.replace) return () => false;
  return (id, text, reading) => input.doneLocal(id, text, reading) || Boolean(input.dbActive.get(id)?.has(text.trim()));
}

/** 묶음 계획에 쓰는 낱말(묶음과 상관없이 같은 모양) */
type PlanWord = { id: string; entryId: number | null; word: string; example: string; extraExamples?: string[]; groupId: GroupId };

function sourceFor(
  groupId: string,
  snapshot: ContentSnapshot,
): { pseudo: string[]; stage0Syllables: string[]; stage0Words: string[]; words: PlanWord[] } {
  const id = groupId as GroupId;
  const cells = snapshotStageZero(snapshot, id);
  const pseudos = snapshotPseudowords(snapshot, id).map((row) => row.stimulus);
  const words = snapshotWords(snapshot, id);
  if (id !== "j_ch_jj") {
    return {
      pseudo: pseudos,
      stage0Syllables: [],
      stage0Words: cells.filter((cell) => cell.word).map((cell) => cell.word as string),
      words,
    };
  }
  return {
    pseudo: pseudos,
    stage0Syllables: [...new Set(cells.map((cell) => cell.stimulus))].filter((text) => text.length === 1),
    stage0Words: [],
    words,
  };
}

/**
 * 목소리 하나, 자음 묶음 하나의 묶음 계획. done(id, text, reading)이 참인 음원(이미 묶음 방식으로 만든 것)은 빼고 묶는다.
 * taken에 든 id도 뺀다(같은 단어가 두 자음 묶음에 나올 때 한 번만 만들려고). 계획에 넣은 id는 taken에 더한다.
 * 의사단어·첫소리는 하나라도 없으면 묶음 전체를 다시 만든다(한 묶음 안의 소리 조건을 맞추려고).
 */
export function batchPlan(
  voiceKey: PracticeVoiceKey,
  kinds: BatchKind[],
  done: DoneCheck,
  groupId = "j_ch_jj",
  taken: Set<string> = new Set(),
  /** 묶음 크기를 바꿀 때(예: 점검에 걸린 묶음을 작게 다시 만들 때) */
  sizes: { words?: number; sentences?: number } = {},
  snapshot: ContentSnapshot = snapshotFromReferenceJson(),
  readings: SoundReadings = new Map(),
): BatchGroup[] {
  const groups: BatchGroup[] = [];
  const source = sourceFor(groupId, snapshot);
  const tag = groupId === "j_ch_jj" ? voiceKey : `${voiceKey}-${groupId}`;
  const seed = (name: string) => `${tag}:${name}`;
  const skip = (item: BatchItem) => done(item.id, item.text, item.reading) || taken.has(item.id);
  /** 단어·의사단어 하나. 저장한 실제 발음이 있으면 함께 담는다. */
  const sound = (base: string, text: string, unitKind: BatchItem["unitKind"]): BatchItem => ({
    id: voicedAudioId(base, voiceKey),
    text,
    reading: readings.get(base) ?? null,
    unitKind,
  });
  const take = (items: BatchItem[]) => {
    for (const item of items) taken.add(item.id);
    return items;
  };

  if (kinds.includes("pseudo")) {
    const items = source.pseudo.map((text) => sound(syllableAudioBase(text), text, "pseudoword"));
    if (items.some((item) => !skip(item))) {
      groups.push({ groupId: `pseudo-${tag}`, kind: "pseudo", method: "pause_group", style: FLAT_READING_STYLE, fillers: true, minGapMs: 300, items: take(seededShuffle(items, seed("pseudo"))) });
    }
  }
  if (kinds.includes("stage0") && source.stage0Syllables.length > 0) {
    const items = source.stage0Syllables.map((text) => sound(syllableAudioBase(text), text, "pseudoword"));
    if (items.some((item) => !skip(item))) {
      groups.push({ groupId: `stage0-${tag}`, kind: "stage0", method: "pause_group", style: FLAT_READING_STYLE, fillers: true, minGapMs: 300, items: take(seededShuffle(items, seed("stage0"))) });
    }
  }
  if (kinds.includes("words")) {
    const items: BatchItem[] = [];
    const add = (word: { id: string; entryId: number | null; word: string }) => {
      const item = sound(snapshotWordAudioBase(word), word.word, "word");
      if (skip(item) || items.some((other) => other.id === item.id)) return;
      items.push(item);
    };
    for (const word of source.words) add(word);
    // 첫 듣기 점검(Stage 0)의 낱말이 단계 목록에 없으면 함께 만든다.
    for (const text of source.stage0Words) add(source.words.find((word) => word.word === text) ?? { id: "0", entryId: 0, word: text });
    chunk(seededShuffle(items, seed("words")), sizes.words ?? WORDS_PER_GROUP).forEach((part, index) =>
      groups.push({ groupId: `words-${tag}-${index + 1}`, kind: "words", method: "per_content_group", style: FLAT_READING_STYLE, fillers: false, minGapMs: 300, items: take(part) }),
    );
  }
  if (kinds.includes("partners")) {
    const items: BatchItem[] = [];
    for (const partner of untabledPartnerWords(snapshot.items)) {
      if (partner.groupId !== groupId) continue;
      const item = sound(partnerAudioBase(partner.word), partner.word, "word");
      if (skip(item) || items.some((other) => other.id === item.id)) continue;
      items.push(item);
    }
    chunk(seededShuffle(items, seed("partners")), sizes.words ?? WORDS_PER_GROUP).forEach((part, index) =>
      groups.push({ groupId: `partners-${tag}-${index + 1}`, kind: "partners", method: "per_content_group", style: FLAT_READING_STYLE, fillers: false, minGapMs: 300, items: take(part) }),
    );
  }
  for (const kind of ["sentences", "turns"] as const) {
    if (!kinds.includes(kind)) continue;
    const items: BatchItem[] = [];
    for (const word of source.words) {
      // 예문 1~5번 모두(2~5번은 글자 해시 id)
      for (const slot of exampleSlots(word)) {
        const voiced = voicedAudioId(slot.audioBase, voiceKey);
        const item: BatchItem = { id: kind === "turns" ? turnsAudioId(voiced) : voiced, text: slot.text, reading: readings.get(slot.readingBase) ?? null, unitKind: "sentence" };
        if (skip(item) || items.some((other) => other.id === item.id)) continue;
        items.push(item);
      }
    }
    chunk(seededShuffle(items, seed(kind)), sizes.sentences ?? SENTENCES_PER_GROUP).forEach((part, index) =>
      groups.push({
        groupId: `${kind}-${tag}-${index + 1}`,
        kind,
        method: kind === "turns" ? "per_content_group" : "pause_group",
        style: null,
        fillers: false,
        minGapMs: kind === "turns" ? 450 : 600,
        items: take(part),
      }),
    );
  }
  return groups;
}
