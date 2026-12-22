import assert from 'node:assert/strict';
import { test } from 'node:test';
import { castAt, timeline } from '../src/timeline.js';

const sets = [{ clips: [20] }, { clips: [30, 10] }, {}];

test('묶음마다 두 번씩 재생하고 빈틈 없이 이어진다', () => {
  const steps = timeline(sets);
  steps.reduce((at, s) => { assert.equal(s.from, at); return at + s.d; }, 0);
  assert.equal(steps.filter((s) => s.kind === 'play').length, 6);
});

test('시각에 맞는 안내를 고르고 끝나면 -1', () => {
  assert.equal(castAt(sets, 0).kind, 'intro');
  assert.equal(castAt(sets, 10).kind, 'read');
  assert.deepEqual(castAt(sets, 28), { i: 0, kind: 'play', n: 1, k: 0, pct: 0.5 });
  assert.equal(castAt(sets, 45).n, 2);
  assert.equal(castAt(sets, Infinity).i, -1);
});
