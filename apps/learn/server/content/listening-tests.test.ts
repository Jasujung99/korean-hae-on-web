import { describe, expect, it } from "vitest";
import { ListeningTestError, parseListeningTest, parseTest, testClips } from "../../content/listening-test.ts";
import { createMemoryAudioStore } from "./audio-store.ts";
import { buildScriptRequestBody } from "./tts-single.ts";
import { createListeningTestRoutes, type ListeningTestView } from "./listening-tests.ts";

const explanation = { translations_en: ["one", "two"], ko: "설명", en: "note" };
const raw = {
  id: "jcj-dictation-01",
  title: "시험",
  items: [
    { no: 1, type: "single", sentences: ["앞 {} 뒤."], answer: "가", accept: ["나"], note: "", explanation },
    { no: 2, type: "multi", sentences: ["A: 질문?", "B: {} 말고 {}."], answer: ["다", "라"], accept: [[], []], note: "", explanation },
    { no: 3, type: "shared", sentences: ["{}도 하나.", "둘 {}."], answer: "마", accept: [], note: "", explanation },
  ],
};
const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

describe("listening test file", () => {
  it("reads the three item types", () => {
    const test = parseListeningTest(raw);
    expect(test.answerCount).toBe(4);
    expect(test.items[0]!.accept).toEqual([["나"]]);
    expect(test.items[1]!.sentences.map((row) => [row.speaker, row.spoken])).toEqual([
      ["A", "질문?"],
      ["B", "다 말고 라."],
    ]);
    expect(test.items[1]!.sentences[1]!.parts).toEqual([{ blank: 0 }, { text: " 말고 " }, { blank: 1 }, { text: "." }]);
    expect(test.items[2]!.sentences.map((row) => row.spoken)).toEqual(["마도 하나.", "둘 마."]);
  });

  it("rejects blanks that do not match the answers", () => {
    const wrong = { ...raw, items: [{ ...raw.items[0], sentences: ["빈칸 없음."] }] };
    expect(() => parseListeningTest(wrong)).toThrow(ListeningTestError);
    const missing = { ...raw, items: [{ ...raw.items[1], no: 1, sentences: ["{} 하나."] }] };
    expect(() => parseListeningTest(missing)).toThrow(ListeningTestError);
  });
});

describe("listening test routes", () => {
  const store = createMemoryAudioStore({
    "tests/jcj-dictation-01.json": bytes(raw),
    "tests/jcj-dictation-01.audio.json": bytes({
      clips: {
        "1-1": { key: "tests/jcj-dictation-01/1-1.m4a", text: "앞 가 뒤." },
        "3-1": { key: "tests/jcj-dictation-01/3-1.m4a", text: "고치기 전 문장." },
        "3-2": { key: "draft/other.wav", text: "둘 마." },
      },
    }),
    "tests/jcj-dictation-01/1-1.m4a": new Uint8Array([1, 2, 3]),
    "tests/jcj-dictation-01/3-1.m4a": new Uint8Array([4]),
  });
  const app = createListeningTestRoutes({ store });

  it("offers only audio made from the current sentence", async () => {
    const view = (await (await app.request("/jcj-dictation-01")).json()) as ListeningTestView;
    expect(Object.keys(view.audio)).toEqual(["1-1"]);
    const audio = await app.request("/jcj-dictation-01/audio/1-1");
    expect(audio.headers.get("content-type")).toBe("audio/mp4");
    expect((await audio.arrayBuffer()).byteLength).toBe(3);
    expect((await app.request("/jcj-dictation-01/audio/3-1")).status).toBe(404);
    expect((await app.request("/jcj-dictation-01/audio/3-2")).status).toBe(404);
  });

  it("answers 404 for unknown tests and before upload", async () => {
    expect((await app.request("/manifest")).status).toBe(404);
    expect((await createListeningTestRoutes({ store: createMemoryAudioStore() }).request("/jcj-dictation-01")).status).toBe(404);
  });
});

describe("set tests", () => {
  const cast = { 남자: { voice: "Achird", style: "casual" }, 여자: { voice: "Leda", style: "calm" } };
  const question = { no: 1, format: "short", prompt: "{} 좋네.", answer: ["날씨"], accept: [[]], excerpt: "날씨 좋네." };
  const lines = [{ speaker: "남자", text: "어때?", en: "" }, { speaker: "여자", text: "응, 날씨 좋네.", en: "" }];
  const file = (override: object = {}) => ({
    id: "jcj-test-02",
    title: "시험 2",
    minutes: 60,
    pointsEach: 4,
    sets: [
      { section: "listening", audio: { plays: 2, lines, cast }, questions: [{ ...question, ...override }] },
      { section: "paper", questions: [{ no: 2, format: "order", prompt: "순서", choices: ["가", "나"], answer: [2, 1], accept: [] }] },
    ],
  });

  it("lists the whole script and the excerpt as clips", () => {
    expect(testClips(parseTest(file())).map((row) => [row.clip, row.text])).toEqual([
      ["s1", "남자: 어때?\n여자: 응, 날씨 좋네."],
      ["q1", "여자: 날씨 좋네."],
    ]);
  });

  it("rejects answers that do not fit the question", () => {
    for (const wrong of [
      { answer: ["날씨", "비"] },
      { excerpt: "대본에 없는 말" },
      { format: "choice", choices: ["하나"], answer: [2] },
      { no: 3 },
    ]) {
      expect(() => parseTest(file(wrong))).toThrow(ListeningTestError);
    }
  });

  it("adds up points per question and carries an empty instruction on", () => {
    const raw = file({ dictation: true, points: 6 });
    const [first, second] = raw.sets;
    const test = parseTest({ ...raw, sets: [{ ...first, instruction: "들으세요." }, { ...second, instruction: "" }] });
    if (test.kind !== "sets") throw new Error("not a set test");
    expect(test.totalPoints).toBe(10);
    expect(test.sets.map((set) => [set.instruction, set.continued])).toEqual([["들으세요.", false], ["들으세요.", true]]);
    expect(() => parseTest(file({ points: 0 }))).toThrow(ListeningTestError);
  });

  it("gives each speaker a voice, and one speaker the plain request", () => {
    const talk = buildScriptRequestBody(lines, cast);
    expect(talk.generation_config.speech_config).toEqual({
      speakers: [{ speaker: "speaker1", voice: "Achird" }, { speaker: "speaker2", voice: "Leda" }],
    });
    expect(talk.input[0]!.content[1]!.annotations).toEqual([{ type: "speech_metadata", speaker: "speaker2", style: "calm" }]);
    expect([talk.model, buildScriptRequestBody(lines, cast, "other-tts").model]).toEqual(["gemini-3.8-flash-tts", "other-tts"]);
    expect(buildScriptRequestBody([lines[1]!], cast).generation_config.speech_config).toEqual([{ voice: "Leda" }]);
  });

  it("lists uploaded tests only, and marks a broken file", async () => {
    const list = async (files: Record<string, Uint8Array>) =>
      ((await (await createListeningTestRoutes({ store: createMemoryAudioStore(files) }).request("/")).json()) as { tests: unknown[] }).tests;
    expect(await list({ "tests/jcj-test-02.json": bytes(file()) })).toEqual([
      { id: "jcj-test-02", title: "시험 2", questions: 2, listening: 1, minutes: 60, problem: false },
    ]);
    expect(await list({ "tests/jcj-test-02.json": bytes({}), "tests/jcj-dictation-01.json": bytes(raw) })).toMatchObject([
      { id: "jcj-test-02", problem: true },
      { id: "jcj-dictation-01", questions: 3, listening: 3 },
    ]);
  });
});
