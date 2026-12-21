// 만든 소리(16비트 단일 채널 WAV)를 보관·받기용 MP3로 바꾼다. 이 기기 안에서만 한다(서버로는 다 바꾼 MP3만 올린다).
// 부호기는 LAME(WebAssembly, wasm-media-encoders). 처음 쓸 때만 내려받는다.
import { parseWav } from "../../shared/audio.ts";
import { MP3_KBPS, readFrame } from "../../shared/mp3.ts";

type Encoder = Awaited<ReturnType<(typeof import("wasm-media-encoders"))["createMp3Encoder"]>>;

let loading: Promise<Encoder> | null = null;
/** 부호기는 하나뿐이라 한 번에 한 소리씩 바꾼다. */
let queue: Promise<unknown> = Promise.resolve();

function encoder(): Promise<Encoder> {
  loading ??= import("wasm-media-encoders")
    .then((module) => module.createMp3Encoder())
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** 0.5초씩 바꾸고 쉬어 간다(그동안 화면과 재생이 멈추지 않게). */
const CHUNK_SECONDS = 0.5;

async function encode(wav: Uint8Array, pause: () => Promise<void>): Promise<Uint8Array> {
  const info = parseWav(wav);
  if (!info || info.samples === 0) throw new Error("not a 16-bit mono wav");
  const lame = await encoder();
  lame.configure({ sampleRate: info.sampleRate, outputSampleRate: 24000, channels: 1, bitrate: MP3_KBPS });
  const view = new DataView(wav.buffer, wav.byteOffset + info.offset, info.samples * 2);
  const chunk = info.sampleRate * CHUNK_SECONDS;
  const pieces: Uint8Array[] = [];
  for (let start = 0; start < info.samples; start += chunk) {
    const size = Math.min(chunk, info.samples - start);
    const pcm = new Float32Array(size);
    for (let index = 0; index < size; index += 1) pcm[index] = view.getInt16((start + index) * 2, true) / 32768;
    // 돌려준 배열은 부호기 메모리라 베껴 둔다.
    pieces.push(lame.encode([pcm]).slice());
    await pause();
  }
  pieces.push(lame.finalize().slice());
  const out = new Uint8Array(pieces.reduce((sum, piece) => sum + piece.length, 0));
  let offset = 0;
  for (const piece of pieces) {
    out.set(piece, offset);
    offset += piece.length;
  }
  // 정보 프레임이 붙어 있으면 뗀다(shared/mp3.ts 참고).
  const first = readFrame(out);
  if (!first) throw new Error("mp3 encoding failed");
  return first.info ? out.slice(first.length) : out;
}

export function wavToMp3(wav: Uint8Array, pause: () => Promise<void>): Promise<Uint8Array> {
  const run = queue.then(() => encode(wav, pause));
  queue = run.catch(() => {});
  return run;
}
