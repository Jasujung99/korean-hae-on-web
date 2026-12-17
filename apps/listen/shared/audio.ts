// TTS 응답 읽기와 WAV 다루기. 서버(맛보기 저장)와 화면(긴 부분 재생)이 함께 쓴다.

/** Interactions 응답의 steps[].content[] 가운데 마지막 audio. 운영 응답은 RIFF WAV다. */
export function parseInteractionAudio(payload: unknown): { mime: string; base64: string } | null {
  if (!payload || typeof payload !== "object") return null;
  const record = payload as {
    steps?: Array<{ type?: string; content?: Array<{ type?: string; data?: string; mime_type?: string; mimeType?: string }> }>;
    output_audio?: { data?: string; mime_type?: string };
  };
  let found: { mime: string; base64: string } | null = null;
  for (const step of record.steps ?? []) {
    if (step.type && step.type !== "model_output") continue;
    for (const item of step.content ?? []) {
      if (item.type === "audio" && item.data) found = { mime: item.mime_type ?? item.mimeType ?? "", base64: item.data };
    }
  }
  if (!found && record.output_audio?.data) found = { mime: record.output_audio.mime_type ?? "", base64: record.output_audio.data };
  return found;
}

export function decodeBase64(value: string): Uint8Array {
  const native = (Uint8Array as unknown as { fromBase64?: (text: string) => Uint8Array }).fromBase64;
  if (native) return native(value);
  const out = new Uint8Array(Math.floor((value.length * 3) / 4));
  let length = 0;
  // 긴 소리(수십 MB)도 한 번에 큰 문자열을 만들지 않도록 나눠서 푼다. 4의 배수로 자른다.
  const step = 1 << 20;
  for (let start = 0; start < value.length; start += step) {
    const binary = atob(value.slice(start, start + step));
    for (let index = 0; index < binary.length; index += 1) out[length++] = binary.charCodeAt(index);
  }
  return out.subarray(0, length);
}

export function startsWithRiff(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
}

/** 'audio/L16;codec=pcm;rate=24000' 같은 PCM이면 rate·channel을 읽는다. */
export function parsePcmMime(mime: string): { sampleRate: number; channels: number } | null {
  const parts = mime
    .toLowerCase()
    .split(";")
    .map((part) => part.trim());
  const type = parts[0] ?? "";
  if (type !== "audio/l16" && type !== "audio/pcm") return null;
  const rate = Number(parts.find((part) => part.startsWith("rate="))?.slice(5) ?? 24000);
  const channels = Number(parts.find((part) => part.startsWith("channels="))?.slice(9) ?? 1);
  if (!Number.isInteger(rate) || rate <= 0) return null;
  return { sampleRate: rate, channels: Number.isInteger(channels) && channels > 0 ? channels : 1 };
}

export function pcmToWav(pcm: Uint8Array, sampleRate: number, channels = 1): Uint8Array {
  const header = new ArrayBuffer(44);
  const view = new DataView(header);
  const write = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

/** RIFF면 그대로, PCM이면 WAV로 감싼다. 둘 다 아니면 null. */
export function toWav(bytes: Uint8Array, mime: string): Uint8Array | null {
  if (startsWithRiff(bytes)) return bytes;
  const pcm = parsePcmMime(mime);
  if (!pcm || bytes.length === 0) return null;
  return pcmToWav(bytes, pcm.sampleRate, pcm.channels);
}

/** 16비트 단일 채널 PCM WAV의 위치. 그 밖의 형식이면 null. */
export function parseWav(bytes: Uint8Array): { sampleRate: number; offset: number; samples: number } | null {
  if (bytes.length < 44 || !startsWithRiff(bytes)) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) => String.fromCharCode(bytes[offset]!, bytes[offset + 1]!, bytes[offset + 2]!, bytes[offset + 3]!);
  if (tag(8) !== "WAVE") return null;
  let offset = 12;
  let format: { code: number; channels: number; sampleRate: number; bits: number } | null = null;
  let data: { offset: number; length: number } | null = null;
  while (offset + 8 <= bytes.length) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt " && body + 16 <= bytes.length) {
      format = { code: view.getUint16(body, true), channels: view.getUint16(body + 2, true), sampleRate: view.getUint32(body + 4, true), bits: view.getUint16(body + 14, true) };
    } else if (id === "data") {
      data = { offset: body, length: Math.min(size, bytes.length - body) };
      break;
    }
    offset = body + size + (size & 1);
  }
  if (!format || !data || format.code !== 1 || format.bits !== 16 || format.channels !== 1 || data.offset % 2 !== 0) return null;
  return { sampleRate: format.sampleRate, offset: data.offset, samples: data.length >> 1 };
}

/** 재생 길이(초). 읽지 못하면 null. */
export function wavSeconds(bytes: Uint8Array): number | null {
  const wav = parseWav(bytes);
  return wav ? wav.samples / wav.sampleRate : null;
}
