// 지금 듣는 작업 하나(글과 소리). 소리 만들기는 모두 여기를 거친다.
// - 처음 만들 때 글을 서버에 저장하고, 만든 소리는 MP3로 바꿔 올려 보관한다. 보관한 소리는 다시 만들지 않고 가져온다(몫을 안 쓴다).
// - 같은 부분을 재생기와 '마저 만들기'가 함께 찾으면 한 번만 만든다.
// - 만들기 시작한 요청은 화면이 거두어도 끝까지 받아 보관한다. 서버가 이미 몫을 셌기 때문이다.
import { mp3Seconds } from "../shared/mp3.ts";
import type { Part } from "../shared/text.ts";
import { recipeKey, type Recipe } from "../shared/voices.ts";
import { partOf, type MadePart, type WorkDetail } from "../shared/works.ts";
import { api, ApiError, type ApiErrorCode, type Left } from "./api.ts";
import { wavToMp3 } from "./player/mp3.ts";
import type { Sound } from "./player/engine.ts";

export type WorkSnapshot = {
  /** 서버에 저장된 번호. 아직이면 null */
  id: string | null;
  /** 보관한 부분. 자리마다 하나, 없으면 null */
  made: Array<MadePart | null>;
  /** 지금 만들고 있는 부분 번호 */
  making: number[];
  filling: boolean;
  fillError: ApiErrorCode | null;
  /** 만들었지만 올리지 못한 소리가 있다 */
  unsaved: boolean;
};

type Pending = { recipe: Recipe; mp3: Uint8Array; ticket: string };

