import { describe, expect, it } from "vitest";
import type { DictCandidatesFile } from "../dict-candidates.ts";
import type { DictFile } from "../dict.ts";
import { parseKrdictSearch } from "./fetch-lib.ts";
import { fillTranslations, mergeKrTranslations } from "./translations-merge.ts";

// --translations-only의 병합 로직. 가짜 XML(영·프·스·러 대역어 포함)로 시험한다. 실제 API는 부르지 않는다.
const fakeXml = `<?xml version="1.0" encoding="UTF-8"?>
<channel><total>2</total>
<item><target_code>69297</target_code><word>모자</word><sup_no>2</sup_no><origin>帽子</origin><pronunciation>모자</pronunciation><word_grade>초급</word_grade><pos>명사</pos>
<sense><sense_order>1</sense_order><definition>새로 바뀐 뜻풀이(무시돼야 해요).</definition>
<translation><trans_lang>영어</trans_lang><trans_word><![CDATA[NEW-EN]]></trans_word><trans_dfn><![CDATA[new en]]></trans_dfn></translation>
<translation><trans_lang>프랑스어</trans_lang><trans_word><![CDATA[chapeau]]></trans_word><trans_dfn><![CDATA[Objet porté sur la tête.]]></trans_dfn></translation>
<translation><trans_lang>스페인어</trans_lang><trans_word><![CDATA[sombrero]]></trans_word><trans_dfn><![CDATA[Prenda de vestir.]]></trans_dfn></translation>
<translation><trans_lang>러시아어</trans_lang><trans_word><![CDATA[НОВЫЙ]]></trans_word><trans_dfn><![CDATA[новый]]></trans_dfn></translation></sense>
<sense><sense_order>2</sense_order><definition>둘째 뜻.</definition>
<translation><trans_lang>스페인어</trans_lang><trans_word><![CDATA[gorra]]></trans_word><trans_dfn><![CDATA[Gorra.]]></trans_dfn></translation></sense></item>
<item><target_code>55580</target_code><word>모자</word><sup_no>1</sup_no><origin>母子</origin><pronunciation>모ː자</pronunciation><word_grade>중급</word_grade><pos>명사</pos>
<sense><sense_order>1</sense_order><definition>어머니와 아들.</definition>
<translation><trans_lang>프랑스어</trans_lang><trans_word><![CDATA[mère et fils]]></trans_word><trans_dfn><![CDATA[Mère et fils.]]></trans_dfn></translation></sense></item>
</channel>`;

const items = parseKrdictSearch(fakeXml, "모자").items;
const itemsByWord = new Map([["모자", items]]);

const hat = { word: "hat", definition: "An object worn on the head." };
const shapka = { word: "шапка", definition: "Головной убор." };

function entriesFile(): DictFile {
  return {
    schemaVersion: 1,
    generatedAt: "2026-12-03T00:00:00.000Z",
    note: "시험",
    sources: {} as DictFile["sources"],
    entries: {
      "word-hat": {
        word: "모자",
        status: "approved",
        reviewNote: "검수 메모",
        krdict: {
          target_code: 69297,
          sup_no: 2,
          pos: "명사",
          grade: "초급",
          origin: "帽子",
          pronunciation: "모자",
          sense_order: 1,
          definition: "예의를 차리거나 추위나 더위 등을 막기 위해 머리에 쓰는 물건.",
          translations: { ru: shapka, en: hat },
          examples: ["빨간 모자."],
        },
        stdict: null,
      },
      "word-mother-son": {
        word: "모자",
        status: "needs_review",
        reviewNote: "뜻을 골라야 해요",
        krdict: {
          target_code: 55580,
          sup_no: 1,
          pos: "명사",
          grade: "중급",
          origin: "母子",
          pronunciation: "모ː자",
          sense_order: 1,
          definition: "어머니와 아들.",
          // 이미 채워 둔 es는 새 응답이 달라도 지키고, 비어 있는 fr만 채운다.
          translations: { ru: null, en: null, es: { word: "madre e hijo", definition: "Madre e hijo." } },
          examples: [],
        },
        stdict: null,
      },
      "word-none": { word: "없는말", status: "needs_review", reviewNote: "사전에 없음", krdict: null, stdict: null },
      "word-unmatched": {
        word: "모자",
        status: "needs_review",
        reviewNote: "번호 다름",
        krdict: {
          target_code: 99999,
          sup_no: 0,
          pos: "명사",
          grade: "",
          origin: "",
          pronunciation: "",
          sense_order: 1,
          definition: "응답에 없는 번호.",
          translations: { ru: null, en: null },
          examples: [],
        },
        stdict: null,
      },
    },
  };
}

