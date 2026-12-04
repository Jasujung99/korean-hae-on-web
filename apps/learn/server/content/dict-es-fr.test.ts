import { describe, expect, it } from "vitest";
import { krdictTranslationsFilled, type DictCandidatesFile } from "../../content/dict-candidates.ts";
import { DICT_FILE, type DictEntry, type DictFile, type KrdictEntry } from "../../content/dict.ts";
import { publishedDictView, wordDictView } from "../learn/dict-view.ts";
import type { ContentItemRow } from "./repo.ts";
import { buildDictReviewView, resolveDictCard } from "./dict-review.ts";

// 승인된 카드에는 ru·en만 있고, 화면으로 보낼 때 es·fr은 candidates.json의 같은 target_code + 뜻 번호 값으로 채운다. 카드(DB 값)는 고치지 않는다.
const sombrero = { word: "sombrero", definition: "Prenda de vestir." };
const chapeau = { word: "chapeau", definition: "Objet porté sur la tête." };
const hat = { word: "hat", definition: "An object worn on the head." };

const card = (): KrdictEntry => ({
  target_code: 69297,
  sup_no: 2,
  pos: "명사",
  grade: "초급",
  origin: "帽子",
  pronunciation: "모자",
  sense_order: 1,
  definition: "머리에 쓰는 물건.",
  translations: { ru: null, en: hat },
  examples: ["빨간 모자."],
});

const candidates: DictCandidatesFile = {
  schemaVersion: 1,
  generatedAt: "2026-12-04T00:00:00.000Z",
  note: "",
  words: {
    모자: {
      krdict: [
        {
          targetCode: 69297,
          supNo: 2,
          pos: "명사",
          grade: "초급",
          origin: "帽子",
          pronunciation: "모자",
          senseCount: 2,
          senses: [
            { order: 1, definition: "머리에 쓰는 물건.", translations: { ru: null, en: hat, es: sombrero, fr: chapeau }, examples: [] },
            { order: 2, definition: "다른 뜻", translations: { ru: null, en: null, es: { word: "gorra", definition: "" }, fr: null }, examples: [] },
          ],
        },
        {
          targetCode: 55580,
          supNo: 1,
          pos: "명사",
          grade: "중급",
          origin: "母子",
          pronunciation: "모자",
          senseCount: 1,
          senses: [{ order: 1, definition: "어머니와 아들.", translations: { ru: null, en: null, es: { word: "madre e hijo", definition: "" }, fr: null }, examples: [] }],
        },
      ],
      stdict: [],
    },
  },
};

