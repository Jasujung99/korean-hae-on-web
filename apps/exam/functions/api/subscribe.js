import { mark, save } from '../../server/notion.js';
import { add } from '../../server/reach.js';
import { check, countSignup, due, takeTurn } from '../../server/subscribe.js';

const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
// 기록에는 단계와 상태 번호만 남긴다. 이메일과 요청 내용은 남기지 않는다.
const note = (error) => console.error('subscribe', /^(notion|reach) \d+$/.test(error?.message) ? error.message : error?.name);

// 뉴스레터 신청을 받는다. 노션에 저장되면 신청은 끝난 것이고, 신청 수를 세고 Reach로 넘기는 일은 응답한 뒤에 한다.
// 그래서 이미 있는 주소인지, 메일이 나갔는지는 응답에 드러나지 않는다.
export async function onRequestPost({ request, env, waitUntil }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403, { error: 'origin' });
  const raw = await request.text();
  if (raw.length > 1000) return reply(413, { error: 'request' });
  let body;
  try { body = JSON.parse(raw); } catch { return reply(400, { error: 'request' }); }
  const a = check(body);
  if (a.error) return reply(400, a);
  if (!env.NOTION_TOKEN || !env.NOTION_DATA_SOURCE) return reply(503, { error: 'unavailable' });
  const now = Date.now();
  let row;
  try { row = await save(env, a, now); } catch (error) {
    note(error);
    return reply(503, { error: 'unavailable' });
  }
  if (row.fresh) waitUntil(countSignup(env.DB, now).catch(note));
  waitUntil(handOver(env, a.email, row).catch(note));
  return reply(200, { ok: true });
}

// 보내기 전에 '대기'와 횟수를 먼저 적는다. 중간에 끊겨도 표에는 '대기'로 남아 다시 볼 대상이 된다.
async function handOver(env, email, row) {
  const now = Date.now();
  if (!env.REACH_TOKEN || !env.REACH_PROFILE || !due(row, now) || !(await takeTurn(env.DB, now))) return;
  await mark(env, row.id, '대기', row.count + 1, now);
  if (await add(env, email)) await mark(env, row.id, '넘김', row.count + 1, now);
  else await mark(env, row.id, '실패', row.count, now);
}
