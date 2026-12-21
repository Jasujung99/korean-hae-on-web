// 묶음 시험(듣기 대화·안내문과 여러 문항 종류) 파일 모양과 변환. 빈칸 받아쓰기 시험은 listening-test.ts가 읽는다.
// node:* 모듈을 쓰지 않는다. 문제와 정답은 공개 저장소에 두지 않는다.
import { ListeningTestError } from "./test-error.ts";

export type QuestionFormat = "choice" | "short" | "match" | "order" | "write";
export type ScriptLine = { speaker: string; text: string; en: string };
/** 말하는 사람의 TTS 목소리와 말투. 음원을 만들 때만 쓴다. */
export type VoiceCast = Record<string, { voice: string; style: string }>;

export type SetQuestion = {
  no: number;
  format: QuestionFormat;
  /** 빈칸은 {} */
  prompt: string;
  choices: string[];
  /** 고르기·순서는 보기 번호("2"), 짝짓기는 "1-다", 쓰기는 예시 답안 */
  answers: string[];
  accept: string[][];
  rubric: string;
  note: string;
  ko: string;
  en: string;
  /** 이 문항에만 따로 들려주는 대본의 일부 */
  excerpt: { clip: string; text: string } | null;
};

export type TestSet = {
  listening: boolean;
  instruction: string;
  audio: { clip: string; plays: number; lines: ScriptLine[]; cast: VoiceCast } | null;
  passage: { text: string; en: string } | null;
  questions: SetQuestion[];
};

export type SetTest = { kind: "sets"; id: string; title: string; minutes: number; pointsEach: number; sets: TestSet[]; questionCount: number };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const textOf = (value: unknown): string => (typeof value === "string" ? value : "");
const FORMATS: readonly string[] = ["choice", "short", "match", "order", "write"];
export const blankCount = (text: string) => text.split("{}").length - 1;

/** 따로 채점하는 칸 수. 빈칸과 짝은 칸마다, 나머지는 문항마다 한 번 채점한다. */
export const scoredParts = (question: SetQuestion) =>
  question.format === "short" || question.format === "match" ? question.answers.length : 1;

function parseQuestion(raw: unknown, no: number, script: string, passage: string): SetQuestion {
  const bad = (why: string) => new ListeningTestError(`${no}번: ${why}`);
  if (!isRecord(raw) || raw.no !== no) throw bad("번호가 순서와 달라요");
  const format = textOf(raw.format) as QuestionFormat;
  if (!FORMATS.includes(format)) throw bad("모르는 문항 종류예요");
  const prompt = textOf(raw.prompt);
  if (!prompt) throw bad("문제가 없어요");
  const choices = Array.isArray(raw.choices) ? raw.choices.map(textOf) : [];
  const answers = Array.isArray(raw.answer) ? raw.answer.map((row) => (typeof row === "number" ? String(row) : textOf(row).trim())) : [];
  if (answers.length === 0 || answers.some((answer) => !answer)) throw bad("정답이 없어요");
  if (format === "choice" || format === "order") {
    const known = answers.every((answer) => Number(answer) >= 1 && Number(answer) <= choices.length);
    const size = format === "choice" ? 1 : choices.length;
    if (!known || new Set(answers).size !== size || answers.length !== size) throw bad("정답 번호가 보기와 달라요");
  }
  if (format === "short" && blankCount(prompt) !== answers.length) throw bad("빈칸과 정답의 수가 달라요");
  if (format === "choice" && blankCount(prompt) + blankCount(passage) > 1) throw bad("고르는 문항의 빈칸은 하나여야 해요");
  const acceptRaw = Array.isArray(raw.accept) ? raw.accept : [];
  if (format === "short" && acceptRaw.length !== answers.length) throw bad("accept 모양이 달라요");
  const accept = answers.map((_, index) => (Array.isArray(acceptRaw[index]) ? (acceptRaw[index] as unknown[]).map(textOf).filter(Boolean) : []));
  const excerpt = textOf(raw.excerpt);
  if (excerpt && !script.includes(excerpt)) throw bad("따로 들려줄 부분이 대본에 없어요");
  const explanation = isRecord(raw.explanation) ? raw.explanation : {};
  return {
    no,
    format,
    prompt,
    choices,
    answers,
    accept,
    rubric: textOf(raw.rubric),
    note: textOf(raw.note),
    ko: textOf(explanation.ko),
    en: textOf(explanation.en),
    excerpt: excerpt ? { clip: `q${no}`, text: excerpt } : null,
  };
}

export function parseSetTest(raw: Record<string, unknown>): SetTest {
  const id = textOf(raw.id);
  const title = textOf(raw.title);
  const pointsEach = Number(raw.pointsEach);
  if (!id || !title || !Array.isArray(raw.sets) || !(pointsEach > 0)) throw new ListeningTestError("시험 파일의 모양이 달라요");
  let no = 0;
  const sets = raw.sets.map((set: unknown, index): TestSet => {
    const bad = (why: string) => new ListeningTestError(`${index + 1}번째 묶음: ${why}`);
    if (!isRecord(set) || !Array.isArray(set.questions) || set.questions.length === 0) throw bad("문항이 없어요");
    const listening = set.section === "listening";
    let audio: TestSet["audio"] = null;
    if (isRecord(set.audio) && Array.isArray(set.audio.lines)) {
      const lines = set.audio.lines.map((line: unknown) => {
        const row = isRecord(line) ? line : {};
        return { speaker: textOf(row.speaker), text: textOf(row.text), en: textOf(row.en) };
      });
      const cast: VoiceCast = {};
      for (const [speaker, row] of Object.entries(isRecord(set.audio.cast) ? set.audio.cast : {})) {
        if (isRecord(row)) cast[speaker] = { voice: textOf(row.voice), style: textOf(row.style) };
      }
      if (lines.length === 0 || lines.some((line) => !line.text || !line.speaker)) throw bad("대본이 비어 있어요");
      audio = { clip: `s${index + 1}`, plays: Number(set.audio.plays) || 1, lines, cast };
    }
    if (listening !== Boolean(audio)) throw bad("듣기 묶음과 대본이 맞지 않아요");
    const passage = isRecord(set.passage) && textOf(set.passage.text) ? { text: textOf(set.passage.text), en: textOf(set.passage.en) } : null;
    const script = audio?.lines.map((line) => line.text).join("\n") ?? "";
    return {
      listening,
      instruction: textOf(set.instruction),
      audio,
      passage,
      questions: set.questions.map((question: unknown) => parseQuestion(question, (no += 1), script, passage?.text ?? "")),
    };
  });
  return { kind: "sets", id, title, minutes: Number(raw.minutes) || 0, pointsEach, sets, questionCount: no };
}

/** 음원으로 만들 부분. text는 만든 뒤 대본이 바뀌었는지 견줄 때도 쓴다. */
export function setTestClips(test: SetTest): { clip: string; lines: ScriptLine[]; cast: VoiceCast; text: string }[] {
  return test.sets.flatMap((set) => {
    if (!set.audio) return [];
    const { clip, lines, cast } = set.audio;
    const whole = { clip, lines, cast, text: lines.map((line) => `${line.speaker}: ${line.text}`).join("\n") };
    const parts = set.questions.flatMap((question) => {
      const speaker = lines.find((line) => question.excerpt && line.text.includes(question.excerpt.text))?.speaker;
      if (!question.excerpt || !speaker) return [];
      const { clip: own, text } = question.excerpt;
      return [{ clip: own, lines: [{ speaker, text, en: "" }], cast, text: `${speaker}: ${text}` }];
    });
    return [whole, ...parts];
  });
}
