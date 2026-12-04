// 사전 검수 화면(/teach/dict)의 서버 쪽 순수 함수.
// 정적 사전 자료(content/dict/entries.json)에서 승인 전이라 학습자에게 안 보이는 낱말을 모아,
// 두 사전에서 몇 번 뜻을 가져왔는지·사전 예문이 무엇인지 보이고, 선생님이 고른 뜻으로 승인 카드를 만든다.
// 카드 내용은 서버가 가진 사전 자료(정적 자료·후보)에서만 만든다. 화면이 보낸 글은 쓰지 않는다.
import { COURSE_ORDER, GROUP_LABELS } from "../../content/course-order.ts";
import {
  DICT_CANDIDATES,
  krdictEntryFromCandidate,
  krdictTranslationsFilled,
  krdictHeadword,
  stdictEntryFromCandidate,
  stdictHeadword,
  stdictSenseOf,
  type DictCandidatesFile,
  type DictCandidateStSense,
  type DictCandidateWord,
} from "../../content/dict-candidates.ts";
import { DICT_FILE, type DictEntry, type DictFile, type KrdictEntry, type StdictEntry } from "../../content/dict.ts";
import { snapshotStageKey, type ContentSnapshot } from "../../content/snapshot.ts";
import type {
  ContentReleaseStatusView,
  DictApproveInput,
  DictCandidatesView,
  DictPickView,
  DictReviewMissingView,
  DictReviewRowView,
  DictReviewView,
} from "../preview/contract.ts";
import type { ContentItemRow, DictReviewCard, DictReviewRow } from "./repo.ts";

export const krdictSiteHref = (code: number) => `https://krdict.korean.go.kr/kor/dicSearch/SearchView?ParaWordNo=${code}`;
export const stdictSiteHref = (code: number) => `https://stdict.korean.go.kr/search/searchView.do?word_no=${code}&searchKeywordTo=3`;

/** 키 차례와 관계없이 같은 내용이면 같은 글이 되게 한다(jsonb는 키 차례를 바꿔 돌려준다). */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}

/** 단어표 id(정적 사전 자료의 키): 예전 단어는 legacyId, 화면에서 만든 단어는 id */
export const dictTableId = (item: Pick<ContentItemRow, "id" | "legacyId">) => item.legacyId ?? item.id;

/** 정적 자료의 항목. 낱말을 고쳐 자료의 낱말과 다르면 없는 것으로 본다. */
export function staticDictEntry(item: Pick<ContentItemRow, "id" | "legacyId" | "word">, file: DictFile = DICT_FILE): DictEntry | null {
  const entry = file.entries[dictTableId(item)];
  return entry && entry.word === item.word ? entry : null;
}

function stSenseLabel(sense: DictCandidateStSense, multiPos: boolean): string {
  return multiPos ? `${sense.pos} ${sense.posOrder}번 뜻` : `${sense.posOrder}번 뜻`;
}

function krPick(word: string, entry: KrdictEntry, candidates: DictCandidateWord | null): DictPickView {
  const head = candidates?.krdict.find((row) => row.targetCode === entry.target_code);
  return {
    targetCode: entry.target_code,
    headword: krdictHeadword(word, entry.sup_no),
    senseOrder: entry.sense_order,
    senseLabel: `${entry.sense_order}번 뜻`,
    senseCount: head?.senseCount ?? null,
    pos: entry.pos,
    grade: entry.grade,
    origin: entry.origin,
    definition: entry.definition,
    examples: [...entry.examples],
    translations: krdictTranslationsFilled(entry, candidates),
    href: krdictSiteHref(entry.target_code),
  };
}

function stPick(word: string, entry: StdictEntry, candidates: DictCandidateWord | null): DictPickView {
  const head = candidates?.stdict.find((row) => row.targetCode === entry.target_code);
  const sense = stdictSenseOf(candidates, entry);
  const multiPos = head ? new Set(head.senses.map((row) => row.pos)).size > 1 : false;
  return {
    targetCode: entry.target_code,
    headword: stdictHeadword(word, entry.sup_no),
    senseOrder: sense?.order ?? entry.sense_order ?? null,
    senseLabel: sense ? stSenseLabel(sense, multiPos) : entry.sense_order ? `${entry.sense_order}번째 뜻` : "몇 번 뜻인지 확인 못 함",
    senseCount: head?.senseCount ?? null,
    pos: entry.pos,
    grade: "",
    origin: entry.origin,
    definition: entry.definition,
    examples: [...entry.examples],
    translations: null,
    href: stdictSiteHref(entry.target_code),
  };
}

