// 듣기 API 호출. 같은 origin의 /api/* 만 부른다. 키·외부 주소는 화면에 없다.
// 이 기기 연결은 서버가 HttpOnly 쿠키로 정한다. 화면은 쿠키를 읽거나 따로 저장하지 않는다.
import { decodeBase64, parseInteractionAudio, parseWav, toWav } from "../shared/audio.ts";
import type { Recipe, SavedVoice } from "../shared/voices.ts";
import { analyzePcm, softenPcm } from "./player/breath.ts";

export type MeView = {
  label: string;
  limit: number;
  used: number;
  remaining: number;
  resetsOn: string;
  voices: SavedVoice[];
};

/** 화면이 구분해서 보여 주는 실패 */
export type ApiErrorCode =
  | "not_connected"
  | "invite_unavailable"
  | "monthly_limit"
  | "busy"
  | "daily_limit"
  | "too_many_voices"
  | "failed";

export class ApiError extends Error {
  constructor(
    public code: ApiErrorCode,
    public status: number,
    public remaining: number | null = null,
  ) {
    super(`listen api ${status} ${code}`);
  }
}

const KNOWN: ApiErrorCode[] = ["not_connected", "invite_unavailable", "monthly_limit", "busy", "daily_limit", "too_many_voices"];

async function fail(response: Response): Promise<never> {
  let code: ApiErrorCode = "failed";
  let remaining: number | null = null;
  try {
    const body = (await response.json()) as { error?: string; remaining?: number };
    if (body.error && (KNOWN as string[]).includes(body.error)) code = body.error as ApiErrorCode;
    if (typeof body.remaining === "number") remaining = body.remaining;
  } catch {
    // 본문이 없으면 상태 코드로만 판단한다.
  }
  if (response.status === 401) code = "not_connected";
  throw new ApiError(code, response.status, remaining);
}

async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      credentials: "same-origin",
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError("failed", 0);
  }
  if (!response.ok) return fail(response);
  return response;
}

function remainingOf(response: Response): number | null {
  const value = response.headers.get("x-listen-remaining");
  return value === null ? null : Number(value);
}

export const api = {
  async claim(token: string): Promise<MeView> {
    return (await (await post("/api/claim", { token })).json()) as MeView;
  },
  async me(): Promise<MeView> {
    const response = await fetch("/api/me", { headers: { accept: "application/json" }, credentials: "same-origin" });
    if (!response.ok) return fail(response);
    return (await response.json()) as MeView;
  },
  async saveVoice(name: string, recipe: Recipe): Promise<SavedVoice> {
    return ((await (await post("/api/voices", { name, recipe })).json()) as { voice: SavedVoice }).voice;
  },
  async deleteVoice(id: string): Promise<void> {
    await post(`/api/voices/${encodeURIComponent(id)}/delete`, {});
  },
  /** 맛보기 WAV. text가 없으면 정해 둔 맛보기 문장. */
  async sample(recipe: Recipe, text: string | null, signal?: AbortSignal): Promise<{ blob: Blob; remaining: number | null }> {
    const response = await post("/api/sample", text ? { recipe, text } : { recipe }, signal);
    return { blob: await response.blob(), remaining: remainingOf(response) };
  },
  /** 한 부분을 만들어 WAV로 돌려준다. 숨소리는 '보통'으로 낮춘다. */
  async speak(recipe: Recipe, text: string, signal?: AbortSignal): Promise<{ blob: Blob; seconds: number | null; remaining: number | null }> {
    const response = await post("/api/speak", { recipe, text }, signal);
    const remaining = remainingOf(response);
    let payload: unknown;
    try {
      payload = await response.json();
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new ApiError("failed", 200);
    }
    const audio = parseInteractionAudio(payload);
    payload = null;
    if (!audio) throw new ApiError("failed", 200);
    const wav = toWav(decodeBase64(audio.base64), audio.mime);
    if (!wav) throw new ApiError("failed", 200);
    const info = parseWav(wav);
    if (info) {
      try {
        const pcm = new Int16Array(wav.buffer, wav.byteOffset + info.offset, info.samples);
        const analysis = await analyzePcm(pcm, info.sampleRate, yieldNow);
        if (analysis) softenPcm(pcm, info.sampleRate, analysis);
      } catch {
        // 숨소리 낮추기는 덤이다. 실패해도 원래 소리를 들려준다.
      }
    }
    return {
      blob: new Blob([wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }),
      seconds: info ? info.samples / info.sampleRate : null,
      remaining,
    };
  },
};

/** 뒤쪽 탭에서도 느려지지 않게 잠깐 쉬어 간다(setTimeout은 뒤쪽 탭에서 크게 늦어진다). */
function yieldNow(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(0);
  });
}