function candidatesFile(): DictCandidatesFile {
  return {
    schemaVersion: 1,
    generatedAt: "2026-12-03T00:00:00.000Z",
    note: "시험",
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
              { order: 1, definition: "후보 뜻 1", translations: { ru: shapka, en: hat }, examples: ["예문"] },
              { order: 2, definition: "후보 뜻 2", translations: { ru: null, en: null }, examples: [] },
              { order: 3, definition: "응답에 없는 뜻 번호", translations: { ru: null, en: null }, examples: [] },
            ],
          },
        ],
        stdict: [],
      },
    },
  };
}

/** es·fr 칸을 빼고 본 자료(그 밖의 모든 것이 그대로인지 보려고) */
function withoutEsFr<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (key, row) => (key === "es" || key === "fr" ? undefined : row))) as T;
}

describe("--translations-only merge", () => {
  it("fills only the es·fr cells of the same target_code and sense number", () => {
    const { entries, candidates, stats } = mergeKrTranslations(entriesFile(), candidatesFile(), itemsByWord);
    expect(entries.entries["word-hat"]?.krdict?.translations).toEqual({
      ru: shapka,
      en: hat,
      es: { word: "sombrero", definition: "Prenda de vestir." },
      fr: { word: "chapeau", definition: "Objet porté sur la tête." },
    });
    // 같은 낱말의 다른 동형어(55580)는 자기 번호의 값만 받는다. 이미 있던 es는 그대로 둔다.
    expect(entries.entries["word-mother-son"]?.krdict?.translations).toEqual({
      ru: null,
      en: null,
      es: { word: "madre e hijo", definition: "Madre e hijo." },
      fr: { word: "mère et fils", definition: "Mère et fils." },
    });
    const senses = candidates.words["모자"]?.krdict[0]?.senses;
    expect(senses?.[0]?.translations).toEqual({
      ru: shapka,
      en: hat,
      es: { word: "sombrero", definition: "Prenda de vestir." },
      fr: { word: "chapeau", definition: "Objet porté sur la tête." },
    });
    // 뜻 번호 2는 es만 있고, 번호 3은 응답에 없어 그대로 둔다(칸도 늘리지 않는다).
    expect(senses?.[1]?.translations).toEqual({ ru: null, en: null, es: { word: "gorra", definition: "Gorra." }, fr: null });
    expect(senses?.[2]?.translations).toEqual({ ru: null, en: null });
    expect(stats).toEqual({ entriesFilled: 2, entriesUnmatched: ["word-unmatched"], candidateSensesFilled: 2 });
  });

  it("keeps definitions, status, review notes, chosen senses and the existing ru·en values", () => {
    const before = entriesFile();
    const beforeCandidates = candidatesFile();
    const { entries, candidates } = mergeKrTranslations(before, beforeCandidates, itemsByWord);
    // es·fr 칸만 빼면 앞뒤가 똑같다(NEW-EN·НОВЫЙ 같은 응답의 ru·en 값은 들어오지 않았다).
    expect(withoutEsFr(entries)).toEqual(withoutEsFr(before));
    expect(withoutEsFr(candidates)).toEqual(withoutEsFr(beforeCandidates));
    expect(JSON.stringify(entries)).not.toContain("NEW-EN");
    expect(JSON.stringify(entries)).not.toContain("НОВЫЙ");
    expect(entries.generatedAt).toBe(before.generatedAt);
    expect(entries.entries["word-hat"]?.status).toBe("approved");
    expect(entries.entries["word-hat"]?.reviewNote).toBe("검수 메모");
    expect(entries.entries["word-hat"]?.krdict?.sense_order).toBe(1);
  });

  it("does not touch the input objects, and leaves entries with no response alone", () => {
    const before = entriesFile();
    const snapshot = JSON.stringify(before);
    const { entries, stats } = mergeKrTranslations(before, candidatesFile(), new Map());
    expect(JSON.stringify(before)).toBe(snapshot);
    expect(entries.entries["word-hat"]?.krdict?.translations).toEqual({ ru: shapka, en: hat });
    expect(stats).toEqual({ entriesFilled: 0, entriesUnmatched: [], candidateSensesFilled: 0 });
  });

  it("is safe to run twice", () => {
    const once = mergeKrTranslations(entriesFile(), candidatesFile(), itemsByWord);
    const twice = mergeKrTranslations(once.entries, once.candidates, itemsByWord);
    expect(twice.entries).toEqual(once.entries);
    expect(twice.candidates).toEqual(once.candidates);
    expect(twice.stats.entriesFilled).toBe(0);
    expect(twice.stats.candidateSensesFilled).toBe(0);
  });
});

describe("fillTranslations", () => {
  it("returns four cells and never overwrites ru·en or a filled es·fr", () => {
    const es = { word: "a", definition: "a" };
    const out = fillTranslations({ ru: null, en: hat, es }, { ru: shapka, en: { word: "x", definition: "x" }, es: { word: "b", definition: "b" }, fr: { word: "c", definition: "c" } });
    expect(out).toEqual({ ru: null, en: hat, es, fr: { word: "c", definition: "c" } });
    expect(Object.keys(out)).toEqual(["ru", "en", "es", "fr"]);
  });
});
