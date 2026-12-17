// 이어 듣기 엔진. 부분마다 소리를 만들고(지금 부분과 바로 다음 부분만), 하나의 <audio>로 차례로 튼다.
// - 소리는 메모리(Blob URL)에만 둔다. 같은 글·같은 목소리는 다시 만들지 않는다(ClipCache, 페이지를 닫으면 사라짐).
//   휴대폰 메모리를 지키려고 합이 CLIP_CACHE_BYTES를 넘으면 지금 부분에서 먼 것부터 버린다(다시 들으면 다시 만든다).
// - 목소리를 바꾸면 지금 듣는 부분 다음부터 새 목소리로 만든다. 지금 부분을 아직 못 들었으면 지금 부분부터.
// - 잠금 화면 단추(Media Session)로 멈추고 넘길 수 있다.
import { pcmToWav } from "../../shared/audio.ts";
import type { Part } from "../../shared/text.ts";
import { CHARS_PER_MINUTE } from "../../shared/text.ts";
import { recipeKey, type Recipe } from "../../shared/voices.ts";
import { ApiError, type ApiErrorCode } from "../api.ts";

export type PartStatus = "idle" | "making" | "ready" | "failed";
export type PartState = { status: PartStatus; error?: ApiErrorCode; seconds?: number | null };

export type Clip = { url: string; seconds: number | null; bytes: number };

/** 만든 소리를 메모리에 둘 상한(약 25분 분량) */
export const CLIP_CACHE_BYTES = 72 * 1024 * 1024;

/** 캐시를 모두 비운다(새 글을 들을 때). */
export function clearClips(cache: ClipCache) {
  for (const clip of cache.values()) URL.revokeObjectURL(clip.url);
  cache.clear();
}
export type ClipCache = Map<string, Clip>;

export type PlayerSnapshot = {
  current: number;
  /** 듣고 싶은 상태(누른 단추 기준). 소리가 아직 없으면 waiting이 함께 참이다. */
  playing: boolean;
  waiting: boolean;
  finished: boolean;
  /** 지금 부분 안에서의 위치(초) */
  position: number;
  speed: number;
  states: PartState[];
};

export type Speak = (recipe: Recipe, text: string, signal: AbortSignal) => Promise<{ blob: Blob; seconds: number | null; remaining: number | null }>;

let silentUrl: string | null = null;
export function silence(): string {
  silentUrl ??= URL.createObjectURL(new Blob([pcmToWav(new Uint8Array(4800), 24000) as Uint8Array<ArrayBuffer>], { type: "audio/wav" }));
  return silentUrl;
}

/** 아직 만들지 않은 부분의 길이 어림(초) */
export function estimateSeconds(part: Part): number {
  return (part.chars / CHARS_PER_MINUTE) * 60;
}

export class ListenPlayer {
  private snapshot: PlayerSnapshot;
  private listeners = new Set<() => void>();
  private controllers = new Map<number, AbortController>();
  private recipes: Recipe[];
  private audio: HTMLAudioElement;
  /** <audio>에 올라간 부분. 무음(잠금 풀기)일 때는 -1 */
  private loaded = -1;
  private switching = false;
  private unlocked = false;
  private attached = false;

  constructor(
    private parts: Part[],
    recipe: Recipe,
    private deps: {
      cache: ClipCache;
      speak: Speak;
      onRemaining?: (remaining: number) => void;
      /** 링크가 끊겼을 때(새 링크·끊기) */
      onLost?: () => void;
      title?: () => string;
      audio?: HTMLAudioElement;
    },
  ) {
    this.recipes = parts.map(() => recipe);
    this.audio = deps.audio ?? new Audio();
    this.audio.preload = "auto";
    this.snapshot = {
      current: 0,
      playing: false,
      waiting: false,
      finished: false,
      position: 0,
      speed: 1,
      states: parts.map((part) => (deps.cache.has(this.keyFor(part, recipe)) ? { status: "ready", seconds: deps.cache.get(this.keyFor(part, recipe))!.seconds } : { status: "idle" })),
    };
  }

  // ── 바깥(React)과 잇기 ─────────────────────────────

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  private set(patch: Partial<PlayerSnapshot>) {
    const next = { ...this.snapshot, ...patch };
    const state = next.states[next.current];
    next.waiting = next.playing && !next.finished && (!state || state.status === "idle" || state.status === "making");
    this.snapshot = next;
    for (const listener of this.listeners) listener();
  }

