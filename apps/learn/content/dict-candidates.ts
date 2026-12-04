// 사전 검수 화면(교사)에서 고를 수 있는 후보 뜻. scripts/dict-fetch.ts가 승인 전 낱말에 대해
// 국립국어원 한국어기초사전·표준국어대사전에서 받은 원본을 그대로 옮겨 content/dict/candidates.json에 둔다.
// 뜻이나 예문을 새로 만들지 않는다. 예문은 entries.json과 같은 규칙만 남긴다:
// 기초사전은 '문장' 용례, 표준국어대사전은 출전(source)이 없는 용례, 뜻마다 둘까지.
import candidatesJson from "./dict/candidates.json" with { type: "json" };
import type { DictEntryLanguage, DictTranslation, DictTranslations, KrdictEntry, StdictEntry } from "./dict.ts";

export type DictCandidateKrSense = {
  /** 기초사전의 뜻 번호(sense_order, 1부터) */
  order: number;
  definition: string;
  translations: DictTranslations;
  examples: string[];
};

export type DictCandidateKr = {
  targetCode: number;
  /** 동형어 번호. 가지1이면 1, 없으면 0 */
  supNo: number;
  pos: string;
  grade: string;
  origin: string;
  pronunciation: string;
  senseCount: number;
  senses: DictCandidateKrSense[];
};

export type DictCandidateStSense = {
  /** 품사 묶음을 이어 붙인 차례(1부터). 승인할 때 이 번호로 고른다. */
  order: number;
  pos: string;
  /** 사전 화면의 「1」「2」 번호. 품사 묶음마다 1부터 다시 센다. */
  posOrder: number;
  definition: string;
  examples: string[];
};

export type DictCandidateSt = {
  targetCode: number;
  /** 동형어 번호. 가지01이면 1, 없으면 0 */
  supNo: number;
  origin: string;
  pronunciation: string;
  senseCount: number;
  senses: DictCandidateStSense[];
};

export type DictCandidateWord = { krdict: DictCandidateKr[]; stdict: DictCandidateSt[] };

export type DictCandidatesFile = {
  schemaVersion: 1;
  generatedAt: string;
  note: string;
  /** 낱말(표기) → 두 사전의 동형어·뜻 목록 */
  words: Record<string, DictCandidateWord>;
};

export const DICT_CANDIDATES = candidatesJson as unknown as DictCandidatesFile;

export function dictCandidates(word: string, file: DictCandidatesFile = DICT_CANDIDATES): DictCandidateWord | null {
  return file.words[word] ?? null;
}

/** 기초사전 표제어 표시: 가지1, 동형어 번호가 없으면 가지 */
export function krdictHeadword(word: string, supNo: number): string {
  return supNo > 0 ? `${word}${supNo}` : word;
}

/** 표준국어대사전 표제어 표시: 가지01, 동형어 번호가 없으면 가지 */
export function stdictHeadword(word: string, supNo: number): string {
  return supNo > 0 ? `${word}${String(supNo).padStart(2, "0")}` : word;
}

/** 고른 기초사전 뜻으로 학습자 카드 자료를 만든다. 후보에 없는 번호면 null */
export function krdictEntryFromCandidate(word: DictCandidateWord | null, code: number, sense: number): KrdictEntry | null {
  const head = word?.krdict.find((row) => row.targetCode === code);
  const row = head?.senses.find((item) => item.order === sense);
  if (!head || !row || !row.definition) return null;
  return {
    target_code: head.targetCode,
    sup_no: head.supNo,
    pos: head.pos,
    grade: head.grade,
    origin: head.origin,
    pronunciation: head.pronunciation,
    sense_order: row.order,
    definition: row.definition,
    // es·fr은 후보에 값이 있을 때만 카드에 넣는다(없는 칸을 null로 늘리지 않는다).
    translations: {
      ru: row.translations.ru,
      en: row.translations.en,
      ...(row.translations.es ? { es: row.translations.es } : {}),
      ...(row.translations.fr ? { fr: row.translations.fr } : {}),
    },
    examples: [...row.examples],
  };
}

/**
 * 화면으로 보낼 대역어 네 칸. 이미 승인된 카드(snapshot.dict, phoneme_dict_reviews.card)에는 ru·en만 있어서,
 * es·fr이 비어 있으면 후보(candidates.json)의 같은 기초사전 번호(target_code)와 뜻 번호 값으로 채운다. 카드 자체는 고치지 않는다.
 */
