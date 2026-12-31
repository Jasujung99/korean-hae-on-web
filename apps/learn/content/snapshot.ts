// 게시본 콘텐츠 스냅샷 모양과 기준 JSON 변환·집계 순수 함수.
// node:* 모듈을 쓰지 않으므로 Cloudflare 워커와 브라우저에서도 그대로 불러올 수 있다.
import { coreWords, JCJ_PSEUDOWORDS, stageZeroCells } from "./core-table.ts";
import { COURSE_ORDER, GROUP_CHOICES, type GroupId } from "./course-order.ts";
import type { KrdictEntry, StdictEntry } from "./dict.ts";
import { groupPseudowords, groupStageZero, groupWords, isOtherGroup } from "./group-tables.ts";

export type ContentStage = "Stage 1" | "Stage 2" | "Stage 3" | "Stage 4" | "Stage 5";
export type ContentSubstage = "1-A" | "1-B" | null;
export type StageZeroContext = "medial_vcv" | "initial_high" | "initial_nonhigh";

export type SnapshotWord = {
  id: string;
  legacyId: string | null;
  groupId: GroupId;
  stage: ContentStage;
  substage: ContentSubstage;
  consonant: string;
  word: string;
  entryId: number | null;
  pos: string;
  gloss: string;
  scene: string;
  example: string;
  /** 예문 2~5번. 예전 게시본에는 없을 수 있다. */
  extraExamples?: string[];
  related: string;
  note: string;
  sortOrder: number;
};

export type SnapshotStageZero = {
  groupId: GroupId;
  consonant: string;
  stimulus: string;
  word: string | null;
  context: StageZeroContext;
  kind: "pseudoword" | "cell";
  sortOrder: number;
};

export type SnapshotAudioEntry = {
  assetId: string;
  audioId: string;
  storage: "r2" | "local";
  objectKey: string;
  mime: string;
  bytes: number;
  durationMs: number | null;
  voice: string;
  model: string;
  generatedAt: string;
  sha256: string;
  kind: string;
  text: string;
  stylePrompt: string | null;
};

/** 사전 검수 화면에서 승인해 내보낸 사전 풀이. word는 승인한 낱말(낱말이 바뀌면 쓰지 않는다). */
export type SnapshotDictEntry = { word: string; krdict: KrdictEntry | null; stdict: StdictEntry | null };

export type ContentSnapshot = {
  seq: number;
  releasedAt: string;
  items: SnapshotWord[];
  stage0: SnapshotStageZero[];
  audio: Record<string, SnapshotAudioEntry>;
  /**
   * 단어표 id(legacyId ?? id) → 승인한 사전 풀이. 예전 게시본과 승인한 것이 없는 판에는 없다.
   * 여기에 없는 낱말은 정적 자료(content/dict/entries.json)의 approved 항목을 쓴다.
   */
  dict?: Record<string, SnapshotDictEntry>;
};

/** 게시본에 넣을 사전 승인(phoneme_dict_reviews 한 줄) */
export type ReleaseDictApproval = { itemId: string; word: string; card: { krdict: KrdictEntry | null; stdict: StdictEntry | null } };

export type ReleaseCandidateItem = SnapshotWord & { status: "draft" | "approved" | "hidden" };

export type ReleaseCandidateAsset = {
  id: string;
  audioId: string;
  storage: "r2" | "local";
  objectKey: string;
  mime: string;
  bytes: number;
  durationMs: number | null;
  voiceKey: string;
  model: string;
  generatedAt: string | null;
  reviewedAt: string | null;
  createdAt: string;
  sha256: string;
  kind: string;
  text: string;
  stylePrompt: string | null;
  status: "draft" | "approved" | "rejected" | "superseded";
  stale: boolean;
  /**
   * 연결된 단어. 없으면 첫소리·의사단어이거나, 여러 단어가 같은 음원을 나눠 쓰는 경우다.
   * 그 음원은 단어 승인 여부와 관계없이 지금처럼 넣는다.
   */
  itemId?: string | null;
};

