import assert from 'node:assert/strict';
import { test } from 'node:test';
import { castAt, LEAD, TAIL, timeline } from '../src/timeline.js';

const sets = [{ clips: [20] }, { clips: [30, 10] }, {}], intro = 10 - LEAD - TAIL, steps = timeline(sets, intro);

test('묶음마다 두 번씩 재생하고 빈틈 없이 이어진다', () => {
  steps.reduce((at, s) => { assert.equal(s.from, at); return at + s.d; }, 0);
  assert.equal(steps.filter((s) => s.kind === 'play').length, 6);
});

test('시작 안내 음성이 길어지면 뒤 순서가 그만큼 밀린다', () => {
  const later = timeline(sets, intro + 7.5);
  steps.slice(1).forEach((s, i) => assert.equal(later[i + 1].from, s.from + 7.5));
});

test('시각에 맞는 안내를 고르고 끝나면 -1', () => {
  assert.equal(castAt(steps, 0).kind, 'intro');
  assert.equal(castAt(steps, 10).kind, 'read');
  assert.deepEqual(castAt(steps, 28), { i: 0, kind: 'play', n: 1, k: 0, pct: 0.5 });
  assert.equal(castAt(steps, 45).n, 2);
  assert.equal(castAt(steps, Infinity).i, -1);
});