export function candidatesView(word: string, candidates: DictCandidateWord): DictCandidatesView {
  return {
    krdict: candidates.krdict.map((head) => ({
      targetCode: head.targetCode,
      headword: krdictHeadword(word, head.supNo),
      pos: head.pos,
      grade: head.grade,
      origin: head.origin,
      senseCount: head.senseCount,
      href: krdictSiteHref(head.targetCode),
      senses: head.senses.map((sense) => ({
        order: sense.order,
        label: `${sense.order}번 뜻`,
        pos: head.pos,
        definition: sense.definition,
        examples: [...sense.examples],
        translations: {
          ru: sense.translations.ru ?? null,
          en: sense.translations.en ?? null,
          es: sense.translations.es ?? null,
          fr: sense.translations.fr ?? null,
        },
      })),
    })),
    stdict: candidates.stdict.map((head) => {
      const poses = [...new Set(head.senses.map((row) => row.pos).filter(Boolean))];
      return {
        targetCode: head.targetCode,
        headword: stdictHeadword(word, head.supNo),
        pos: poses.join("·"),
        grade: "",
        origin: head.origin,
        senseCount: head.senseCount,
        href: stdictSiteHref(head.targetCode),
        senses: head.senses.map((sense) => ({
          order: sense.order,
          label: stSenseLabel(sense, poses.length > 1),
          pos: sense.pos,
          definition: sense.definition,
          examples: [...sense.examples],
          translations: null,
        })),
      };
    }),
  };
}

const courseRank = (item: ContentItemRow) => COURSE_ORDER.indexOf(item.groupId);

export function buildDictReviewView(input: {
  items: readonly ContentItemRow[];
  reviews: readonly DictReviewRow[];
  latestSnapshot: ContentSnapshot | null;
  release: ContentReleaseStatusView | null;
  writable: boolean;
  file?: DictFile;
  candidatesFile?: DictCandidatesFile;
}): DictReviewView {
  const file = input.file ?? DICT_FILE;
  const candidatesFile = input.candidatesFile ?? DICT_CANDIDATES;
  const reviewByItem = new Map(input.reviews.map((row) => [row.itemId, row] as const));
  const published = input.latestSnapshot?.dict ?? {};
  const rows: DictReviewRowView[] = [];
  const missing: DictReviewMissingView[] = [];
  const usedCandidates = new Set<string>();
  let alreadyVisible = 0;

  const items = input.items
    .filter((item) => item.status !== "hidden")
    .sort((a, b) => courseRank(a) - courseRank(b) || a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt));

  for (const item of items) {
    const tableId = dictTableId(item);
    const entry = staticDictEntry(item, file);
    const review = reviewByItem.get(item.id) ?? null;
    const candidates = candidatesFile.words[item.word] ?? null;
    const groupLabel = GROUP_LABELS[item.groupId] ?? item.groupId;
    const stageLabel = snapshotStageKey(item);
    if (!review && entry?.status === "approved") {
      alreadyVisible += 1;
      continue;
    }
    if (!review && !entry && !candidates) {
      const old = file.entries[tableId];
      missing.push({
        itemId: item.id,
        word: item.word,
        groupLabel,
        stageLabel,
        reason: old ? `낱말이 바뀌어 사전 자료('${old.word}')가 맞지 않아요.` : "이 낱말은 사전 자료를 아직 받지 않았어요.",
      });
      continue;
    }
    const state = review ? (review.word === item.word ? "approved" : "stale") : "pending";
    const card: DictReviewCard | null = review ? review.card : entry ? { krdict: entry.krdict, stdict: entry.stdict } : null;
    const pickWord = review && state === "stale" ? review.word : item.word;
    const pickCandidates = candidatesFile.words[pickWord] ?? null;
    const publishedEntry = published[tableId];
    const isPublished =
      state === "approved" && publishedEntry !== undefined && stableJson(publishedEntry) === stableJson({ word: item.word, ...card });
    let reviewNote = entry?.reviewNote ?? "";
    if (state === "stale") reviewNote = `승인한 뒤 낱말이 '${review?.word}'에서 '${item.word}'(으)로 바뀌었어요. 다시 골라 승인해 주세요.`;
    else if (!entry && state === "pending") reviewNote = "정리된 사전 풀이가 없어요. 아래 후보에서 골라 주세요.";
    if (candidates) usedCandidates.add(item.word);
    rows.push({
      itemId: item.id,
      word: item.word,
      groupId: item.groupId,
      groupLabel,
      stageLabel,
      itemStatus: item.status === "draft" ? "draft" : "approved",
      pos: item.pos,
      gloss: item.gloss,
      scene: item.scene,
      examples: [item.example, ...(item.extraExamples ?? [])].filter((text) => text.trim()),
      state,
      published: isPublished,
      reviewNote,
      krdict: card?.krdict ? krPick(pickWord, card.krdict, pickCandidates) : null,
      stdict: card?.stdict ? stPick(pickWord, card.stdict, pickCandidates) : null,
      decidedAt: review?.decidedAt ?? null,
      candidatesKey: candidates ? item.word : null,
    });
  }

  const candidatesOut: Record<string, DictCandidatesView> = {};
  for (const word of usedCandidates) {
    const row = candidatesFile.words[word];
    if (row) candidatesOut[word] = candidatesView(word, row);
  }
  const approvedRows = rows.filter((row) => row.state === "approved");
  return {
    writable: input.writable,
    rows,
    missing,
    counts: {
      pending: rows.filter((row) => row.state !== "approved").length,
      approvedUnpublished: approvedRows.filter((row) => !row.published).length,
      approvedPublished: approvedRows.filter((row) => row.published).length,
      alreadyVisible,
      missing: missing.length,
    },
    candidates: candidatesOut,
    release: input.release,
  };
}

