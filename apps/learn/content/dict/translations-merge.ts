// 대역어만 채우는 병합(scripts/dict-fetch.ts --translations-only). 네트워크·파일을 건드리지 않는 순수 함수다.
// entries.json·candidates.json의 뜻풀이, 상태, 검수 메모, 고른 뜻은 바꾸지 않는다. 같은 기초사전 번호(target_code)와
// 뜻 번호(sense_order)의 translations에서 es·fr 칸만 비어 있을 때 채우고, 기존 ru·en 값은 그대로 둔다.
import type { DictCandidatesFile } from "../dict-candidates.ts";
import type { DictFile, DictTranslation, DictTranslations } from "../dict.ts";
import type { DictLang, KrItem } from "./fetch-lib.ts";

type Incoming = Partial<Record<DictLang, DictTranslation | null>>;
const FILLED = ["es", "fr"] as const;

/** ru·en은 있는 그대로, es·fr은 비어 있을 때만 새로 받은 값으로. 결과는 ru, en, es, fr 네 칸이다. */
export function fillTranslations(current: DictTranslations, incoming: Incoming | undefined): DictTranslations {
  const out: DictTranslations = { ru: current.ru, en: current.en };
  for (const lang of FILLED) out[lang] = current[lang] ?? incoming?.[lang] ?? null;
  return out;
}

const same = (a: DictTranslations, b: DictTranslations) => FILLED.every((lang) => (a[lang] ?? null) === (b[lang] ?? null));

export type TranslationsMergeStats = {
  /** 새로 es·fr 칸이 채워진 entries.json 항목 수 */
  entriesFilled: number;
  /** 기초사전 항목이 있는데 받은 응답에서 같은 번호·뜻을 못 찾은 entries.json 항목 */
  entriesUnmatched: string[];
  /** 새로 es·fr 칸이 채워진 candidates.json 뜻 수 */
  candidateSensesFilled: number;
};

/** 받은 기초사전 검색 결과(낱말 → 항목들)로 es·fr만 채운 새 자료를 돌려준다. 받은 자료는 바꾸지 않는다. */
export function mergeKrTranslations(
  entries: DictFile,
  candidates: DictCandidatesFile,
  itemsByWord: ReadonlyMap<string, readonly KrItem[]>,
): { entries: DictFile; candidates: DictCandidatesFile; stats: TranslationsMergeStats } {
  const nextEntries = structuredClone(entries);
  const nextCandidates = structuredClone(candidates);
  const stats: TranslationsMergeStats = { entriesFilled: 0, entriesUnmatched: [], candidateSensesFilled: 0 };
  const find = (word: string, code: number, order: number) =>
    itemsByWord.get(word)?.find((item) => item.target_code === code)?.senses.find((sense) => sense.order === order);

  for (const [id, entry] of Object.entries(nextEntries.entries)) {
    const kr = entry.krdict;
    if (!kr) continue;
    const sense = find(entry.word, kr.target_code, kr.sense_order);
    if (!sense) {
      if (itemsByWord.has(entry.word)) stats.entriesUnmatched.push(id);
      continue;
    }
    const before = kr.translations;
    kr.translations = fillTranslations(before, sense.translations);
    if (!same(before, kr.translations)) stats.entriesFilled += 1;
  }

  for (const [word, row] of Object.entries(nextCandidates.words)) {
    for (const head of row.krdict) {
      for (const candidate of head.senses) {
        const sense = find(word, head.targetCode, candidate.order);
        if (!sense) continue;
        const before = candidate.translations;
        candidate.translations = fillTranslations(before, sense.translations);
        if (!same(before, candidate.translations)) stats.candidateSensesFilled += 1;
      }
    }
  }
  return { entries: nextEntries, candidates: nextCandidates, stats };
}
