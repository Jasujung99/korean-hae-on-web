// 실제 발음(content/sound-reading.ts)을 표에서 읽고 저장한다. 화면 API와 PC 생성 도구가 같이 쓴다.
import { READING_HINT, SENTENCE_READING_HINT, parseReading, parseSentenceReading, type SoundReadings } from "../../content/sound-reading.ts";
import type { ContentRepo } from "./repo.ts";
import { isMissingContentTableError } from "./supabase-repo.ts";

/**
 * 저장한 실제 발음 전부. 표가 아직 없으면(마이그레이션 전) null이고 모두 글자 그대로 읽는다.
 * 다른 이유로 못 읽으면 오류를 그대로 올린다. 글자 그대로 만들어 하루 한도를 헛되이 쓰지 않게 하려는 것이다.
 */
export async function loadSoundReadings(repo: ContentRepo): Promise<SoundReadings | null> {
  try {
    return new Map((await repo.listSoundReadings()).map((row) => [row.audioBase, row.reading]));
  } catch (error) {
    if (isMissingContentTableError(error)) return null;
    throw error;
  }
}

export type ReadingResult<T> = ({ ok: true; reading: string | null } & T) | { ok: false; status: 400 | 503; error: string; message: string };

/** 음성을 만들기 직전에 이 음원의 실제 발음을 읽는다. 못 읽으면 만들지 않는다. */
export async function readingForGeneration(repo: ContentRepo, audioBase: string): Promise<ReadingResult<unknown>> {
  try {
    return { ok: true, reading: (await loadSoundReadings(repo))?.get(audioBase) ?? null };
  } catch {
    return {
      ok: false,
      status: 503,
      error: "reading_load_failed",
      message: "저장한 실제 발음을 불러오지 못해서 만들지 않았어요. 잠시 후 다시 시도해 주세요.",
    };
  }
}

export type ReadingInput = { audioBase: string; /** 글자(낱말이나 예문) */ word: string; raw: unknown; sentence?: boolean };

/** 적은 발음을 다듬어 저장한다. 비우거나 글자와 똑같이 적으면 줄을 지워 글자 그대로 읽는다. */
export async function storeSoundReading(
  repo: ContentRepo,
  input: ReadingInput & { updatedBy: string },
): Promise<ReadingResult<{ changed: boolean }>> {
  const stored = await storeSoundReadings(repo, [input], input.updatedBy);
  return stored.ok ? { ok: true, ...stored.results[0]! } : stored;
}

/** 여러 소리의 발음을 함께 저장한다. 하나라도 쓸 수 없으면 아무것도 저장하지 않는다. */
export async function storeSoundReadings(
  repo: ContentRepo,
  inputs: readonly ReadingInput[],
  updatedBy: string,
): Promise<{ ok: true; results: Array<{ reading: string | null; changed: boolean }> } | Extract<ReadingResult<unknown>, { ok: false }>> {
  const parsed: Array<string | null> = [];
  for (const { raw, word, sentence } of inputs) {
    const one = sentence ? parseSentenceReading(raw, word) : parseReading(raw, word);
    if (!one.ok) return { ok: false, status: 400, error: "invalid_reading", message: sentence ? SENTENCE_READING_HINT : READING_HINT };
    parsed.push(one.reading);
  }
  const saved = await loadSoundReadings(repo);
  if (!saved) {
    return { ok: false, status: 503, error: "readings_not_ready", message: "실제 발음을 저장할 곳이 아직 준비되지 않았어요." };
  }
  const results: Array<{ reading: string | null; changed: boolean }> = [];
  for (const [index, { audioBase, word }] of inputs.entries()) {
    const reading = parsed[index] ?? null;
    const changed = reading !== (saved.get(audioBase) ?? null);
    if (changed && reading) await repo.saveSoundReading({ audioBase, word, reading, updatedBy });
    else if (changed) await repo.deleteSoundReading(audioBase);
    results.push({ reading, changed });
  }
  return { ok: true, results };
}
