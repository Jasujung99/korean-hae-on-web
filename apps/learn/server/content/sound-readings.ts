// 실제 발음(content/sound-reading.ts)을 표에서 읽고 저장한다. 화면 API와 PC 생성 도구가 같이 쓴다.
import { READING_HINT, parseReading, type SoundReadings } from "../../content/sound-reading.ts";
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

/** 적은 발음을 다듬어 저장한다. 비우거나 글자와 똑같이 적으면 줄을 지워 글자 그대로 읽는다. */
export async function storeSoundReading(
  repo: ContentRepo,
  input: { audioBase: string; word: string; raw: unknown; updatedBy: string },
): Promise<ReadingResult<{ changed: boolean }>> {
  const parsed = parseReading(input.raw, input.word);
  if (!parsed.ok) return { ok: false, status: 400, error: "invalid_reading", message: READING_HINT };
  const { reading } = parsed;
  const saved = await loadSoundReadings(repo);
  if (!saved) {
    return { ok: false, status: 503, error: "readings_not_ready", message: "실제 발음을 저장할 곳이 아직 준비되지 않았어요." };
  }
  if (reading === (saved.get(input.audioBase) ?? null)) return { ok: true, reading, changed: false };
  if (reading) await repo.saveSoundReading({ audioBase: input.audioBase, word: input.word, reading, updatedBy: input.updatedBy });
  else await repo.deleteSoundReading(input.audioBase);
  return { ok: true, reading, changed: true };
}
