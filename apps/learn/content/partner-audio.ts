// 단어 카드 "비교해 보세요." 줄의 상대 낱말 음원.
// 상대 낱말은 대립쌍 표에서 오므로 학습 단어표에 없는 것이 많다(2026-12-02 기준 102개).
// 단어표에 있으면 그 단어 음원을 쓰고, 없으면 `word-pair-<낱말>` 음원을 쓴다(묶음이 달라도 같은 소리라 낱말로만 나눈다).
import { contrastOf } from "./contrast.ts";
import type { GroupId } from "./course-order.ts";
import { snapshotWordAudioBase, type SnapshotWord } from "./snapshot.ts";

export const PARTNER_AUDIO_PREFIX = "word-pair-";

export function partnerAudioBase(word: string): string {
  return `${PARTNER_AUDIO_PREFIX}${word}`;
}

type TableWord = Pick<SnapshotWord, "id" | "entryId" | "word" | "groupId" | "consonant" | "stage">;

/** 상대 낱말의 기본 음원 id: 같은 묶음 단어표에 있으면 그 단어 음원, 없으면 word-pair- 음원 */
export function partnerWordAudioBase(
  table: readonly TableWord[],
  groupId: GroupId,
  partner: { consonant: string; word: string },
): string {
  const card = table.find((row) => row.groupId === groupId && row.word === partner.word && row.consonant === partner.consonant);
  return card ? snapshotWordAudioBase(card) : partnerAudioBase(partner.word);
}

/** 한 묶음에서 단어표에 없는 상대 낱말과, 그 낱말을 비교 상대로 쓰는 카드 낱말들(콘텐츠 운영 화면용) */
export function groupPartnerWords(
  table: readonly TableWord[],
  groupId: GroupId,
): Array<{ word: string; consonant: string; usedBy: string[] }> {
  const out = new Map<string, { word: string; consonant: string; usedBy: string[] }>();
  for (const row of table) {
    if (row.groupId !== groupId) continue;
    const contrast = contrastOf(row.groupId, row.word, row.consonant, row.stage);
    for (const partner of contrast?.partners ?? []) {
      const tabled = table.some(
        (other) => other.groupId === groupId && other.word === partner.word && other.consonant === partner.consonant,
      );
      if (tabled) continue;
      const entry = out.get(partner.word) ?? { word: partner.word, consonant: partner.consonant, usedBy: [] };
      if (!entry.usedBy.includes(row.word)) entry.usedBy.push(row.word);
      out.set(partner.word, entry);
    }
  }
  return [...out.values()];
}

/** 단어표에 없는 상대 낱말(낱말마다 하나, 처음 나온 묶음 순서) */
export function untabledPartnerWords(table: readonly TableWord[]): Array<{ word: string; groupId: GroupId; consonant: string }> {
  const out = new Map<string, { word: string; groupId: GroupId; consonant: string }>();
  for (const row of table) {
    const contrast = contrastOf(row.groupId, row.word, row.consonant, row.stage);
    for (const partner of contrast?.partners ?? []) {
      const tabled = table.some(
        (other) => other.groupId === row.groupId && other.word === partner.word && other.consonant === partner.consonant,
      );
      if (tabled || out.has(partner.word)) continue;
      out.set(partner.word, { word: partner.word, groupId: row.groupId, consonant: partner.consonant });
    }
  }
  return [...out.values()];
}
