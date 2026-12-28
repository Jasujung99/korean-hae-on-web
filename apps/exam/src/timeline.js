// 듣기 시간표: 시작 안내 음성 → 읽을 시간 → 첫 번째 → 쉼 → 두 번째 → 답할 시간.
// 음성 파일(scripts/make-track.mjs)과 화면 안내가 이 표 하나를 같이 쓴다.
// 시작 안내 음성(intro초)의 앞뒤에 두는 쉼. 버튼을 누르자마자 말하면 휴대폰에서 첫마디가 잘릴 수 있다.
export const LEAD = 1.5, TAIL = 2;

export function timeline(sets, intro) {
  let from = LEAD + intro + TAIL;
  const out = [{ i: 0, kind: 'intro', n: 0, k: 0, from: 0, d: from }];
  sets.forEach((s, i) => {
    if (!s.clips) return;
    const last = s.clips.length - 1, steps = [['read', 8, 0, 0]];
    s.clips.forEach((d, k) => steps.push(['play', d, 1, k], ['rest', 3, 1, k], ['play', d, 2, k], ['mark', k < last ? 8 : 12, 2, k]));
    for (const [kind, d, n, k] of steps) { out.push({ i, kind, n, k, from, d }); from += d; }
  });
  return out;
}

export function castAt(steps, time) {
  const step = steps.find((s) => time < s.from + s.d);
  if (!step) return { i: -1 };
  const { i, kind, n, k, from, d } = step;
  return { i, kind, n, k, pct: kind === 'play' ? (time - from) / d : kind === 'read' || kind === 'intro' ? 0 : 1 };
}
