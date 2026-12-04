// 사전 풀이 자료를 화면에 보낼 모양으로 바꾼다.
// 1) 게시본(snapshot.dict): 사전 검수 화면에서 승인해 내보낸 것. 학습자에게 그대로 보인다.
// 2) 정적 자료(content/dict/entries.json): 학습자에게는 approved만, reviewMode(개발 미리보기·시험 학습자)에서는 검수 전 항목도 보낸다.
import { krdictTranslationsFilled, DICT_CANDIDATES, type DictCandidatesFile } from "../../content/dict-candidates.ts";
import { visibleDictEntry, type DictFile, type DictStatus, type KrdictEntry, type StdictEntry } from "../../content/dict.ts";
import type { ContentSnapshot } from "../../content/snapshot.ts";
import type { WordDictView } from "../preview/contract.ts";

function toDictView(
  status: DictStatus,
  kr: KrdictEntry | null,
  st: StdictEntry | null,
  word: string,
  candidates: DictCandidatesFile,
): WordDictView | null {
  if (!kr && !st) return null;
  return {
    status,
    krdict: kr
      ? {
          targetCode: kr.target_code,
          pos: kr.pos,
          grade: kr.grade,
          definition: kr.definition,
          example: kr.examples[0] ?? null,
          translations: krdictTranslationsFilled(kr, candidates.words[word] ?? null),
        }
      : null,
    stdict: st ? { targetCode: st.target_code, origin: st.origin, pos: st.pos, pronunciation: st.pronunciation, definition: st.definition } : null,
  };
}

/** word를 주면 자료의 낱말과 같을 때만 보낸다(낱말을 고친 뒤 옛 낱말의 풀이가 보이지 않게). */
export function wordDictView(
  tableId: string,
  reviewMode: boolean,
  file?: DictFile,
  word?: string,
  candidates: DictCandidatesFile = DICT_CANDIDATES,
): WordDictView | null {
  const entry = visibleDictEntry(tableId, reviewMode, file);
  if (!entry || (word !== undefined && entry.word !== word)) return null;
  return toDictView(entry.status, entry.krdict, entry.stdict, entry.word, candidates);
}

/** 사전 검수 화면에서 승인해 내보낸 사전 풀이. 없거나 낱말이 다르면 null */
export function publishedDictView(
  snapshot: Pick<ContentSnapshot, "dict">,
  tableId: string,
  word: string,
  candidates: DictCandidatesFile = DICT_CANDIDATES,
): WordDictView | null {
  const entry = snapshot.dict?.[tableId];
  if (!entry || entry.word !== word) return null;
  return toDictView("approved", entry.krdict, entry.stdict, word, candidates);
}
