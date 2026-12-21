// 듣기 시험(빈칸 받아쓰기) 파일 모양과 변환. 문제와 정답은 공개 저장소에 두지 않고 음원 저장소(R2)의 tests/ 아래에만 둔다.
// node:* 모듈을 쓰지 않는다.
import { ListeningTestError } from "./test-error.ts";
import { parseSetTest, setTestClips, type SetTest } from "./test-sets.ts";

export { ListeningTestError };

/** 교사 화면에서 열 수 있는 시험(목록에 보이는 순서). 파일은 tests/<id>.json, 음원 목록은 tests/<id>.audio.json */
export const LISTENING_TEST_IDS = ["jcj-test-03", "jcj-test-02", "jcj-dictation-01"] as const;

export type ListeningTestType = "single" | "multi" | "shared";
export type TestSpeaker = "A" | "B" | null;

export type TestPart = { text: string } | { blank: number };

export type TestSentence = {
  /** 음원 이름: 문항-문장(예: 11-2) */
  clip: string;
  speaker: TestSpeaker;
  /** 빈칸은 item.answers의 순서로 가리킨다. 말하는 사람 표시(A:)는 뺐다. */
  parts: TestPart[];
  /** 빈칸을 채운 문장. 음성은 이 글을 읽는다. */
  spoken: string;
  translation: string;
};

export type TestItem = {
  no: number;
  type: ListeningTestType;
  sentences: TestSentence[];
  answers: string[];
  accept: string[][];
  note: string;
  ko: string;
  en: string;
};

export type ListeningTest = { kind: "dictation"; id: string; title: string; items: TestItem[]; answerCount: number };
export type AnyTest = ListeningTest | SetTest;

/** 음원 목록 파일: 어떤 글로 만든 음원인지 함께 적어, 문장을 고친 뒤에는 옛 음원을 쓰지 않는다. */
export type TestClips = Record<string, { key: string; text: string }>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

const stringList = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((row) => typeof row === "string") ? (value as string[]) : null;

function parseItem(raw: unknown, index: number): TestItem {
  const no = index + 1;
  const bad = (why: string) => new ListeningTestError(`${no}번: ${why}`);
  if (!isRecord(raw) || raw.no !== no) throw bad("번호가 순서와 달라요");
  const type = raw.type;
  if (type !== "single" && type !== "multi" && type !== "shared") throw bad("모르는 문항 종류예요");
  const sentences = stringList(raw.sentences);
  if (!sentences?.length) throw bad("문장이 없어요");
  const answers = type === "multi" ? stringList(raw.answer) : typeof raw.answer === "string" ? [raw.answer] : null;
  if (!answers?.length || answers.some((answer) => !answer.trim())) throw bad("정답이 없어요");
  const acceptRaw = type === "multi" ? raw.accept : [raw.accept];
  const accept = Array.isArray(acceptRaw) ? acceptRaw.map(stringList) : [];
  if (accept.length !== answers.length || accept.some((row) => !row)) throw bad("accept 모양이 달라요");

  const explanation = isRecord(raw.explanation) ? raw.explanation : {};
  const translations = stringList(explanation.translations_en) ?? [];
  let blanks = 0;
  const parsed = sentences.map((sentence, at): TestSentence => {
    const speaker = /^([AB]):\s*/.exec(sentence);
    const pieces = sentence.slice(speaker?.[0].length ?? 0).split("{}");
    if (type !== "multi" && pieces.length !== 2) throw bad("문장마다 빈칸이 하나여야 해요");
    const parts: TestPart[] = [];
    let spoken = "";
    pieces.forEach((piece, i) => {
      if (i > 0) {
        const blank = type === "multi" ? blanks : 0;
        blanks += 1;
        parts.push({ blank });
        spoken += answers[blank] ?? "";
      }
      if (piece) parts.push({ text: piece });
      spoken += piece;
    });
    return {
      clip: `${no}-${at + 1}`,
      speaker: (speaker?.[1] as TestSpeaker | undefined) ?? null,
      parts,
      spoken,
      translation: translations[at] ?? "",
    };
  });
  const expected = type === "shared" ? 2 : answers.length;
  if (blanks !== expected) throw bad("빈칸과 정답의 수가 달라요");

  return {
    no,
    type,
    sentences: parsed,
    answers,
    accept: accept as string[][],
    note: textOf(raw.note),
    ko: textOf(explanation.ko),
    en: textOf(explanation.en),
  };
}

export function parseListeningTest(raw: unknown): ListeningTest {
  if (!isRecord(raw) || !textOf(raw.id) || !textOf(raw.title) || !Array.isArray(raw.items) || raw.items.length === 0) {
    throw new ListeningTestError("시험 파일의 모양이 달라요");
  }
  const items = raw.items.map(parseItem);
  return {
    kind: "dictation",
    id: textOf(raw.id),
    title: textOf(raw.title),
    items,
    answerCount: items.reduce((sum, item) => sum + item.answers.length, 0),
  };
}

/** 두 가지 시험 파일을 모양에 맞게 읽는다. */
export const parseTest = (raw: unknown): AnyTest => (isRecord(raw) && Array.isArray(raw.sets) ? parseSetTest(raw) : parseListeningTest(raw));

/** 시험에 필요한 음원과 그 글 */
export const testClips = (test: AnyTest): { clip: string; text: string }[] =>
  test.kind === "sets"
    ? setTestClips(test)
    : test.items.flatMap((item) => item.sentences.map((sentence) => ({ clip: sentence.clip, text: sentence.spoken })));

export function parseTestClips(raw: unknown): TestClips {
  const out: TestClips = {};
  if (!isRecord(raw) || !isRecord(raw.clips)) return out;
  for (const [clip, row] of Object.entries(raw.clips)) {
    if (isRecord(row) && textOf(row.key) && textOf(row.text)) out[clip] = { key: textOf(row.key), text: textOf(row.text) };
  }
  return out;
}

export const testFileKey = (id: string) => `tests/${id}.json`;
export const testClipsKey = (id: string) => `tests/${id}.audio.json`;
