// 보관·받기에 쓰는 MP3의 정한 모양. 화면(만들기)과 서버(받아서 확인하기)가 같은 값을 쓴다.
// 부분마다 따로 만든 MP3를 차례로 붙이면 그대로 파일 하나가 된다. 그러려면 비트레이트가 고정(CBR)이고,
// 길이를 적어 두는 정보 프레임(Xing·Info)이 없어야 한다. 있으면 재생기가 첫 부분 길이만 보여 준다.

/** 말소리 단일 채널에 알맞은 크기. 1분에 약 0.48MB */
export const MP3_KBPS = 64;
export const MP3_BYTES_PER_SECOND = (MP3_KBPS * 1000) / 8;
/** 한 부분의 MP3 상한(약 8분). 가장 느린 목소리로 800자를 읽어도 넉넉하다. */
export const MP3_PART_MAX_BYTES = 4 * 1024 * 1024;

const V1_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const V2_KBPS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const RATES = [44100, 48000, 32000];

export type Mp3Frame = { kbps: number; sampleRate: number; mono: boolean; length: number; info: boolean };

/** offset에서 시작하는 Layer III 프레임. 프레임이 아니면 null */
export function readFrame(bytes: Uint8Array, offset = 0): Mp3Frame | null {
  const [a, b, c, d] = [bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]];
  if (a !== 0xff || b === undefined || c === undefined || d === undefined || (b & 0xe0) !== 0xe0) return null;
  const version = (b >> 3) & 3; // 3: MPEG-1, 2: MPEG-2, 0: MPEG-2.5
  if (version === 1 || ((b >> 1) & 3) !== 1) return null;
  const kbps = (version === 3 ? V1_KBPS : V2_KBPS)[c >> 4];
  const base = RATES[(c >> 2) & 3];
  if (!kbps || !base) return null;
  const sampleRate = version === 3 ? base : version === 2 ? base / 2 : base / 4;
  const length = Math.floor(((version === 3 ? 144 : 72) * kbps * 1000) / sampleRate) + ((c >> 1) & 1);
  const mono = d >> 6 === 3;
  const tagAt = offset + 4 + (version === 3 ? (mono ? 17 : 32) : mono ? 9 : 17);
  const tag = String.fromCharCode(...bytes.subarray(tagAt, tagAt + 4));
  return { kbps, sampleRate, mono, length, info: tag === "Xing" || tag === "Info" };
}

/** 화면이 만든 모양(고정 비트레이트·단일 채널·정보 프레임 없음)이 맞는지. 첫 프레임과 바로 다음 프레임을 본다. */
export function isPartMp3(bytes: Uint8Array): boolean {
  const first = readFrame(bytes);
  if (!first || first.info || !first.mono || first.kbps !== MP3_KBPS) return false;
  const second = readFrame(bytes, first.length);
  return second !== null && second.kbps === MP3_KBPS && second.sampleRate === first.sampleRate;
}

/** 고정 비트레이트라 크기로 길이를 안다. */
export function mp3Seconds(byteLength: number): number {
  return byteLength / MP3_BYTES_PER_SECOND;
}
