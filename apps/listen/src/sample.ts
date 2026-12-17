// 맛보기 재생. 글 넣기의 목소리 카드와 목소리 고르기가 하나를 함께 쓴다.
// 받은 맛보기는 이 페이지 메모리에만 둔다(조합+문장마다 한 번 받기). 서버도 맛보기 문장 소리는 저장해 두고 다시 만들지 않는다.
import { recipeKey, type Recipe } from "../shared/voices.ts";
import { api, ApiError, type ApiErrorCode } from "./api.ts";
import { silence } from "./player/engine.ts";

export type SampleSnapshot = {
  /** 지금 다루는 맛보기 열쇠 */
  key: string | null;
  busy: boolean;
  playing: boolean;
  error: ApiErrorCode | null;
  position: number;
  duration: number;
};

export function sampleKeyOf(recipe: Recipe, text: string | null): string {
  return `${recipeKey(recipe)}\u0000${text ?? ""}`;
}

export class SamplePlayer {
  private audio: HTMLAudioElement | null = null;
  private urls = new Map<string, string>();
  private controller: AbortController | null = null;
  private listeners = new Set<() => void>();
  private snapshot: SampleSnapshot = { key: null, busy: false, playing: false, error: null, position: 0, duration: 0 };

  constructor(private onRemaining?: (remaining: number) => void) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  private set(patch: Partial<SampleSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  private element(): HTMLAudioElement {
    if (this.audio) return this.audio;
    const audio = new Audio();
    audio.addEventListener("play", () => this.set({ playing: true }));
    audio.addEventListener("pause", () => this.set({ playing: false }));
    audio.addEventListener("ended", () => this.set({ playing: false, position: 0 }));
    audio.addEventListener("timeupdate", () => this.set({ position: audio.currentTime }));
    audio.addEventListener("loadedmetadata", () => this.set({ duration: Number.isFinite(audio.duration) ? audio.duration : 0 }));
    this.audio = audio;
    return audio;
  }

  has(recipe: Recipe, text: string | null): boolean {
    return this.urls.has(sampleKeyOf(recipe, text));
  }

  /** 받아서(없으면) 처음부터 튼다. 사용자 동작 안에서 부른다. */
  async play(recipe: Recipe, text: string | null) {
    const key = sampleKeyOf(recipe, text);
    const audio = this.element();
    this.controller?.abort();
    audio.pause();
    const cached = this.urls.get(key);
    if (cached) {
      this.set({ key, busy: false, error: null, position: 0 });
      audio.src = cached;
      audio.play().catch(() => this.set({ playing: false }));
      return;
    }
    // iOS: 받는 동안 사용자 동작이 끊기므로, 미리 빈 재생으로 이 요소를 깨워 둔다.
    if (!this.snapshot.playing) {
      audio.src = silence();
      audio.play().catch(() => {});
    }
    const controller = new AbortController();
    this.controller = controller;
    this.set({ key, busy: true, playing: false, error: null, position: 0, duration: 0 });
    try {
      const { blob, remaining } = await api.sample(recipe, text, controller.signal);
      if (remaining !== null) this.onRemaining?.(remaining);
      const url = URL.createObjectURL(blob);
      this.urls.set(key, url);
      if (controller.signal.aborted) return;
      this.set({ busy: false });
      audio.src = url;
      audio.play().catch(() => this.set({ playing: false }));
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.code === "monthly_limit" && error.remaining !== null) this.onRemaining?.(error.remaining);
      this.set({ busy: false, playing: false, error: error instanceof ApiError ? error.code : "failed" });
    }
  }

  /** 같은 맛보기면 멈춤/이어 듣기, 다르면 새로 틀기 */
  toggle(recipe: Recipe, text: string | null) {
    const key = sampleKeyOf(recipe, text);
    if (this.snapshot.key === key && !this.snapshot.busy && this.audio && this.urls.has(key)) {
      if (this.snapshot.playing) this.audio.pause();
      else this.audio.play().catch(() => {});
      return;
    }
    void this.play(recipe, text);
  }

  stop() {
    this.controller?.abort();
    this.audio?.pause();
    this.set({ busy: false, playing: false });
  }
}