export function krdictTranslationsFilled(
  kr: Pick<KrdictEntry, "target_code" | "sense_order" | "translations">,
  candidates: DictCandidateWord | null,
): Record<DictEntryLanguage, DictTranslation | null> {
  const own = kr.translations;
  const sense = candidates?.krdict.find((row) => row.targetCode === kr.target_code)?.senses.find((row) => row.order === kr.sense_order);
  return {
    ru: own.ru ?? null,
    en: own.en ?? null,
    es: own.es ?? sense?.translations.es ?? null,
    fr: own.fr ?? sense?.translations.fr ?? null,
  };
}

/** 고른 표준국어대사전 뜻으로 카드 자료를 만든다. 후보에 없는 번호면 null */
export function stdictEntryFromCandidate(word: DictCandidateWord | null, code: number, sense: number): StdictEntry | null {
  const head = word?.stdict.find((row) => row.targetCode === code);
  const row = head?.senses.find((item) => item.order === sense);
  if (!head || !row || !row.definition) return null;
  return {
    target_code: head.targetCode,
    sup_no: head.supNo,
    origin: head.origin,
    pos: row.pos,
    pronunciation: head.pronunciation,
    definition: row.definition,
    examples: [...row.examples],
    sense_order: row.order,
  };
}

/** entries.json의 표준국어대사전 항목은 뜻 번호가 없어서, 같은 번호의 후보에서 뜻풀이가 같은 뜻을 찾는다. */
export function stdictSenseOf(word: DictCandidateWord | null, entry: StdictEntry): DictCandidateStSense | null {
  const head = word?.stdict.find((row) => row.targetCode === entry.target_code);
  if (!head) return null;
  if (entry.sense_order) return head.senses.find((row) => row.order === entry.sense_order) ?? null;
  return head.senses.find((row) => row.definition === entry.definition) ?? null;
}

export type DictCandidateIssue = { path: string; message: string };

/** candidates.json 모양 검사. 키처럼 보이는 32자리 16진수·key= 문자열이 들어 있어도 막는다. */
export function validateDictCandidates(file: DictCandidatesFile, raw: string = JSON.stringify(file)): DictCandidateIssue[] {
  const issues: DictCandidateIssue[] = [];
  const add = (path: string, message: string) => issues.push({ path, message });
  if (file.schemaVersion !== 1) add("schemaVersion", "1이어야 해요");
  if (/\b[0-9a-fA-F]{32}\b/.test(raw)) add("(file)", "인증 키처럼 보이는 32자리 16진수가 있어요");
  if (/key=/i.test(raw)) add("(file)", "key= 문자열이 있어요");
  const isCode = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value > 0;
  const isTexts = (value: unknown) => Array.isArray(value) && value.every((row) => typeof row === "string" && row.length > 0);
  for (const [word, entry] of Object.entries(file.words ?? {})) {
    const at = `words.${word}`;
    if (!Array.isArray(entry.krdict) || !Array.isArray(entry.stdict)) {
      add(at, "krdict, stdict 배열이 있어야 해요");
      continue;
    }
    entry.krdict.forEach((head, index) => {
      if (!isCode(head.targetCode)) add(`${at}.krdict.${index}.targetCode`, "양의 정수여야 해요");
      head.senses.forEach((sense, senseIndex) => {
        if (!Number.isInteger(sense.order) || sense.order < 1) add(`${at}.krdict.${index}.senses.${senseIndex}.order`, "1 이상의 정수여야 해요");
        if (!sense.definition) add(`${at}.krdict.${index}.senses.${senseIndex}.definition`, "뜻풀이가 비었어요");
        if (!isTexts(sense.examples) || sense.examples.length > 2) add(`${at}.krdict.${index}.senses.${senseIndex}.examples`, "문장 둘까지예요");
      });
    });
    entry.stdict.forEach((head, index) => {
      if (!isCode(head.targetCode)) add(`${at}.stdict.${index}.targetCode`, "양의 정수여야 해요");
      head.senses.forEach((sense, senseIndex) => {
        if (!Number.isInteger(sense.order) || sense.order < 1) add(`${at}.stdict.${index}.senses.${senseIndex}.order`, "1 이상의 정수여야 해요");
        if (!sense.definition) add(`${at}.stdict.${index}.senses.${senseIndex}.definition`, "뜻풀이가 비었어요");
        if (!isTexts(sense.examples) || sense.examples.length > 2) add(`${at}.stdict.${index}.senses.${senseIndex}.examples`, "문장 둘까지예요");
        if ("source" in (sense as Record<string, unknown>)) add(`${at}.stdict.${index}.senses.${senseIndex}`, "출전 필드를 넣지 않아요");
      });
    });
  }
  return issues;
}
