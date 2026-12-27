import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, test } from 'node:test';
import { onRequestPost } from '../functions/api/subscribe.js';
import { clean } from '../server/event.js';
import { check, countSignup, due, takeTurn } from '../server/subscribe.js';

const SITE = 'https://exam.haeonkorean.com', HOUR = 3600 * 1000;
const good = { email: 'Reader@Example.com ', exam: 'jcj-2', version: 'v1', privacy: true, marketing: true };
const real = { fetch: globalThis.fetch, error: console.error };
afterEach(() => { globalThis.fetch = real.fetch; console.error = real.error; });

// D1 대신 메모리 SQLite에 실제 migrations 파일을 적용해 쓴다
function d1() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0002_mail_turns.sql', import.meta.url), 'utf8'));
  return {
    prepare: (sql) => ({ bind: (...v) => ({ first: async () => db.prepare(sql).get(...v) ?? null, run: async () => db.prepare(sql).run(...v) }) }),
    signups: () => db.prepare('SELECT day, n FROM mail_signups ORDER BY day').all().map((r) => [r.day, r.n])
  };
}

// 해움 폼으로만 들어온 줄에서 비어 있는 칸
const EMPTY = { '동의 문구 버전': { rich_text: [] }, 'Reach 상태': { select: null }, 'Reach 시각': { date: null }, 'Reach 횟수': { number: null } };

// 가짜 노션과 가짜 Reach. 실제 주소로는 아무것도 나가지 않는다.
function world({ notion = 200, reach = 200, env = {} } = {}) {
  const w = { rows: [], sent: [], logs: [], notion, reach, env: { DB: d1(), NOTION_TOKEN: 'n-key', NOTION_DATA_SOURCE: 'ds', REACH_TOKEN: 'r-key', REACH_PROFILE: 'pf', REACH_TAG: 'tag', ...env } };
  console.error = (...x) => w.logs.push(x.join(' '));
  globalThis.fetch = async (url, { method, body, headers }) => {
    const d = JSON.parse(body), at = new URL(url);
    if (at.host === 'developers.hostinger.com') {
      assert.equal(at.pathname, '/api/reach/v1/profiles/pf/contacts');
      assert.equal(headers.Authorization, 'Bearer r-key');
      // 넘기기 전에 이미 '대기'로 적혀 있어야 한다
      assert.equal(w.rows.find((r) => r.p.Email.email === d.email).p['Reach 상태'].select.name, '대기');
      w.sent.push(d);
      if (w.reach === 'timeout') throw new DOMException('reader@example.com', 'TimeoutError');
      return Response.json({ message: d.email }, { status: w.reach });
    }
    assert.equal(at.host, 'api.notion.com');
    assert.equal(headers.Authorization, 'Bearer n-key');
    if (w.notion !== 200) return Response.json({ message: 'reader@example.com 오류' }, { status: w.notion });
    if (at.pathname === '/v1/data_sources/ds/query') {
      const hit = w.rows.filter((r) => r.p.Email.email === d.filter.email.equals);
      return Response.json({ results: hit.map((r) => ({ id: r.id, properties: { ...EMPTY, ...r.p } })) });
    }
    const p = Object.fromEntries(Object.entries(d.properties).map(([k, v]) => [k, v.rich_text ? { rich_text: v.rich_text.map((t) => ({ plain_text: t.text.content })) } : v]));
    if (method === 'POST') { const id = 'row' + w.rows.length; w.rows.push({ id, p }); return Response.json({ id }); }
    Object.assign(w.rows.find((r) => at.pathname === '/v1/pages/' + r.id).p, p);
    return Response.json({});
  };
  w.post = async (body, origin = SITE) => {
    const later = [];
    const res = await onRequestPost({ request: new Request(SITE + '/api/subscribe', { method: 'POST', headers: { Origin: origin }, body: typeof body === 'string' ? body : JSON.stringify(body) }), env: w.env, waitUntil: (p) => later.push(p) });
    await Promise.all(later);
    return [res.status, await res.json()];
  };
  w.state = (i = 0) => [w.rows[i].p['Reach 상태'].select.name, w.rows[i].p['Reach 횟수'].number];
  return w;
}

