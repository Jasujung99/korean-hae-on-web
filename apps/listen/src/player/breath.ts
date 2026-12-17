// 숨소리 낮추기. 목소리_들어보기.html의 '숨소리 다듬기'를 그대로 옮겼다(단계는 '보통' 하나로 고정).
// 음높이 없는 바람 소리이면서 쉼 자리에 있고 일정 길이를 넘는 것만 찾아, 말소리보다 20dB 작게까지만 줄인다.

type Segment = { s: number; e: number; level: number };
export type BreathAnalysis = { speechRef: number; segs: Segment[] };

/** 이보다 높은 소리 비율이면 ㅅ·ㅆ 같은 소리로 본다. */
const SIB = 1.7;
/** '보통': 말소리보다 20dB 작게 */
const BREATH_DB = 20;

export async function analyzePcm(pcm: Int16Array, sr: number, yieldFn?: () => Promise<void>): Promise<BreathAnalysis | null> {
  const hop = Math.round(sr * 0.01);
  const win = hop * 2;
  const frames = pcm.length >= win ? Math.floor((pcm.length - win) / hop) + 1 : 0;
  if (frames < 30) return null;
  const db = new Float32Array(frames);
  const hf = new Float32Array(frames);
  const r = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const s = i * hop;
    let e = 0;
    let d = 0;
    let prev = s > 0 ? pcm[s - 1]! : pcm[s]!;
    for (let k = 0; k < win; k++) {
      const x = pcm[s + k]!;
      e += x * x;
      const df = x - prev;
      d += df * df;
      prev = x;
    }
    db[i] = 10 * Math.log10(e / win / 1073741824 + 1e-12);
    hf[i] = e > 0 ? d / e : 0;
  }
  // 음높이(주기성) 보기: 약 8kHz로 줄여서 자기상관
  const dec = Math.max(1, Math.round(sr / 8000));
  const sr8 = sr / dec;
  const m = Math.floor(pcm.length / dec);
  const y = new Float32Array(m);
  for (let j = 0; j < m; j++) {
    let a = 0;
    for (let k = 0; k < dec; k++) a += pcm[j * dec + k]!;
    y[j] = a / dec;
  }
  const W = Math.round(sr8 * 0.02);
  const tMin = Math.floor(sr8 / 400);
  const tMax = Math.ceil(sr8 / 70);
  const sorted = Float32Array.from(db).sort();
  const floorDb = sorted[Math.floor(frames * 0.05)]!;
  for (let i = 0; i < frames; i++) {
    if (yieldFn && (i & 2047) === 0) await yieldFn();
    if (db[i]! < floorDb + 6) {
      r[i] = 0;
      continue;
    }
    const s = Math.round((i * hop) / dec);
    if (s + W + tMax + 1 >= m) {
      r[i] = 0;
      continue;
    }
    let e0 = 0;
    for (let n = 0; n < W; n++) e0 += y[s + n]! * y[s + n]!;
    let et = 0;
    for (let n = 0; n < W; n++) et += y[s + tMin + n]! * y[s + tMin + n]!;
    let best = 0;
    for (let t = tMin; t <= tMax; t++) {
      let c = 0;
      for (let n = 0; n < W; n++) c += y[s + n]! * y[s + n + t]!;
      const den = Math.sqrt(e0 * et);
      if (den > 0) {
        const v = c / den;
        if (v > best) best = v;
      }
      et += y[s + t + W]! * y[s + t + W]! - y[s + t]! * y[s + t]!;
    }
    r[i] = best;
  }
  const voiced: number[] = [];
  for (let i = 0; i < frames; i++) if (r[i]! >= 0.5) voiced.push(db[i]!);
  if (voiced.length < 20) return null;
  voiced.sort((a, b) => a - b);
  const speechRef = voiced[Math.floor(voiced.length / 2)]!;
  const silTh = Math.max(floorDb + 8, speechRef - 42);
  // 0 쉼, 1 말소리(울림), 2 바람 소리
  const cls = new Uint8Array(frames);
  for (let i = 0; i < frames; i++) cls[i] = db[i]! < silTh ? 0 : r[i]! < 0.35 ? 2 : 1;
  const segs: Segment[] = [];
  let i = 0;
  while (i < frames) {
    if (cls[i] !== 2) {
      i++;
      continue;
    }
    const a = i;
    let b = i;
    let j = i + 1;
    while (j < frames) {
      // 30ms 이하의 짧은 쉼은 건너 이어 본다.
      if (cls[j] === 2) {
        b = j;
        j++;
        continue;
      }
      if (cls[j] === 0) {
        let k = j;
        while (k < frames && cls[k] === 0 && k - j <= 3) k++;
        if (k < frames && cls[k] === 2 && k - j <= 3) {
          j = k;
          continue;
        }
      }
      break;
    }
    i = b + 1;
    const dur = (b - a + 1) * 10;
    const before = a === 0 ? 0 : cls[a - 1]!;
    const after = b === frames - 1 ? 0 : cls[b + 1]!;
    if (dur < 150 || dur > 1500) continue; // 너무 짧으면 자음, 너무 길면 숨이 아님
    if (before !== 0 && after !== 0 && dur < 220) continue; // 말소리 사이에 낀 짧은 것은 자음일 수 있음
    let hs = 0;
    for (let k = a; k <= b; k++) hs += hf[k]!;
    hs /= b - a + 1;
    if (dur < 250 && hs > SIB) continue; // ㅅ·ㅆ 같은 소리
    let a2 = a;
    let b2 = b;
    if (before === 1) a2 += 4; // 말 끝 뒤 40ms는 그대로
    if (after === 1) {
      // 말 시작 앞은 첫소리(ㅎ·ㅅ)를 지킨다.
      let k = b2;
      while (k > a2 && b2 - k < 20 && hf[k]! > SIB) k--;
      b2 = b2 - k >= 3 ? k - 3 : b2 - 6;
    }
    if (b2 - a2 + 1 < 10) continue;
    const levels = Array.from(db.subarray(a2, b2 + 1)).sort((x, z) => x - z);
    const level = levels[Math.floor((levels.length - 1) * 0.9)]!;
    segs.push({ s: a2 * hop + (hop >> 1), e: Math.min(pcm.length, b2 * hop + hop + (hop >> 1)), level });
  }
  return { speechRef, segs };
}

/** 정해 둔 크기보다 큰 숨만 그 크기까지 줄인다. 바꾼 숨 개수를 돌려준다. */
export function softenPcm(pcm: Int16Array, sr: number, analysis: BreathAnalysis): number {
  const ramp = Math.round(sr * 0.02);
  let changed = 0;
  for (const seg of analysis.segs) {
    const gainDb = Math.max(-30, analysis.speechRef - BREATH_DB - seg.level);
    if (gainDb >= -1) continue; // 이미 작은 숨은 그대로
    const gain = Math.pow(10, gainDb / 20);
    changed++;
    const length = seg.e - seg.s;
    const rp = Math.min(ramp, length >> 1);
    for (let k = 0; k < length; k++) {
      let w = 1;
      if (k < rp) w = 0.5 - 0.5 * Math.cos((Math.PI * k) / rp);
      else if (k >= length - rp) w = 0.5 - 0.5 * Math.cos((Math.PI * (length - 1 - k)) / rp);
      pcm[seg.s + k] = Math.round(pcm[seg.s + k]! * (1 - (1 - gain) * w));
    }
  }
  return changed;
}
