// 교사 듣기 시험 API (/api/teacher/tests/*). 앞단 teacher 미들웨어가 교사 인증을 확인한다.
// 문제·정답·음원은 음원 저장소의 tests/ 아래에서 읽는다(올리기: npm run test:audio -- <파일> --upload).
import { Hono } from "hono";
import {
  LISTENING_TEST_IDS,
  ListeningTestError,
  parseListeningTest,
  parseTestClips,
  testClipsKey,
  testFileKey,
  type ListeningTest,
  type TestClips,
} from "../../content/listening-test.ts";
import type { AudioObjectStore } from "./audio-store.ts";

export type ListeningTestView = {
  test: ListeningTest;
  /** 지금 문장으로 만든 음원이 있는 문장: clip → 재생 주소 */
  audio: Record<string, string>;
};

async function readObject(store: AudioObjectStore, key: string): Promise<Uint8Array | null> {
  return ((await store.get("r2", key)) ?? (await store.get("local", key)))?.bytes ?? null;
}

async function readJson(store: AudioObjectStore, key: string): Promise<unknown> {
  const bytes = await readObject(store, key);
  return bytes ? (JSON.parse(new TextDecoder().decode(bytes)) as unknown) : null;
}

function readyClips(test: ListeningTest, clips: TestClips): Map<string, string> {
  const ready = new Map<string, string>();
  for (const item of test.items) {
    for (const sentence of item.sentences) {
      const row = clips[sentence.clip];
      if (row && row.text === sentence.spoken && row.key.startsWith(`tests/${test.id}/`)) ready.set(sentence.clip, row.key);
    }
  }
  return ready;
}

export function createListeningTestRoutes(deps: { store: AudioObjectStore | null }) {
  const app = new Hono();

  const load = async (id: string) => {
    if (!deps.store || !(LISTENING_TEST_IDS as readonly string[]).includes(id)) return null;
    const raw = await readJson(deps.store, testFileKey(id));
    if (!raw) return null;
    const test = parseListeningTest(raw);
    const clips = readyClips(test, parseTestClips(await readJson(deps.store, testClipsKey(id))));
    return { store: deps.store, test, clips };
  };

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
