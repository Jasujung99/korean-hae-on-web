import { describe, expect, it } from "vitest";
import { ListeningTestError, parseListeningTest } from "../../content/listening-test.ts";
import { createMemoryAudioStore } from "./audio-store.ts";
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
