// 교사 듣기 시험 API (/api/teacher/tests/*). 앞단 teacher 미들웨어가 교사 인증을 확인한다.
// 문제·정답·음원은 음원 저장소의 tests/ 아래에서 읽는다(올리기: npm run test:audio -- <파일> --upload).
import { Hono } from "hono";
import {
  LISTENING_TEST_IDS,
  ListeningTestError,
  parseTest,
  parseTestClips,
  testClips,
  testClipsKey,
  testFileKey,
  type AnyTest,
  type TestClips,
} from "../../content/listening-test.ts";
import type { AudioObjectStore } from "./audio-store.ts";

export type ListeningTestView = {
  test: AnyTest;
  /** 지금 글로 만든 음원이 있는 부분: clip → 재생 주소 */
  audio: Record<string, string>;
};

/** 목록 한 줄. 파일을 읽지 못하면 title 없이 problem만 준다. */
export type TestSummary = { id: string; title: string; questions: number; listening: number; minutes: number | null; problem: boolean };

function summaryOf(test: AnyTest): TestSummary {
  const base = { id: test.id, title: test.title, problem: false };
  if (test.kind === "dictation") return { ...base, questions: test.items.length, listening: test.items.length, minutes: null };
  const listening = test.sets.filter((set) => set.listening).reduce((sum, set) => sum + set.questions.length, 0);
  return { ...base, questions: test.questionCount, listening, minutes: test.minutes || null };
}

async function readObject(store: AudioObjectStore, key: string): Promise<Uint8Array | null> {
  return ((await store.get("r2", key)) ?? (await store.get("local", key)))?.bytes ?? null;
}

async function readJson(store: AudioObjectStore, key: string): Promise<unknown> {
  const bytes = await readObject(store, key);
  return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as unknown) : null;
}

function readyClips(test: AnyTest, clips: TestClips): Map<string, string> {
  const ready = new Map<string, string>();
  for (const { clip, text } of testClips(test)) {
    const row = clips[clip];
    if (row && row.text === text && row.key.startsWith(`tests/${test.id}/`)) ready.set(clip, row.key);
  }
  return ready;
}

export function createListeningTestRoutes(deps: { store: AudioObjectStore | null }) {
  const app = new Hono();

  const load = async (id: string) => {
    if (!deps.store || !(LISTENING_TEST_IDS as readonly string[]).includes(id)) return null;
    const raw = await readJson(deps.store, testFileKey(id));
    if (!raw) return null;
    const test = parseTest(raw);
    const clips = readyClips(test, parseTestClips(await readJson(deps.store, testClipsKey(id))));
    return { store: deps.store, test, clips };
  };

  app.get("/", async (c) => {
    const { store } = deps;
    const rows = await Promise.all(
      (store ? LISTENING_TEST_IDS : []).map(async (id): Promise<TestSummary | null> => {
        try {
          const raw = await readJson(store!, testFileKey(id));
          return raw ? summaryOf(parseTest(raw)) : null;
        } catch (error) {
          if (!(error instanceof ListeningTestError || error instanceof SyntaxError)) throw error;
          return { id, title: id, questions: 0, listening: 0, minutes: null, problem: true };
        }
      }),
    );
    return c.json({ tests: rows.filter((row) => row !== null) });
  });

  app.get("/:id", async (c) => {
    try {
      const found = await load(c.req.param("id"));
      if (!found) return c.json({ error: "test_not_ready" }, 404);
      const base = `/api/teacher/tests/${found.test.id}/audio`;
      const view: ListeningTestView = {
        test: found.test,
        audio: Object.fromEntries([...found.clips.keys()].map((clip) => [clip, `${base}/${clip}`])),
      };
      return c.json(view);
    } catch (error) {
      if (error instanceof ListeningTestError || error instanceof SyntaxError) {
        return c.json({ error: "test_invalid", message: error instanceof ListeningTestError ? error.message : null }, 422);
      }
      throw error;
    }
  });

  app.get("/:id/audio/:clip", async (c) => {
    const found = await load(c.req.param("id")).catch(() => null);
    const key = found?.clips.get(c.req.param("clip"));
    const bytes = found && key ? await readObject(found.store, key) : null;
    if (!key || !bytes?.length) return c.json({ error: "audio_not_ready" }, 404);
    return c.body(bytes.slice().buffer, 200, {
      "content-type": key.endsWith(".wav") ? "audio/wav" : "audio/mp4",
      "cache-control": "private, max-age=300",
    });
  });

  return app;
}