  private setState(index: number, state: PartState) {
    const states = this.snapshot.states.slice();
    states[index] = state;
    this.set({ states });
  }

  attach() {
    if (this.attached) return;
    this.attached = true;
    this.audio.addEventListener("ended", this.onEnded);
    this.audio.addEventListener("timeupdate", this.onTime);
    this.audio.addEventListener("pause", this.onPause);
    this.audio.addEventListener("play", this.onPlay);
    this.mediaSession(true);
  }

  /** 화면을 떠날 때. 소리를 멈추고, 만들던 요청을 거둔다. 만든 소리는 ClipCache에 남는다. */
  detach() {
    if (!this.attached) return;
    this.attached = false;
    this.audio.pause();
    this.audio.removeEventListener("ended", this.onEnded);
    this.audio.removeEventListener("timeupdate", this.onTime);
    this.audio.removeEventListener("pause", this.onPause);
    this.audio.removeEventListener("play", this.onPlay);
    for (const [index, controller] of this.controllers) {
      controller.abort();
      this.setState(index, { status: "idle" });
    }
    this.controllers.clear();
    this.mediaSession(false);
    this.set({ playing: false });
  }

  // ── 단추 ───────────────────────────────────────

  /** '듣기'를 누른 순간(사용자 동작 안)에 부른다. */
  start() {
    this.unlock();
    this.set({ playing: true, finished: false });
    this.goto(0);
  }

  /** 맛보기를 들을 때처럼, 바깥에서 멈출 때 */
  pause() {
    if (!this.snapshot.playing) return;
    this.set({ playing: false });
    this.audio.pause();
  }

  toggle() {
    if (this.snapshot.playing) {
      this.set({ playing: false });
      this.audio.pause();
      return;
    }
    this.unlock();
    if (this.snapshot.finished) {
      this.set({ playing: true, finished: false });
      this.goto(0);
      return;
    }
    this.set({ playing: true });
    if (this.loaded === this.snapshot.current) this.playAudio();
    else this.goto(this.snapshot.current, this.snapshot.position);
  }

  /** 글을 눌러 그 부분부터 */
  tap(index: number) {
    this.unlock();
    this.set({ playing: true, finished: false });
    this.goto(index);
  }

  next() {
    if (this.snapshot.current < this.parts.length - 1) this.goto(this.snapshot.current + 1);
  }

  /** 3초 넘게 들었으면 이 부분 처음으로, 아니면 앞부분으로 */
  previous() {
    if (this.loaded === this.snapshot.current && this.audio.currentTime > 3) {
      this.audio.currentTime = 0;
      this.set({ position: 0 });
      return;
    }
    if (this.snapshot.current > 0) this.goto(this.snapshot.current - 1);
    else if (this.loaded === 0) this.audio.currentTime = 0;
  }

  seek(delta: number) {
    if (this.loaded !== this.snapshot.current) return;
    const duration = Number.isFinite(this.audio.duration) ? this.audio.duration : 0;
    const target = this.audio.currentTime + delta;
    if (delta > 0 && duration > 0 && target >= duration - 0.5) {
      if (this.snapshot.current < this.parts.length - 1) this.goto(this.snapshot.current + 1);
      return;
    }
    this.audio.currentTime = Math.max(0, target);
    this.set({ position: this.audio.currentTime });
  }

  setSpeed(speed: number) {
    this.audio.defaultPlaybackRate = speed;
    this.audio.playbackRate = speed;
    this.set({ speed });
  }

  retry(index: number) {
    this.setState(index, { status: "idle" });
    if (index === this.snapshot.current) this.set({ playing: true });
    this.make(index);
  }

  /** 만들지 못한 부분을 건너뛴다 */
  skip(index: number) {
    if (index < this.parts.length - 1) {
      this.set({ playing: true });
      this.goto(index + 1);
    } else {
      this.set({ playing: false, finished: true });
    }
  }

