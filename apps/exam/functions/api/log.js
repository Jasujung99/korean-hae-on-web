import { clean, isBot } from '../../server/event.js';

const reply = (status) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

// 시험 화면의 활동 기록을 받는다. 기록하지 못해도 시험에는 영향이 없다.
export async function onRequestPost({ request, env }) {
  if (request.headers.get('Origin') !== new URL(request.url).origin) return reply(403);
  if (isBot(request.headers.get('User-Agent'))) return reply(204);
  const raw = await request.text();
  if (raw.length > 10000) return reply(413);
  let body;
  try { body = JSON.parse(raw); } catch { return reply(400); }
  const e = clean(body, request.cf?.country);
  if (!e) return reply(400);
  try {
    await env.DB.prepare('INSERT OR IGNORE INTO events (visit, n, at, exam, kind, data) VALUES (?, ?, ?, ?, ?, ?)').bind(e.visit, e.n, Date.now(), e.exam, e.kind, e.data).run();
  } catch (error) {
    console.error('log', error?.message);
    return reply(503);
  }
  return reply(204);
}