const positiveInt = (value: unknown): number | null =>
  typeof value === "number" && Number.isInteger(value) && value > 0 && value < 1_000_000_000 ? value : null;

/** 승인 요청 본문: 사전마다 null(쓰지 않음) 또는 { code, sense } */
export function parseDictApproveInput(body: Record<string, unknown> | null): DictApproveInput | null {
  if (!body) return null;
  const one = (raw: unknown): { code: number; sense: number } | null | undefined => {
    if (raw === null) return null;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
    const record = raw as Record<string, unknown>;
    const code = positiveInt(record.code);
    const sense = positiveInt(record.sense);
    return code && sense ? { code, sense } : undefined;
  };
  const krdict = one(body.krdict);
  const stdict = one(body.stdict);
  if (krdict === undefined || stdict === undefined) return null;
  return { krdict, stdict };
}

export type DictCardResult =
  | { ok: true; card: DictReviewCard }
  | { ok: false; error: "pick_required" | "unknown_krdict_sense" | "unknown_stdict_sense" };

/**
 * 고른 번호로 승인 카드를 만든다. 후보(candidates.json)를 먼저 보고, 없으면 정적 자료의 지금 항목이 같은 번호일 때만 쓴다.
 */
export function resolveDictCard(
  item: Pick<ContentItemRow, "id" | "legacyId" | "word">,
  input: DictApproveInput,
  file: DictFile = DICT_FILE,
  candidatesFile: DictCandidatesFile = DICT_CANDIDATES,
): DictCardResult {
  if (!input.krdict && !input.stdict) return { ok: false, error: "pick_required" };
  const candidates = candidatesFile.words[item.word] ?? null;
  const entry = staticDictEntry(item, file);
  let krdict: KrdictEntry | null = null;
  if (input.krdict) {
    const { code, sense } = input.krdict;
    krdict =
      krdictEntryFromCandidate(candidates, code, sense) ??
      (entry?.krdict && entry.krdict.target_code === code && entry.krdict.sense_order === sense ? structuredClone(entry.krdict) : null);
    if (!krdict) return { ok: false, error: "unknown_krdict_sense" };
  }
  let stdict: StdictEntry | null = null;
  if (input.stdict) {
    const { code, sense } = input.stdict;
    stdict = stdictEntryFromCandidate(candidates, code, sense);
    if (!stdict && entry?.stdict && entry.stdict.target_code === code && !candidates?.stdict.some((row) => row.targetCode === code)) {
      // 후보에 없는 표제어(후보를 아직 만들지 않은 낱말)는 정적 자료의 지금 뜻을 그대로 쓴다. 뜻 번호는 알 수 없어 넣지 않는다.
      stdict = structuredClone(entry.stdict);
    }
    if (!stdict) return { ok: false, error: "unknown_stdict_sense" };
  }
  return { ok: true, card: { krdict, stdict } };
}
