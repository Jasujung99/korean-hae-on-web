// 맛보기 재생. 글 넣기의 목소리 카드와 목소리 고르기가 하나를 함께 쓴다.
// 새로 만들면 오늘 횟수가 빠지므로, 만들기는 '만들어 듣기'(make)를 눌렀을 때만 한다. 나머지는 만들어 둔 소리만 튼다.
// 받은 맛보기는 이 페이지 메모리에만 둔다(조합+문장마다 한 번 받기). 서버도 맛보기 문장 소리는 저장해 두고 다시 만들지 않는다.
import { recipeKey, type Recipe } from "../shared/voices.ts";
import { api, ApiError, type ApiErrorCode, type Left } from "./api.ts";
import { silence } from "./player/engine.ts";

export type SampleSnapshot = {
  /** 지금 다루는 맛보기 열쇠 */
  key: string | null;
  busy: boolean;
  /** 받는 중인 것이 새로 만드는 소리인가 */
  making: boolean;
  /** 아직 만들지 않은 소리라 들려줄 것이 없다 */
  missing: boolean;
  playing: boolean;
  error: ApiErrorCode | null;
  position: number;
  duration: number;
};

export function sampleKeyOf(recipe: Recipe, text: string | null): string {
  return `${recipeKey(recipe)}\u0000${text ?? ""}`;
}

/** 페이지 메모리에 둘 맛보기 수. 넘으면 오래된 것부터 버린다. */
const KEEP_SAMPLES = 12;

export class SamplePlayer {
  private audio: HTMLAudioElement | null = null;
  private urls = new Map<string, string>();
  private controller: AbortController | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private snapshot: SampleSnapshot = { key: null, busy: false, making: false, missing: false, playing: false, error: null, position: 0, duration: 0 };

  constructor(private onLeft?: (left: Left, code?: ApiErrorCode) => void) {}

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

  /** 만들어 둔 소리를 처음부터 튼다. 없으면 missing으로 알린다. 사용자 동작 안에서 부른다. */
  play(recipe: Recipe, text: string | null) {
    return this.start(recipe, text, false);
  }

  /** 없으면 새로 만들어 튼다(횟수를 쓴다). 사용자가 '만들어 듣기'를 눌렀을 때만 부른다. */
  make(recipe: Recipe, text: string | null) {
    return this.start(recipe, text, true);
  }

  private async start(recipe: Recipe, text: string | null, make: boolean) {
    this.cancelTimer();
    const key = sampleKeyOf(recipe, text);
    const audio = this.element();
    this.controller?.abort();
    audio.pause();
    const cached = this.urls.get(key);
    if (cached) {
      this.set({ key, busy: false, making: false, missing: false, error: null, position: 0 });
      audio.src = cached;
      audio.play().catch(() => this.set({ playing: false }));
      return;
    }
    // 내 글로 만든 소리는 서버에 두지 않으므로 찾아볼 것도 없다.
    if (!make && text !== null) {
      this.setMissing(key);
      return;
    }
    // iOS: 받는 동안 사용자 동작이 끊기므로, 미리 빈 재생으로 이 요소를 깨워 둔다.
    if (!this.snapshot.playing) {
      audio.src = silence();
      audio.play().catch(() => {});
    }
    const controller = new AbortController();
    this.controller = controller;
    this.set({ key, busy: true, making: make, missing: false, playing: false, error: null, position: 0, duration: 0 });
    try {
      let blob: Blob | null;
      if (make) {
        const made = await api.sample(recipe, text, controller.signal);
        if (made.left) this.onLeft?.(made.left);
        blob = made.blob;
      } else {
        blob = await api.storedSample(recipe, controller.signal);
      }
      if (!blob) {
        if (controller.signal.aborted) return;
        audio.pause();
        this.setMissing(key);
        return;
      }
      const url = URL.createObjectURL(blob);
      this.remember(key, url);
      if (controller.signal.aborted) return;
      this.set({ busy: false, making: false });
      audio.src = url;
      audio.play().catch(() => this.set({ playing: false }));
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error instanceof ApiError && error.left) this.onLeft?.(error.left, error.code);
      this.set({ busy: false, making: false, playing: false, error: error instanceof ApiError ? error.code : "failed" });
    }
  }

  /**
   * 단추를 연달아 누를 때: 소리 요소는 지금(사용자 동작 안) 깨우고, 찾기는 잠깐 기다려 마지막 조합만 찾는다.
   * 이미 받은 조합은 바로 튼다. 새로 만들지는 않는다.
   */
  playSoon(recipe: Recipe, text: string | null, delayMs = 450) {
    const key = sampleKeyOf(recipe, text);
    if (this.urls.has(key)) {
      void this.play(recipe, text);
      return;
    }
    this.cancelTimer();
    this.controller?.abort();
    const audio = this.element();
    audio.pause();
    audio.src = silence();
    audio.play().catch(() => {});
    this.set({ key, busy: true, making: false, missing: false, playing: false, error: null, position: 0, duration: 0 });
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.play(recipe, text);
    }, delayMs);
  }

  private setMissing(key: string) {
    this.set({ key, busy: false, making: false, missing: true, playing: false, error: null, position: 0, duration: 0 });
  }

  private cancelTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private remember(key: string, url: string) {
    this.urls.delete(key);
    this.urls.set(key, url);
    while (this.urls.size > KEEP_SAMPLES) {
      const [oldest, oldUrl] = this.urls.entries().next().value!;
      if (oldest === this.snapshot.key) break;
      URL.revokeObjectURL(oldUrl);
      this.urls.delete(oldest);
    }
  }

  /** 같은 맛보기면 멈춤/이어 듣기, 다르면 만들어 둔 소리 틀기 */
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
    this.cancelTimer();
    this.controller?.abort();
    this.audio?.pause();
    this.set({ busy: false, making: false, playing: false });
  }
}