  /** 목소리 바꾸기: 지금 부분 다음부터(지금 부분을 아직 못 들었으면 지금 부분부터) 새 목소리 */
  setRecipe(recipe: Recipe) {
    const { current, states } = this.snapshot;
    const from = states[current]?.status === "ready" && this.loaded === current ? current + 1 : current;
    for (let index = from; index < this.parts.length; index += 1) {
      if (recipeKey(this.recipes[index]!) === recipeKey(recipe)) continue;
      this.recipes[index] = recipe;
      this.controllers.get(index)?.abort();
      this.controllers.delete(index);
      const hit = this.deps.cache.get(this.key(index));
      this.setState(index, hit ? { status: "ready", seconds: hit.seconds } : { status: "idle" });
    }
    if (from === current && this.snapshot.playing) this.goto(current);
    else this.prefetch();
  }

  // ── 안쪽 ───────────────────────────────────────

  private keyFor(part: Part, recipe: Recipe) {
    return `${recipeKey(recipe)}\u0000${part.text}`;
  }

  private key(index: number) {
    return this.keyFor(this.parts[index]!, this.recipes[index]!);
  }

  /** iOS Safari: 사용자 동작 안에서 한 번 재생해 두어야, 나중에 만든 소리를 단추 없이 이어 틀 수 있다. */
  private unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    if (this.loaded >= 0) return;
    this.switching = true;
    this.audio.src = silence();
    this.audio.play().catch(() => {
      // 막혔으면 다음 단추를 누를 때 다시 깨운다.
      this.unlocked = false;
    });
  }

  private goto(index: number, offset = 0) {
    const target = Math.max(0, Math.min(this.parts.length - 1, index));
    // 지금·다음 부분이 아닌 곳에서 만들던 요청은 거둔다(한도를 아끼려고).
    for (const [other, controller] of this.controllers) {
      if (other !== target && other !== target + 1) {
        controller.abort();
        this.controllers.delete(other);
        this.setState(other, { status: "idle" });
      }
    }
    if (this.loaded !== target) {
      this.switching = true;
      this.audio.pause();
    }
    this.set({ current: target, position: offset, finished: false });
    this.updateMetadata();
    const state = this.snapshot.states[target];
    if (state?.status === "ready") {
      this.load(target, offset);
      this.prefetch();
    } else if (state?.status !== "failed") this.make(target);
  }

  private make(index: number) {
    if (index < 0 || index >= this.parts.length) return;
    const state = this.snapshot.states[index];
    if (state?.status === "making" || state?.status === "ready") return;
    const key = this.key(index);
    const hit = this.deps.cache.get(key);
    if (hit) {
      this.setState(index, { status: "ready", seconds: hit.seconds });
      this.afterReady(index);
      return;
    }
    const controller = new AbortController();
    this.controllers.set(index, controller);
    this.setState(index, { status: "making" });
    this.deps
      .speak(this.recipes[index]!, this.parts[index]!.text, controller.signal)
      .then((result) => {
        const url = URL.createObjectURL(result.blob);
        this.deps.cache.set(key, { url, seconds: result.seconds, bytes: result.blob.size });
        this.trimCache();
        if (result.remaining !== null) this.deps.onRemaining?.(result.remaining);
        if (controller.signal.aborted) return;
        this.controllers.delete(index);
        if (this.key(index) !== key) {
          this.setState(index, { status: "idle" });
          return;
        }
        this.setState(index, { status: "ready", seconds: result.seconds });
        this.afterReady(index);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        this.controllers.delete(index);
        const code = error instanceof ApiError ? error.code : "failed";
        if (code === "not_connected") {
          this.deps.onLost?.();
          return;
        }
        if (error instanceof ApiError && code === "monthly_limit" && error.remaining !== null) this.deps.onRemaining?.(error.remaining);
        this.setState(index, { status: "failed", error: code });
      });
  }

  private afterReady(index: number) {
    if (index === this.snapshot.current) {
      if (this.loaded !== index) this.load(index, this.snapshot.position);
      this.prefetch();
    }
  }

  /** 바로 다음 부분만 미리 만든다. 지금 부분이 준비된 뒤에만. */
  private prefetch() {
    const { current, states } = this.snapshot;
    if (states[current]?.status !== "ready") return;
    const next = current + 1;
    if (next < this.parts.length && states[next]?.status === "idle") this.make(next);
  }

  /** 메모리 상한을 넘으면 지금·앞뒤 부분이 아닌 소리를, 지금 부분에서 먼 것부터 버린다. */
  private trimCache() {
    const cache = this.deps.cache;
    let total = 0;
    for (const clip of cache.values()) total += clip.bytes;
    if (total <= CLIP_CACHE_BYTES) return;
    const { current } = this.snapshot;
    const keep = new Set<string>();
    for (const index of [current - 1, current, current + 1]) if (index >= 0 && index < this.parts.length) keep.add(this.key(index));
    const indexOf = new Map<string, number>();
    this.parts.forEach((_part, index) => indexOf.set(this.key(index), index));
    // 이 글에 없는 소리(바꾸기 전 목소리) → 지금 부분에서 먼 소리 순서
    const distance = (key: string) => (indexOf.has(key) ? Math.abs(indexOf.get(key)! - current) : 1e9);
    const order = [...cache.keys()]
      .filter((key) => !keep.has(key))
      .sort((a, b) => distance(b) - distance(a));
    for (const key of order) {
      if (total <= CLIP_CACHE_BYTES) break;
      const clip = cache.get(key)!;
      URL.revokeObjectURL(clip.url);
      cache.delete(key);
      total -= clip.bytes;
      const index = indexOf.get(key);
      if (index !== undefined && this.snapshot.states[index]?.status === "ready") this.setState(index, { status: "idle" });
    }
  }

  private load(index: number, offset: number) {
    const clip = this.deps.cache.get(this.key(index));
    if (!clip) {
      this.setState(index, { status: "idle" });
      this.make(index);
      return;
    }
    this.switching = true;
    this.loaded = index;
    this.audio.src = clip.url;
    this.audio.defaultPlaybackRate = this.snapshot.speed;
    this.audio.playbackRate = this.snapshot.speed;
    const begin = () => {
      if (offset > 0) this.audio.currentTime = offset;
      if (this.snapshot.playing) this.playAudio();
      else this.switching = false;
    };
    if (offset > 0) this.audio.addEventListener("loadedmetadata", begin, { once: true });
    else begin();
  }

  private playAudio() {
    this.switching = true;
    this.audio.playbackRate = this.snapshot.speed;
    this.audio
      .play()
      .then(() => {
        this.switching = false;
      })
      .catch(() => {
        this.switching = false;
        // 브라우저가 막으면(사용자 동작 없음) 멈춘 상태로 두고 재생 단추를 기다린다.
        if (this.audio.paused) this.set({ playing: false });
      });
  }

  private onEnded = () => {
    if (this.loaded < 0 || this.loaded !== this.snapshot.current) return;
    if (this.snapshot.current >= this.parts.length - 1) {
      this.set({ playing: false, finished: true, position: 0 });
      return;
    }
    this.goto(this.snapshot.current + 1);
  };

  private onTime = () => {
    if (this.loaded !== this.snapshot.current) return;
    this.set({ position: this.audio.currentTime });
  };

  /** 잠금 화면·이어폰 단추로 멈춘 경우 */
  private onPause = () => {
    if (this.switching || this.audio.ended || this.loaded !== this.snapshot.current) return;
    if (this.snapshot.playing) this.set({ playing: false });
  };

  private onPlay = () => {
    if (this.switching || this.loaded !== this.snapshot.current) return;
    if (!this.snapshot.playing) this.set({ playing: true });
  };

  private updateMetadata() {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || typeof MediaMetadata === "undefined") return;
    // 잠금 화면에는 글 내용을 띄우지 않는다(개인적인 글일 수 있다).
    navigator.mediaSession.metadata = new MediaMetadata({
      title: `${this.snapshot.current + 1} / ${this.parts.length}`,
      artist: this.deps.title?.() ?? "해온 듣기",
      album: "해온 듣기",
    });
  }

  private mediaSession(on: boolean) {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler | null]> = [
      ["play", on ? () => !this.snapshot.playing && this.toggle() : null],
      ["pause", on ? () => this.snapshot.playing && this.toggle() : null],
      ["previoustrack", on ? () => this.previous() : null],
      ["nexttrack", on ? () => this.next() : null],
      ["seekbackward", on ? () => this.seek(-15) : null],
      ["seekforward", on ? () => this.seek(15) : null],
    ];
    for (const [action, handler] of handlers) {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // 지원하지 않는 동작은 건너뛴다.
      }
    }
  }
}