describe("approved cards get es·fr filled for the screen", () => {
  it("fills es·fr from the candidate with the same target_code and sense number", () => {
    const filled = krdictTranslationsFilled(card(), candidates.words["모자"] ?? null);
    expect(filled).toEqual({ ru: null, en: hat, es: sombrero, fr: chapeau });
    // 같은 낱말의 다른 뜻 번호·다른 동형어 값이 섞이지 않는다.
    expect(krdictTranslationsFilled({ ...card(), sense_order: 2 }, candidates.words["모자"] ?? null).es).toEqual({ word: "gorra", definition: "" });
    expect(krdictTranslationsFilled({ ...card(), target_code: 55580 }, candidates.words["모자"] ?? null).es).toEqual({ word: "madre e hijo", definition: "" });
  });

  it("keeps ru·en and an es·fr the card already has, and leaves the gaps null when the candidate has nothing", () => {
    const own = { word: "propio", definition: "" };
    const withEs = { ...card(), translations: { ru: null, en: hat, es: own } };
    expect(krdictTranslationsFilled(withEs, candidates.words["모자"] ?? null)).toEqual({ ru: null, en: hat, es: own, fr: chapeau });
    expect(krdictTranslationsFilled(card(), null)).toEqual({ ru: null, en: hat, es: null, fr: null });
    expect(krdictTranslationsFilled({ ...card(), sense_order: 9 }, candidates.words["모자"] ?? null)).toEqual({ ru: null, en: hat, es: null, fr: null });
  });

  it("sends four languages for a published card (snapshot.dict) without changing the card", () => {
    const snapshot = { dict: { a: { word: "모자", krdict: card(), stdict: null } } };
    const before = JSON.stringify(snapshot);
    const view = publishedDictView(snapshot, "a", "모자", candidates);
    expect(view?.krdict?.translations).toEqual({ ru: null, en: hat, es: sombrero, fr: chapeau });
    expect(JSON.stringify(snapshot)).toBe(before);
    // 낱말이 다르면 보내지 않는다(예전과 같다).
    expect(publishedDictView(snapshot, "a", "다른말", candidates)).toBeNull();
  });

  it("sends four languages from the static entry, and nulls when nothing is known", () => {
    const entry: DictEntry = { word: "모자", status: "approved", reviewNote: "", krdict: card(), stdict: null };
    const file: DictFile = { ...DICT_FILE, entries: { a: entry } };
    expect(wordDictView("a", false, file, "모자", candidates)?.krdict?.translations).toEqual({ ru: null, en: hat, es: sombrero, fr: chapeau });
    expect(wordDictView("a", false, file, "모자", { ...candidates, words: {} })?.krdict?.translations).toEqual({ ru: null, en: hat, es: null, fr: null });
    expect(entry.krdict?.translations).toEqual({ ru: null, en: hat });
  });
});

describe("dictionary review data carries four languages", () => {
  const item: ContentItemRow = {
    id: "i-1",
    legacyId: "a",
    groupId: "j_ch_jj",
    stage: "Stage 2",
    substage: null,
    consonant: "ㅈ",
    word: "모자",
    entryId: null,
    pos: "명",
    gloss: "머리에 쓰는 물건",
    scene: "",
    example: "모자를 써요.",
    extraExamples: [],
    related: "",
    note: "",
    sortOrder: 1,
    source: "roadmap_seed",
    status: "approved",
    createdBy: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  } as ContentItemRow;

  it("fills es·fr on the picked card and lists them for every candidate sense", () => {
    const file: DictFile = { ...DICT_FILE, entries: { a: { word: "모자", status: "needs_review", reviewNote: "골라 주세요", krdict: card(), stdict: null } } };
    const view = buildDictReviewView({ items: [item], reviews: [], latestSnapshot: null, release: null, writable: true, file, candidatesFile: candidates });
    expect(view.rows[0]?.krdict?.translations).toEqual({ ru: null, en: hat, es: sombrero, fr: chapeau });
    expect(view.candidates["모자"]?.krdict[0]?.senses.map((sense) => sense.translations)).toEqual([
      { ru: null, en: hat, es: sombrero, fr: chapeau },
      { ru: null, en: null, es: { word: "gorra", definition: "" }, fr: null },
    ]);
  });

  it("puts es·fr on a newly approved card only when the candidate has them", () => {
    const result = resolveDictCard(item, { krdict: { code: 69297, sense: 1 }, stdict: null }, { ...DICT_FILE, entries: {} }, candidates);
    expect(result.ok && result.card.krdict?.translations).toEqual({ ru: null, en: hat, es: sombrero, fr: chapeau });
    const noEsFr: DictCandidatesFile = {
      ...candidates,
      words: { 모자: { ...candidates.words["모자"]!, krdict: [{ ...candidates.words["모자"]!.krdict[0]!, senses: [{ order: 1, definition: "머리에 쓰는 물건.", translations: { ru: null, en: hat }, examples: [] }] }] } },
    };
    const plain = resolveDictCard(item, { krdict: { code: 69297, sense: 1 }, stdict: null }, { ...DICT_FILE, entries: {} }, noEsFr);
    expect(plain.ok && plain.card.krdict?.translations).toEqual({ ru: null, en: hat });
  });
});
