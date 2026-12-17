// TTS 대리 호출. 키는 서버에만 있고, 화면은 이 서버의 /api/speak·/api/sample만 부른다.
// - 긴 부분(/api/speak): 응답 본문을 풀지 않고 그대로 흘려보낸다. 수 MB짜리 base64를 워커에서 풀면 CPU·메모리 한도에 걸린다.
// - 맛보기(/api/sample): 짧으므로 서버에서 WAV로 풀어 저장해 두고, 같은 조합은 다시 만들지 않는다.
import { decodeBase64, parseInteractionAudio, pcmToWav, toWav } from "../shared/audio.ts";
import type { Recipe } from "../shared/voices.ts";
import { buildInteractionBody, SAMPLE_VERSION, TTS_MODEL, voiceFor } from "./voice-style.ts";

export const INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";

export type TtsFailure = {
  ok: false;
  /** busy: 잠깐 몰림, daily_limit: 오늘 만들 수 있는 양 끝, failed: 그 밖 */
  error: "busy" | "daily_limit" | "failed" | "not_configured";
  status: 429 | 502 | 503;
};

export type TtsCaller = (text: string, recipe: Recipe, signal?: AbortSignal) => Promise<{ ok: true; response: Response } | TtsFailure>;

export function createTtsCaller(apiKey: string | null, fetcher: typeof fetch = fetch): TtsCaller {
  return async (text, recipe, signal) => {
    if (!apiKey) return { ok: false, error: "not_configured", status: 503 };
    let response: Response;
    try {
      response = await fetcher(INTERACTIONS_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(buildInteractionBody(text, recipe)),
        signal,
      });
    } catch {
      return { ok: false, error: "failed", status: 502 };
    }
    if (response.status === 429) {
      const detail = await response.text().catch(() => "");
      return /per day|daily/i.test(detail) ? { ok: false, error: "daily_limit", status: 503 } : { ok: false, error: "busy", status: 429 };
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return { ok: false, error: "failed", status: 502 };
    }
    return { ok: true, response };
  };
}

/** 응답 JSON에서 WAV를 꺼낸다(맛보기용, 짧은 소리만). */
export async function wavFromResponse(response: Response): Promise<Uint8Array | null> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return null;
  }
  const audio = parseInteractionAudio(payload);
  if (!audio) return null;
  try {
    return toWav(decodeBase64(audio.base64), audio.mime);
  } catch {
    return null;
  }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** 맛보기 캐시 열쇠. 모델·목소리·지시문·문장이 같으면 같은 소리다. */
export async function sampleKey(text: string, recipe: Recipe): Promise<string> {
  const { voice, style } = voiceFor(recipe);
  return `samples/v${SAMPLE_VERSION}/${await sha256Hex([TTS_MODEL, voice, style, text].join("\u0000"))}.wav`;
}

export type SampleStore = {
  get(key: string): Promise<{ body: ReadableStream | Uint8Array; size?: number } | null>;
  put(key: string, bytes: Uint8Array): Promise<void>;
};

export function createMemorySampleStore(limit = 200): SampleStore {
  const rows = new Map<string, Uint8Array>();
  return {
    async get(key) {
      const bytes = rows.get(key);
      return bytes ? { body: bytes, size: bytes.length } : null;
    },
    async put(key, bytes) {
      rows.set(key, bytes);
      if (rows.size > limit) rows.delete(rows.keys().next().value!);
    },
  };
}

/**
 * 개발용 가짜 TTS. 키 없이 화면 흐름을 시험할 때만 쓴다(운영 워커는 쓰지 않는다).
 * 글자 수에 비례하는 길이(실제보다 10배 짧게)의 낮은 소리를 Interactions 응답 모양으로 돌려준다.
 */
export function createFakeTtsCaller(options: { delayMs?: number; failText?: string } = {}): TtsCaller {
  return async (text, recipe, signal) => {
    await new Promise((resolve) => setTimeout(resolve, options.delayMs ?? 700));
    if (signal?.aborted) return { ok: false, error: "failed", status: 502 };
    if (options.failText && text.includes(options.failText)) return { ok: false, error: "failed", status: 502 };
    const rate = 24000;
    const seconds = Math.max(1.5, Math.min(60, text.replace(/\s/g, "").length / 53));
    const samples = Math.floor(seconds * rate);
    const pcm = new Uint8Array(samples * 2);
    const view = new DataView(pcm.buffer);
    const pitch = 150 + recipe.g * -40 + recipe.adj[0] * 15;
    for (let index = 0; index < samples; index += 1) {
      const t = index / rate;
      const syllable = Math.sin(Math.PI * ((t * 4) % 1)) ** 2;
      view.setInt16(index * 2, Math.round(Math.sin(2 * Math.PI * pitch * t) * 5000 * syllable), true);
    }
    const wav = pcmToWav(pcm, rate);
    let binary = "";
    for (let index = 0; index < wav.length; index += 1) binary += String.fromCharCode(wav[index]!);
    const payload = { status: "completed", steps: [{ type: "model_output", content: [{ type: "audio", mime_type: "audio/wav", data: btoa(binary) }] }] };
    return { ok: true, response: Response.json(payload) };
  };
}