export type WorkApi = Pick<typeof api, "createWork" | "speak" | "part" | "keepPart">;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class Work {
  readonly parts: Part[];
  private snapshot: WorkSnapshot;
  private listeners = new Set<() => void>();
  private creating: Promise<string> | null = null;
  private inflight = new Map<string, Promise<Sound>>();
  /** 부분마다 마지막으로 찾은 목소리. 바꾸기 전 목소리가 늦게 끝나도 새 소리를 덮지 않는다. */
  private wanted = new Map<number, string>();
  private pending = new Map<number, Pending>();
  private saves = new Set<Promise<unknown>>();
  private stopping = false;

  constructor(
    readonly text: string,
    parts: Part[],
    /** 아직 만들지 않은 부분에 쓸 목소리 */
    public recipe: Recipe,
    private deps: { onLeft: (left: Left, code?: ApiErrorCode) => void; onLost: () => void; api?: WorkApi; encode?: typeof wavToMp3; retryMs?: number[] },
    saved?: { id: string; made: MadePart[] },
  ) {
    this.parts = parts;
    const made: Array<MadePart | null> = parts.map(() => null);
    for (const part of saved?.made ?? []) if (part.index < made.length) made[part.index] = part;
    this.snapshot = { id: saved?.id ?? null, made, making: [], filling: false, fillError: null, unsaved: false };
  }

  static from(detail: WorkDetail, deps: ConstructorParameters<typeof Work>[3]): Work {
    return new Work(detail.text, detail.parts.map(partOf), detail.recipe, deps, detail);
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.snapshot;

  private set(patch: Partial<WorkSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  private get api(): WorkApi {
    return this.deps.api ?? api;
  }

  private open(): Promise<string> {
    if (this.snapshot.id) return Promise.resolve(this.snapshot.id);
    this.creating ??= this.api
      .createWork(this.text, this.recipe)
      .then((id) => {
        this.set({ id });
        return id;
      })
      .finally(() => {
        this.creating = null;
      });
    return this.creating;
  }

  /** 한 부분의 소리. 보관한 것이 있으면 가져오고, 없으면 만든다. */
  speak = (recipe: Recipe, index: number, signal: AbortSignal): Promise<Sound> => {
    const task = this.sound(recipe, index);
    return new Promise((resolve, reject) => {
      const abort = () => reject(new DOMException("aborted", "AbortError"));
      if (signal.aborted) abort();
      signal.addEventListener("abort", abort, { once: true });
      task.then(resolve, reject);
    });
  };

  private sound(recipe: Recipe, index: number): Promise<Sound> {
    const voice = recipeKey(recipe);
    this.wanted.set(index, voice);
    const key = `${index}|${voice}`;
    const running = this.inflight.get(key);
    if (running) return running;
    const made = this.snapshot.made[index];
    const task = made && recipeKey(made.recipe) === voice ? this.fetchKept(made) : this.generate(recipe, index);
    this.inflight.set(key, task);
    const done = () => {
      this.inflight.delete(key);
    };
    task.then(done, done);
    return task;
  }

  private async fetchKept(made: MadePart): Promise<Sound> {
    const blob = await this.api.part(this.snapshot.id!, made.index);
    return { blob, seconds: mp3Seconds(made.bytes) };
  }

  private async generate(recipe: Recipe, index: number): Promise<Sound> {
    this.recipe = recipe;
    this.set({ making: [...this.snapshot.making, index] });
    try {
      const id = await this.open();
      const result = await this.api.speak(id, index, recipe);
      if (result.left) this.deps.onLeft(result.left);
      if (result.ticket) this.track(this.encodeAndKeep(recipe, index, result.wav, result.ticket));
      return { blob: new Blob([result.wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), seconds: result.seconds };
    } catch (error) {
      if (error instanceof ApiError && error.left) this.deps.onLeft(error.left, error.code);
      throw error;
    } finally {
      const making = this.snapshot.making.slice();
      making.splice(making.indexOf(index), 1);
      this.set({ making });
    }
  }

  // ── 보관 ─────────────────────────────────────

  private track(task: Promise<unknown>) {
    this.saves.add(task);
    void task.finally(() => this.saves.delete(task));
  }

  private async encodeAndKeep(recipe: Recipe, index: number, wav: Uint8Array, ticket: string) {
    try {
      const mp3 = await (this.deps.encode ?? wavToMp3)(wav, yieldNow);
      if (this.wanted.get(index) !== recipeKey(recipe)) return;
      this.pending.set(index, { recipe, mp3, ticket });
    } catch {
      // MP3로 바꾸지 못하면 듣기는 되고 보관만 못 한다. 받을 때 이 부분은 덜 만든 것으로 다룬다.
      return;
    }
    await this.upload(index);
  }

  private async upload(index: number) {
    const retry = this.deps.retryMs ?? [1000, 4000];
    for (let attempt = 0; ; attempt += 1) {
      const item = this.pending.get(index);
      if (!item) return;
      try {
        await this.api.keepPart(this.snapshot.id!, index, item.mp3, item.ticket);
        if (this.pending.get(index) !== item) continue;
        this.pending.delete(index);
        const made = this.snapshot.made.slice();
        made[index] = { index, recipe: item.recipe, bytes: item.mp3.length };
        this.set({ made, unsaved: this.pending.size > 0 && this.snapshot.unsaved });
        return;
      } catch (error) {
        if (error instanceof ApiError && error.code === "work_gone") {
          this.pending.clear();
          this.set({ unsaved: false });
          return;
        }
        if (attempt >= retry.length) {
          this.set({ unsaved: true });
          return;
        }
        await wait(retry[attempt]!);
      }
    }
  }

  /** 올리던 소리를 기다리고, 못 올린 것은 다시 올려 본다. 받기 직전에 부른다. */
  async settle(): Promise<void> {
    while (this.saves.size > 0) await Promise.allSettled([...this.saves]);
    if (this.pending.size > 0) await Promise.all([...this.pending.keys()].map((index) => this.upload(index)));
  }

  /** 더 만들어야 하는 부분(지금 만들고 있는 것은 이미 몫을 썼으므로 뺀다) */
  missing(): Part[] {
    const { made, making } = this.snapshot;
    return this.parts.filter((part) => !made[part.index] && !making.includes(part.index) && !this.pending.has(part.index));
  }

  // ── 나머지도 마저 만들기 ──────────────────────

  /** 앞에서부터 하나씩 만든다. 안 되면 까닭을 남기고 멈춘다. */
  async fill(): Promise<void> {
    this.stopping = false;
    if (this.snapshot.filling) return;
    this.set({ filling: true, fillError: null });
    let error: ApiErrorCode | null = null;
    let busyLeft = 2;
    await this.settle();
    while (!this.stopping) {
      const next = this.parts.find((part) => !this.snapshot.made[part.index]);
      if (!next) break;
      try {
        await this.sound(this.recipe, next.index);
        await this.settle();
        if (!this.snapshot.made[next.index]) error = "failed";
      } catch (reason) {
        error = reason instanceof ApiError ? reason.code : "failed";
        if (error === "busy" && busyLeft > 0 && !this.stopping) {
          busyLeft -= 1;
          error = null;
          await wait(this.deps.retryMs?.[0] ?? 20_000);
          continue;
        }
      }
      if (error) break;
    }
    this.set({ filling: false, fillError: this.stopping ? null : error });
    if (error === "not_connected") this.deps.onLost();
  }

  /** 지금 만드는 부분까지만 마치고 그만둔다(이미 몫을 썼으므로 버리지 않는다). */
  stopFill() {
    if (!this.snapshot.filling) return;
    this.stopping = true;
  }
}

/** 뒤쪽 탭에서도 느려지지 않게 잠깐 쉬어 간다(setTimeout은 뒤쪽 탭에서 크게 늦어진다). */
function yieldNow(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });
}