/**
 * 단어 음원 id의 중간 식별자.
 * 기존 JSON 단어는 entryId(예: 1871)를 유지하고, 화면에서 새로 만든 단어는 `c<uuid 앞 8자리>`를 써서 겹치지 않게 한다.
 */
export function wordIdPrefix(word: Pick<SnapshotWord, "id" | "entryId">): string {
  if (word.entryId !== null && Number.isFinite(word.entryId)) return String(word.entryId);
  const compact = word.id.replace(/[^a-zA-Z0-9]/g, "").slice(0, 8) || "item";
  return `c${compact}`;
}

export function snapshotWordAudioBase(word: Pick<SnapshotWord, "id" | "entryId" | "word">): string {
  return `word-${wordIdPrefix(word)}-${word.word}`;
}

/**
 * 예문 음원 id. 같은 단어가 두 묶음에 들어 있으면 묶음마다 예문이 다르므로(예: 사진 — ㅈ·ㅊ·ㅉ와 ㅅ·ㅆ),
 * 예문 음원은 묶음별로 따로 둔다. ㅈ·ㅊ·ㅉ는 이미 R2·DB에 올라간 id를 그대로 쓰고,
 * 나머지 묶음은 끝에 묶음 id를 붙인다(예: sentence-2615-사진-s_ss). 단어 음원은 글자가 같으므로 함께 쓴다.
 */
export function snapshotSentenceAudioBase(word: Pick<SnapshotWord, "id" | "entryId" | "word" | "groupId">): string {
  const base = `sentence-${wordIdPrefix(word)}-${word.word}`;
  return word.groupId === "j_ch_jj" ? base : `${base}-${word.groupId}`;
}

/** 단어 하나에 쓸 수 있는 예문 수(1번 대표 예문 + 추가 4개) */
export const MAX_EXAMPLES = 5;

/** 예문 글자로 만드는 짧은 해시(FNV-1a 32비트, 36진수 6자리). 브라우저·워커·Node 어디서나 같은 값이 나온다. */
export function exampleTextHash(text: string): string {
  let hash = 0x811c9dc5;
  for (const char of text.trim()) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36).padStart(6, "0").slice(-6);
}

export type ExampleSlot = { index: number; text: string; audioBase: string; /** 실제 발음을 저장하는 이름 */ readingBase: string };

/**
 * 단어의 예문 목록(최대 5개)과 음원 기본 id.
 * - 1번: 지금까지 쓰던 id 그대로(snapshotSentenceAudioBase). 글자가 바뀌면 stale로 표시한다.
 * - 2~5번: 1번 id 뒤에 `-x<글자 해시>`. 순서를 바꾸거나 하나를 빼도 다른 예문의 음원이 어긋나지 않고,
 *   글자를 고치면 새 id가 되어 자연히 새로 만들 대상이 된다.
 */
export function exampleSlots(word: Pick<SnapshotWord, "id" | "entryId" | "word" | "groupId" | "example" | "extraExamples">): ExampleSlot[] {
  const base = snapshotSentenceAudioBase(word);
  const slots: ExampleSlot[] = [];
  if (word.example.trim()) slots.push({ index: 1, text: word.example, audioBase: base, readingBase: sentenceReadingBase(base, word.example) });
  for (const text of word.extraExamples ?? []) {
    if (!text.trim() || slots.length >= MAX_EXAMPLES) continue;
    const audioBase = `${base}-x${exampleTextHash(text)}`;
    slots.push({ index: slots.length + 1, text, audioBase, readingBase: sentenceReadingBase(audioBase, text) });
  }
  return slots;
}

const EXTRA_EXAMPLE_AUDIO = /-x([0-9a-z]{6})(?:--|$)/;

/** 2~5번 예문 음원 id의 글자 해시. 1번 예문·단어 음원이면 null. */
export function extraExampleMark(audioId: string): string | null {
  return EXTRA_EXAMPLE_AUDIO.exec(audioId)?.[1] ?? null;
}

