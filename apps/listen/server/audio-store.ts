// 작업 내역의 소리 보관소. 운영은 R2(cloud/worker.ts), 시험·개발은 메모리.

export type AudioStore = {
  put(key: string, bytes: Uint8Array): Promise<void>;
  get(key: string): Promise<{ body: ReadableStream<Uint8Array>; size: number } | null>;
  delete(key: string): Promise<void>;
  /** prefix로 시작하는 것을 모두 지운다. */
  deletePrefix(prefix: string): Promise<void>;
};

export const partKey = (inviteId: string, workId: string, index: number) => `works/${inviteId}/${workId}/${index}.mp3`;

/** 작업 하나의 자리일 때만 통째로 지운다(맛보기 samples/ 등은 건드리지 않게). */
export const isWorkPrefix = (prefix: string) => /^works\/[0-9a-f-]{36}\/[0-9a-f-]{36}\/$/.test(prefix);

/** 부분들을 차례로 이어 하나의 흐름으로 만든다. 하나라도 없으면 도중에 실패한다(받기가 실패로 끝난다). */
export function joinParts(store: AudioStore, keys: string[]): ReadableStream<Uint8Array> {
  let next = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        if (!reader) {
          if (next >= keys.length) {
            controller.close();
            return;
          }
          const part = await store.get(keys[next]!);
          if (!part) throw new Error("part missing");
          next += 1;
          reader = part.body.getReader();
        }
        const chunk = await reader.read();
        if (!chunk.done) {
          controller.enqueue(chunk.value);
          return;
        }
        reader = null;
      }
    },
    async cancel(reason) {
      await reader?.cancel(reason);
    },
  });
}

export function createMemoryAudioStore(): AudioStore & { keys(): string[] } {
  const rows = new Map<string, Uint8Array>();
  return {
    keys: () => [...rows.keys()],
    async put(key, bytes) {
      rows.set(key, bytes);
    },
    async get(key) {
      const bytes = rows.get(key);
      return bytes ? { body: new Blob([bytes as Uint8Array<ArrayBuffer>]).stream(), size: bytes.length } : null;
    },
    async delete(key) {
      rows.delete(key);
    },
    async deletePrefix(prefix) {
      for (const key of [...rows.keys()]) if (key.startsWith(prefix)) rows.delete(key);
    },
  };
}
