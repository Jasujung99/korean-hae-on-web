// 듣기 시간표: 안내 → 읽을 시간 → 첫 번째 → 쉼 → 두 번째 → 답할 시간.
// 음성 파일(scripts/make-track.mjs)과 화면 안내가 이 표 하나를 같이 쓴다.
export const INTRO = 10;

export function timeline(sets) {
  const out = [{ i: 0, kind: 'intro', n: 0, k: 0, from: 0, d: INTRO }];
  let from = INTRO;
  sets.forEach((s, i) => {
    if (!s.clips) return;
    const last = s.clips.length - 1, steps = [['read', 8, 0, 0]];
    s.clips.forEach((d, k) => steps.push(['play', d, 1, k], ['rest', 3, 1, k], ['play', d, 2, k], ['mark', k < last ? 8 : 12, 2, k]));
    for (const [kind, d, n, k] of steps) { out.push({ i, kind, n, k, from, d }); from += d; }
  });
  return out;
}

export function castAt(sets, time) {
  const step = timeline(sets).find((s) => time < s.from + s.d);
  if (!step) return { i: -1 };
  const { i, kind, n, k, from, d } = step;
  return { i, kind, n, k, pct: kind === 'play' ? (time - from) / d : kind === 'read' || kind === 'intro' ? 0 : 1 };
}