/** 2~5번 예문의 음원 id인지(1번과 구분해야 하는 곳에서 쓴다) */
export function isExtraExampleAudioId(audioId: string): boolean {
  return extraExampleMark(audioId) !== null;
}

/**
 * 예문의 실제 발음을 저장하는 이름. 1번 예문은 글자를 고쳐도 음원 id가 그대로라 글자 해시를 붙인다.
 * 그래서 예문 글자를 고치면 옛 글자의 발음이 새 예문에 쓰이지 않고, 예문 순서를 바꿔도 발음이 따라간다.
 */
export function sentenceReadingBase(audioBase: string, text: string): string {
  return isExtraExampleAudioId(audioBase) ? audioBase : `${audioBase}-x${exampleTextHash(text)}`;
}

/**
 * 같은 칸의 음원인지.
 * 추가 예문은 해시가 같을 때만 한 계열이다.
 * 1번 예문·단어는 `-x`가 없는 음원끼리 한 계열이다. 글자가 바뀌어 id가 달라도 그 칸의 이전 음원으로 본다.
 */
export function sameAudioSlotFamily(left: string, right: string): boolean {
  const a = extraExampleMark(left);
  const b = extraExampleMark(right);
  if (a || b) return a !== null && a === b;
  return true;
}

export function snapshotWordCardId(word: Pick<SnapshotWord, "id" | "entryId">): string {
  if (word.entryId !== null && Number.isFinite(word.entryId)) return `w-${word.entryId}`;
  return `w-${wordIdPrefix(word)}`;
}

export function snapshotStageKey(word: Pick<SnapshotWord, "stage" | "substage">): string {
  if (word.substage) return `Stage ${word.substage}`;
  return word.stage;
}

export function snapshotFromReferenceJson(): ContentSnapshot {
  const items: SnapshotWord[] = [];
  const stage0: SnapshotStageZero[] = [];

  coreWords().forEach((word, index) => {
    items.push({
      id: word.id,
      legacyId: word.id,
      groupId: "j_ch_jj",
      stage: word.stage,
      substage: word.substage,
      consonant: word.consonant,
      word: word.word,
      entryId: word.entryId,
      pos: word.pos,
      gloss: word.gloss,
      scene: word.scene,
      example: word.example,
      related: word.related,
      note: word.note,
      sortOrder: index + 1,
    });
  });

  JCJ_PSEUDOWORDS.forEach((row, index) => {
    stage0.push({
      groupId: "j_ch_jj",
      consonant: row.consonant,
      stimulus: row.stimulus,
      word: null,
      context: "medial_vcv",
      kind: "pseudoword",
      sortOrder: index + 1,
    });
  });

  stageZeroCells().forEach((cell, index) => {
    stage0.push({
      groupId: "j_ch_jj",
      consonant: cell.consonant,
      stimulus: cell.stimulus,
      word: cell.word,
      context: cell.context,
      kind: "cell",
      sortOrder: index + 1,
    });
  });

  for (const groupId of COURSE_ORDER) {
    if (!isOtherGroup(groupId)) continue;
    const choices = GROUP_CHOICES[groupId];
    groupWords(groupId).forEach((word, index) => {
      items.push({
        id: word.id,
        legacyId: word.id,
        groupId,
        stage: word.stage,
        substage: word.substage,
        consonant: word.consonant,
        word: word.word,
        entryId: word.entryId,
        pos: word.pos,
        gloss: word.gloss,
        scene: word.scene,
        example: word.example,
        related: word.related,
        note: word.note,
        sortOrder: index + 1,
      });
    });
    groupPseudowords(groupId).forEach((stimulus, index) => {
      const consonant = choices.find((ch) => stimulus.includes(ch)) ?? choices[0] ?? "";
      stage0.push({
        groupId,
        consonant,
        stimulus,
        word: null,
        context: "medial_vcv",
        kind: "pseudoword",
        sortOrder: index + 1,
      });
    });
    groupStageZero(groupId).forEach((cell, index) => {
      stage0.push({
        groupId,
        consonant: cell.consonant,
        stimulus: cell.stimulus,
        word: cell.word,
        context: cell.context,
        kind: "cell",
        sortOrder: index + 1,
      });
    });
  }

  return { seq: 0, releasedAt: "", items, stage0, audio: {} };
}

