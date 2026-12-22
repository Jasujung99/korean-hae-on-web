// 듣기 API 호출. 같은 origin의 /api/* 만 부른다. 키·외부 주소는 화면에 없다.
// 이 기기 연결은 서버가 HttpOnly 쿠키로 정한다. 화면은 쿠키를 읽거나 따로 저장하지 않는다.
import { decodeBase64, parseInteractionAudio, parseWav, toWav } from "../shared/audio.ts";
import type { Recipe, SavedVoice } from "../shared/voices.ts";
import type { WorkDetail, WorkSummary } from "../shared/works.ts";
import { analyzePcm, softenPcm } from "./player/breath.ts";

export type MeView = {
  label: string;
  limit: number;
  used: number;
  remaining: number;
  /** 하루 몫(만들 수 있는 횟수)과 오늘 남은 횟수 */
  dailyLimit: number;
  remainingToday: number;
  /** 선생님이 몫을 0으로 두어 새로 만들 수 없다 */
  paused: boolean;
  resetsOn: string;
  voices: SavedVoice[];
};

/** 이번 달 남은 글자와 오늘 남은 횟수 */
export type Left = { month: number; today: number };

/** 화면이 구분해서 보여 주는 실패 */
export type ApiErrorCode =
  | "not_connected"
  | "invite_unavailable"
  | "monthly_limit"
  | "busy"
  | "daily_limit"
  | "monthly_total"
  | "daily_total"
  | "paused"
  | "too_many_voices"
  /** 작업 내역에서 지운 글(다른 기기에서도) */
  | "work_gone"
  | "too_many_works"
  | "failed";

export class ApiError extends Error {
  constructor(
    public code: ApiErrorCode,
    public status: number,
    public left: Left | null = null,
  ) {
    super(`listen api ${status} ${code}`);
  }
}

const KNOWN: ApiErrorCode[] = ["not_connected", "invite_unavailable", "monthly_limit", "busy", "daily_limit", "monthly_total", "daily_total", "paused", "too_many_voices", "work_gone", "too_many_works"];

async function fail(response: Response): Promise<never> {
  let code: ApiErrorCode = "failed";
  let left: Left | null = null;
  try {
    const body = (await response.json()) as { error?: string; remaining?: number; remainingToday?: number };
    if (body.error && (KNOWN as string[]).includes(body.error)) code = body.error as ApiErrorCode;
    if (typeof body.remaining === "number" && typeof body.remainingToday === "number") left = { month: body.remaining, today: body.remainingToday };
  } catch {
    // 본문이 없으면 상태 코드로만 판단한다.
  }
  if (response.status === 401) code = "not_connected";
  throw new ApiError(code, response.status, left);
}

async function post(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  return send(path, { "content-type": "application/json" }, JSON.stringify(body), signal);
}

async function send(path: string, headers: Record<string, string>, body: BodyInit, signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: "POST",
      headers,
      body,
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

function leftOf(response: Response): Left | null {
  const month = response.headers.get("x-listen-remaining");
  const today = response.headers.get("x-listen-remaining-today");
  return month === null || today === null ? null : { month: Number(month), today: Number(today) };
}

async function get(path: string): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, { credentials: "same-origin" });
  } catch {
    throw new ApiError("failed", 0);
  }
  if (!response.ok) return fail(response);
  return response;
}

const workUrl = (id: string) => `/api/works/${encodeURIComponent(id)}`;
/** 받는 파일 주소. 만든 부분을 이은 MP3 하나와, 넣은 글 TXT */
export const soundUrl = (id: string) => `${workUrl(id)}/sound`;
export const textUrl = (id: string) => `${workUrl(id)}/text`;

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
  async sample(recipe: Recipe, text: string | null, signal?: AbortSignal): Promise<{ blob: Blob; left: Left | null }> {
    const response = await post("/api/sample", text ? { recipe, text } : { recipe }, signal);
    return { blob: await response.blob(), left: leftOf(response) };
  },
  /** 만들어 둔 맛보기 문장 소리. 없으면 null(새로 만들지 않아 횟수를 쓰지 않는다) */
  async storedSample(recipe: Recipe, signal?: AbortSignal): Promise<Blob | null> {
    const response = await post("/api/sample", { recipe, stored: true }, signal);
    return response.status === 204 ? null : response.blob();
  },
  /** 글을 작업 내역에 저장하고 번호를 받는다. */
  async createWork(text: string, recipe: Recipe): Promise<string> {
    return ((await (await post("/api/works", { text, recipe })).json()) as { work: { id: string } }).work.id;
  },
  async works(): Promise<WorkSummary[]> {
    return ((await (await get("/api/works")).json()) as { works: WorkSummary[] }).works;
  },
  async work(id: string): Promise<WorkDetail> {
    return ((await (await get(workUrl(id))).json()) as { work: WorkDetail }).work;
  },
  async deleteWork(id: string): Promise<void> {
    await post(`${workUrl(id)}/delete`, {});
  },
  /** 보관한 한 부분(MP3) */
  async part(id: string, index: number): Promise<Blob> {
    return (await get(`${workUrl(id)}/parts/${index}`)).blob();
  },
  /** 만든 소리를 보관한다. ticket은 그 부분을 만들 때 받은 표 */
  async keepPart(id: string, index: number, mp3: Uint8Array, ticket: string): Promise<void> {
    await send(`${workUrl(id)}/parts/${index}`, { "content-type": "audio/mpeg", "x-listen-ticket": ticket }, mp3 as Uint8Array<ArrayBuffer>);
  },
  /** 저장한 글의 한 부분을 만들어 WAV로 돌려준다. 숨소리는 '보통'으로 낮춘다. */
  async speak(id: string, index: number, recipe: Recipe): Promise<{ wav: Uint8Array; seconds: number | null; left: Left | null; ticket: string | null }> {
    const response = await post("/api/speak", { work: id, index, recipe });
    const left = leftOf(response);
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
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
      wav,
      seconds: info ? info.samples / info.sampleRate : null,
      left,
      ticket: response.headers.get("x-listen-ticket"),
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
