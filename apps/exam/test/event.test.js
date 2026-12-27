import assert from 'node:assert/strict';
import { test } from 'node:test';
import { typed } from '../src/answers.js';
import { clean, isBot } from '../server/event.js';

const visit = 'a'.repeat(32), base = { visit, n: 0, exam: 'jcj-2' };
const data = (kind, d, country) => { const e = clean({ ...base, kind, data: d }, country); return e && JSON.parse(e.data); };

test('정해 둔 값만 남기고 나머지는 버린다', () => {
  assert.deepEqual(data('visit', { device: 'phone', from: 'www.google.com', who: '홍길동' }, 'FR'), { device: 'phone', from: 'www.google.com', country: 'FR' });
  assert.deepEqual(data('visit', { device: '?', from: 'https://a.b/c?d=e' }), { device: 'pc', from: '', country: '' });
  assert.deepEqual(data('submit', { late: 0, t: 1800, score: 72, picks: '310', right: '10-', who: '홍길동' }), { late: 0, t: 1800, score: 72, picks: '310', right: '10-', wrote: {} });
  assert.deepEqual(data('self', { no: 21, n: 4 }), { no: 21, n: 4 });
});

test('모양이 다르면 받지 않는다', () => {
  for (const [kind, d] of [['없는것', {}], ['toString', {}], ['page', {}], ['page', { no: '3' }], ['self', { no: 21, n: 3 }], ['submit', { late: 0, t: 1, score: 1, picks: '12', right: '1' }], ['submit', { late: 0, t: 1, score: 101, picks: '1', right: '1' }], ['leave', { no: 1, t: 3601, done: 0 }]]) assert.equal(data(kind, d), null, kind);
  assert.equal(clean({ ...base, visit: 'x', kind: 'start' }), null);
  assert.equal(clean({ ...base, n: 200, kind: 'start' }), null);
  assert.equal(clean(null), null);
});

test('직접 쓴 답을 남기고 모양이 다른 문항만 뺀다', () => {
  const w = (wrote) => data('submit', { late: 0, t: 1, score: 0, picks: '1', right: '1', wrote }).wrote;
  assert.deepEqual(w({ 8: ['지친', ''], 21: '첫 줄\n둘째 줄' }), { 8: ['지친', ''], 21: '첫 줄\n둘째 줄' });
  assert.deepEqual(w({ 0: 'x', 61: 'x', a: 'x', 3: 5, 4: [1], 5: Array(7).fill('x'), 25: '글' }), { 25: '글' });
  assert.equal(w({ 21: '가'.repeat(5000) })[21].length, 1000);
  assert.deepEqual(w('글'), {});
});

test('보낼 답에서 객관식과 빈칸, 표지에 적은 이름을 뺀다', () => {
  const all = [{ no: 1, f: 'choice' }, { no: 3, f: 'short' }, { no: 8, f: 'short' }, { no: 18, f: 'order' }, { no: 21, f: 'write' }, { no: 25, f: 'write' }];
  const ans = { 1: 2, 3: ['', ' '], 8: [' 지친', ''], 18: [2, 4], 21: '저는 홍길동이에요.' };
  assert.deepEqual(typed(all, ans, ' 홍길동 '), { 8: ['지친', ''], 18: ['2', '4'], 21: '저는 ○○이에요.' });
  assert.equal(typed(all, { 21: '이 의자' }, '이')[21], '이 의자');
});

test('로봇은 거른다', () => {
  assert.ok(isBot('Mozilla/5.0 (compatible; Googlebot/2.1)'));
  assert.ok(isBot(''));
  assert.ok(!isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1'));
});