test('이메일 모양과 두 동의를 검사한다', () => {
  assert.deepEqual(check(good), { email: 'reader@example.com', place: 'haeon-exam-jcj-2', version: 'v1' });
  for (const email of ['a+b@mail.example.co.kr', "o'neil_1@example.com", 'x@xn--9t4b11yi5a.xn--3e0b707e']) assert.equal(check({ ...good, email }).email, email);
  for (const email of [undefined, 5, '', 'a@b', 'a b@example.com', 'a@example..com', '.a@example.com', 'a.@example.com', 'a@-example.com', 'a@example.com, b@example.com', '홍길동@example.com', 'a@example.c', 'a'.repeat(65) + '@example.com', 'a@' + 'b.'.repeat(100) + 'com']) assert.deepEqual(check({ ...good, email }), { error: 'email' }, String(email));
  for (const d of [{ privacy: false }, { marketing: undefined }, { privacy: 'true' }]) assert.deepEqual(check({ ...good, ...d }), { error: 'consent' });
  for (const d of [{ version: 'v0' }, { exam: 'toString' }, { exam: undefined }]) assert.deepEqual(check({ ...good, ...d }), { error: 'request' });
  assert.deepEqual(check(null), { error: 'request' });
});

test('노션에 동의 기록과 함께 저장하고 Reach로 넘긴다', async () => {
  const w = world(), before = Date.now();
  assert.deepEqual(await w.post(good), [200, { ok: true }]);
  const p = w.rows[0].p;
  assert.equal(p.Email.email, 'reader@example.com');
  assert.equal(p.Source.select.name, 'haeon-exam-jcj-2');
  for (const k of ['수집·이용 동의', '소식 수신 동의']) { assert.equal(p[k].checkbox, true); assert.ok(Date.parse(p[k + ' 시각'].date.start) >= before); }
  assert.equal(p['동의 문구 버전'].rich_text[0].plain_text, 'v1');
  assert.deepEqual(w.state(), ['넘김', 1]);
  assert.deepEqual(w.sent, [{ email: 'reader@example.com', tag_uuids: ['tag'] }]);
});

test('이미 있는 주소도 응답이 같고, 하루 안에는 다시 넘기지 않으며 처음 동의 기록을 지킨다', async () => {
  const w = world();
  const first = await w.post(good), then = w.rows[0].p['수집·이용 동의 시각'].date.start = '2026-01-01T00:00:00.000Z';
  assert.deepEqual(await w.post(good), first);
  assert.equal(w.rows.length, 1);
  assert.equal(w.sent.length, 1);
  assert.equal(w.rows[0].p['수집·이용 동의 시각'].date.start, then);
  w.rows[0].p['동의 문구 버전'].rich_text[0].plain_text = 'v0';
  await w.post(good);
  assert.notEqual(w.rows[0].p['수집·이용 동의 시각'].date.start, then);
  assert.equal(w.rows[0].p['동의 문구 버전'].rich_text[0].plain_text, 'v1');
});

test('해움 구독자가 해온에 신청하면 그 줄에 동의를 적고 출처는 해움으로 둔다', async () => {
  const w = world();
  w.rows.push({ id: 'haeum', p: { Email: { email: 'reader@example.com' }, Source: { select: { name: 'haeum-homepage' } }, LastSeen: { date: { start: '2026-01-01T00:00:00.000Z' } } } });
  await w.post({ ...good, email: 'other@example.com' });
  assert.ok(!('Reach 상태' in w.rows[0].p));
  assert.deepEqual(await w.post(good), [200, { ok: true }]);
  await w.post(good);
  assert.equal(w.rows.length, 2);
  const p = w.rows[0].p;
  assert.equal(p.Source.select.name, 'haeum-homepage');
  assert.equal(p['소식 수신 동의'].checkbox, true);
  assert.equal(p['동의 문구 버전'].rich_text[0].plain_text, 'v1');
  assert.deepEqual(w.state(), ['넘김', 1]);
  assert.equal(w.sent.length, 2);
  assert.equal(w.env.DB.signups().reduce((s, [, n]) => s + n, 0), 2);
});

test('같은 주소는 하루 간격으로 모두 세 번까지만 넘긴다', async () => {
  const w = world();
  for (let i = 0; i < 5; i++) { await w.post(good); w.rows[0].p['Reach 시각'].date.start = new Date(Date.now() - 25 * HOUR).toISOString(); }
  assert.equal(w.sent.length, 3);
  const now = Date.now(), row = { state: '넘김', at: now - 23 * HOUR, count: 1 };
  assert.ok(!due(row, now));
  assert.ok(due({ ...row, at: now - 24 * HOUR }, now));
  assert.ok(due({ ...row, state: '실패' }, now));
});

test('주소를 바꿔 가며 보내도 하루 서른 번에서 멈추고 신청은 남는다', async () => {
  const w = world();
  await Promise.all(Array.from({ length: 35 }, (_, i) => w.post({ ...good, email: `r${i}@example.com` })));
  assert.equal(w.rows.length, 35);
  assert.equal(w.sent.length, 30);
  assert.equal(w.rows.filter((r) => r.p['Reach 상태'].select.name === '대기').length, 5);
  const db = d1(), day = Date.UTC(2026, 0, 1);
  for (let i = 0; i < 30; i++) assert.ok(await takeTurn(db, day));
  assert.ok(!(await takeTurn(db, day + 23 * HOUR)));
  assert.ok(await takeTurn(db, day + 24 * HOUR));
});

