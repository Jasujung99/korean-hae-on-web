import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clean, isBot } from '../server/event.js';

const visit = 'a'.repeat(32), base = { visit, n: 0, exam: 'jcj-2' };
const data = (kind, d, country) => { const e = clean({ ...base, kind, data: d }, country); return e && JSON.parse(e.data); };

test('정해 둔 값만 남기고 이름이나 쓴 답은 버린다', () => {
  assert.deepEqual(data('visit', { device: 'phone', from: 'www.google.com', who: '홍길동' }, 'FR'), { device: 'phone', from: 'www.google.com', country: 'FR' });
  assert.deepEqual(data('visit', { device: '?', from: 'https://a.b/c?d=e' }), { device: 'pc', from: '', country: '' });
  assert.deepEqual(data('submit', { late: 0, t: 1800, score: 72, picks: '310', right: '10-', text: '쓴 답' }), { late: 0, t: 1800, score: 72, picks: '310', right: '10-' });
  assert.deepEqual(data('self', { no: 21, n: 4 }), { no: 21, n: 4 });
});

test('모양이 다르면 받지 않는다', () => {
  for (const [kind, d] of [['없는것', {}], ['toString', {}], ['page', {}], ['page', { no: '3' }], ['self', { no: 21, n: 3 }], ['submit', { late: 0, t: 1, score: 1, picks: '12', right: '1' }], ['submit', { late: 0, t: 1, score: 101, picks: '1', right: '1' }], ['leave', { no: 1, t: 3601, done: 0 }]]) assert.equal(data(kind, d), null, kind);
  assert.equal(clean({ ...base, visit: 'x', kind: 'start' }), null);
  assert.equal(clean({ ...base, n: 200, kind: 'start' }), null);
  assert.equal(clean(null), null);
});

test('로봇은 거른다', () => {
  assert.ok(isBot('Mozilla/5.0 (compatible; Googlebot/2.1)'));
  assert.ok(isBot(''));
  assert.ok(!isBot('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 Version/26.0 Mobile/15E148 Safari/604.1'));
});