export function snapshotWords(snapshot: ContentSnapshot, groupId: GroupId): SnapshotWord[] {
  return snapshot.items
    .filter((word) => word.groupId === groupId)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function snapshotStageZero(snapshot: ContentSnapshot, groupId: GroupId): SnapshotStageZero[] {
  return snapshot.stage0
    .filter((row) => row.groupId === groupId && row.kind === "cell")
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

export function snapshotPseudowords(snapshot: ContentSnapshot, groupId: GroupId): SnapshotStageZero[] {
  return snapshot.stage0
    .filter((row) => row.groupId === groupId && row.kind === "pseudoword")
    .sort((a, b) => a.sortOrder - b.sortOrder);
}

function assetSortTime(asset: Pick<ReleaseCandidateAsset, "reviewedAt" | "generatedAt" | "createdAt">): number {
  const iso = asset.reviewedAt ?? asset.generatedAt ?? asset.createdAt;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

const VOICE_TITLE_BY_KEY: Record<string, string> = {
  charon: "Charon",
  erinome: "Erinome",
  sulafat: "Sulafat",
  iapetus: "Iapetus",
};

export function voiceLabelFromKey(voiceKey: string): string {
  return VOICE_TITLE_BY_KEY[voiceKey.toLowerCase()] ?? voiceKey;
}

/** 이 단어들이 쓰는 음원의 기본 id(목소리 표시 앞부분). 단어 음원은 다른 묶음의 같은 단어와 함께 쓴다. */
export function wordAudioBases(
  words: readonly Pick<SnapshotWord, "id" | "entryId" | "word" | "groupId" | "example" | "extraExamples">[],
): Set<string> {
  const bases = new Set<string>();
  for (const word of words) {
    bases.add(snapshotWordAudioBase(word));
    for (const slot of exampleSlots(word)) bases.add(slot.audioBase);
  }
  return bases;
}

/** 목소리 표시(`--charon`, `--charon--turns`)를 뗀 음원 기본 id */
export function audioBaseOf(audioId: string): string {
  return audioId.split("--", 1)[0]!;
}

/** 다음 판에 넣을 음원을 고를 때 보는 칸 */
export type ReleaseAudioPick = Pick<
  ReleaseCandidateAsset,
  "id" | "audioId" | "itemId" | "status" | "stale" | "reviewedAt" | "generatedAt" | "createdAt"
>;

/**
 * 지금 게시하면 들어갈 단어·음원·사전 풀이를 고른다.
 * 게시본 만들기와 '아직 안 나간 것' 세기가 같은 규칙을 쓰게 한곳에 둔다. 셀 때는 음원의 가벼운 칸만 있으면 된다.
 */
export function selectReleaseContent<A extends ReleaseAudioPick>(
  items: readonly ReleaseCandidateItem[],
  assets: readonly A[],
  dictApprovals: readonly ReleaseDictApproval[] = [],
): { items: SnapshotWord[]; audioById: Map<string, A>; dict: Record<string, SnapshotDictEntry> } {
  const approvedItems: SnapshotWord[] = items
    .filter((item) => item.status === "approved")
    .map(({ status: _status, ...rest }) => rest)
    .sort((a, b) => COURSE_ORDER.indexOf(a.groupId) - COURSE_ORDER.indexOf(b.groupId) || a.sortOrder - b.sortOrder);

  const approvedIds = new Set(approvedItems.map((item) => item.id));
  const approvedBases = wordAudioBases(approvedItems);
  const audioById = new Map<string, A>();
  for (const asset of assets) {
    if (asset.status !== "approved" || asset.stale) continue;
    // 숨긴 단어에 연결돼 있어도, 다른 묶음의 승인된 같은 단어가 함께 쓰는 음원이면 남긴다.
    if (asset.itemId && !approvedIds.has(asset.itemId) && !approvedBases.has(audioBaseOf(asset.audioId))) continue;
    const prev = audioById.get(asset.audioId);
    if (!prev || assetSortTime(asset) >= assetSortTime(prev)) {
      audioById.set(asset.audioId, asset);
    }
  }

  // 사전 풀이: 승인된 단어 가운데 승인할 때와 낱말이 같은 것만 넣는다.
  const approvalByItem = new Map(dictApprovals.map((row) => [row.itemId, row] as const));
  const dict: Record<string, SnapshotDictEntry> = {};
  for (const item of approvedItems) {
    const approval = approvalByItem.get(item.id);
    if (!approval || approval.word !== item.word || (!approval.card.krdict && !approval.card.stdict)) continue;
    dict[item.legacyId ?? item.id] = { word: item.word, krdict: approval.card.krdict, stdict: approval.card.stdict };
  }

  return { items: approvedItems, audioById, dict };
}

/** 승인된 단어와 유효한 approved 음원으로 게시 스냅샷을 만든다. 같은 audio_id가 여럿이면 가장 최근 approved를 고른다. */
export function buildReleaseSnapshot(
  items: readonly ReleaseCandidateItem[],
  stage0: readonly SnapshotStageZero[],
  assets: readonly ReleaseCandidateAsset[],
  seq: number,
  releasedAt: string,
  dictApprovals: readonly ReleaseDictApproval[] = [],
): { snapshot: ContentSnapshot; itemCount: number; audioCount: number; dictCount: number } {
  const picked = selectReleaseContent(items, assets, dictApprovals);

  const sortedStage0 = [...stage0].sort(
    (a, b) => COURSE_ORDER.indexOf(a.groupId) - COURSE_ORDER.indexOf(b.groupId) || a.sortOrder - b.sortOrder,
  );

  const audio: Record<string, SnapshotAudioEntry> = {};
  for (const [audioId, asset] of [...picked.audioById.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    audio[audioId] = {
      assetId: asset.id,
      audioId,
      storage: asset.storage,
      objectKey: asset.objectKey,
      mime: asset.mime,
      bytes: asset.bytes,
      durationMs: asset.durationMs,
      voice: voiceLabelFromKey(asset.voiceKey),
      model: asset.model,
      generatedAt: asset.generatedAt ?? asset.createdAt,
      sha256: asset.sha256,
      kind: asset.kind,
      text: asset.text,
      stylePrompt: asset.stylePrompt,
    };
  }

  const dictCount = Object.keys(picked.dict).length;

  return {
    snapshot: { seq, releasedAt, items: picked.items, stage0: sortedStage0, audio, ...(dictCount > 0 ? { dict: picked.dict } : {}) },
    itemCount: picked.items.length,
    audioCount: Object.keys(audio).length,
    dictCount,
  };
}

/**
 * TTS 생성·업로드 대상으로 쓰는 작업 표 스냅샷. 숨김을 뺀 draft·approved 단어와 첫소리 표를 그대로 담는다.
 * 게시본(buildReleaseSnapshot)과 달리 draft 단어도 넣어서, 게시 전에 음원을 먼저 만들 수 있게 한다.
 */
export function workingSnapshot(
  items: readonly ReleaseCandidateItem[],
  stage0: readonly SnapshotStageZero[],
): ContentSnapshot {
  const words: SnapshotWord[] = items
    .filter((item) => item.status === "draft" || item.status === "approved")
    .map(({ status: _status, ...rest }) => rest)
    .sort((a, b) => COURSE_ORDER.indexOf(a.groupId) - COURSE_ORDER.indexOf(b.groupId) || a.sortOrder - b.sortOrder);
  const rows = [...stage0].sort(
    (a, b) => COURSE_ORDER.indexOf(a.groupId) - COURSE_ORDER.indexOf(b.groupId) || a.sortOrder - b.sortOrder,
  );
  return { seq: 0, releasedAt: "", items: words, stage0: rows, audio: {} };
}