test('Reach가 실패해도 신청은 남고 응답은 같다', async () => {
  for (const [reach, state] of [[422, ['실패', 0]], [429, ['실패', 0]], [500, ['대기', 1]], ['timeout', ['대기', 1]]]) {
    const w = world({ reach });
    assert.deepEqual(await w.post(good), [200, { ok: true }]);
    assert.deepEqual(w.state(), state, String(reach));
    assert.ok(w.logs.length && !w.logs.join().includes('reader'), w.logs.join());
  }
  // 받지 않은 것이 분명하면 다시 신청했을 때 바로 넘긴다
  const w = world({ reach: 401 });
  await w.post(good);
  w.reach = 200;
  await w.post(good);
  assert.deepEqual(w.state(), ['넘김', 1]);
});

test('Reach 키가 없으면 노션에만 남긴다', async () => {
  const w = world({ env: { REACH_TOKEN: '' } });
  assert.deepEqual(await w.post(good), [200, { ok: true }]);
  assert.deepEqual(w.state(), ['대기', 0]);
  assert.equal(w.sent.length, 0);
});

test('노션에 저장하지 못하면 넘기지 않고, 오류 내용을 내보내지 않는다', async () => {
  for (const notion of [400, 401, 429, 503]) {
    const w = world({ notion });
    assert.deepEqual(await w.post(good), [503, { error: 'unavailable' }]);
    assert.equal(w.sent.length, 0);
    assert.deepEqual(w.logs, ['subscribe notion ' + notion]);
  }
  assert.deepEqual(await world({ env: { NOTION_TOKEN: '' } }).post(good), [503, { error: 'unavailable' }]);
});

test('다른 출처와 엉뚱한 요청은 저장하기 전에 거른다', async () => {
  const w = world();
  assert.deepEqual(await w.post(good, 'https://example.com'), [403, { error: 'origin' }]);
  assert.deepEqual(await w.post('{'), [400, { error: 'request' }]);
  assert.deepEqual(await w.post('null'), [400, { error: 'request' }]);
  assert.deepEqual(await w.post({ ...good, extra: 'x'.repeat(1000) }), [413, { error: 'request' }]);
  assert.deepEqual(await w.post({ ...good, email: 'x' }), [400, { error: 'email' }]);
  assert.equal(w.rows.length + w.sent.length, 0);
});

test('처음 들어온 주소만 한국 날짜로 센다', async () => {
  const w = world(), total = () => w.env.DB.signups().reduce((s, [, n]) => s + n, 0);
  await w.post(good);
  await w.post(good);
  assert.equal(total(), 1);
  // Reach로 넘기지 못해도 신청은 신청이다
  w.reach = 500;
  await w.post({ ...good, email: 'other@example.com' });
  assert.equal(total(), 2);
  await w.post({ ...good, email: 'x' });
  w.notion = 503;
  await w.post({ ...good, email: 'third@example.com' });
  assert.equal(total(), 2);
  const db = d1();
  for (const at of [Date.UTC(2026, 0, 1, 14, 59), Date.UTC(2026, 0, 1, 15), Date.UTC(2026, 0, 2, 14, 59)]) await countSignup(db, at);
  assert.deepEqual(db.signups(), [['2026-01-01', 1], ['2026-01-02', 2]]);
});

test('세지 못해도 신청은 성공이고 Reach로도 넘어간다', async () => {
  const w = world(), db = w.env.DB;
  w.env.DB = { prepare: (sql) => { if (sql.includes('mail_signups')) throw new Error('reader@example.com'); return db.prepare(sql); } };
  assert.deepEqual(await w.post(good), [200, { ok: true }]);
  assert.deepEqual(w.state(), ['넘김', 1]);
  assert.deepEqual(w.logs, ['subscribe Error']);
});

test('세는 일과 넘기는 일은 응답을 기다리게 하지 않는다', async () => {
  const w = world(), never = new Promise(() => {});
  w.env.DB = { prepare: () => ({ bind: () => ({ first: () => never, run: () => never }) }) };
  const later = [];
  const res = await onRequestPost({ request: new Request(SITE + '/api/subscribe', { method: 'POST', headers: { Origin: SITE }, body: JSON.stringify(good) }), env: w.env, waitUntil: (p) => later.push(p) });
  assert.equal(res.status, 200);
  assert.equal(later.length, 2);
});

test('화면은 신청을 활동 기록으로 보낼 수 없다', () => {
  assert.equal(clean({ visit: 'a'.repeat(32), n: 3, exam: 'jcj-2', kind: 'mail', data: {} }), null);
});
