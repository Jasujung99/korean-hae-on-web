// 뉴스레터 신청 표(노션). 칸 이름은 README의 '노션 표'와 똑같아야 한다.
// 오류에는 상태 번호만 담는다. 노션이 돌려준 내용에는 이메일이 들어 있을 수 있다.
async function call(env, method, path, body) {
  const res = await fetch('https://api.notion.com/v1/' + path, {
    method, signal: AbortSignal.timeout(10000), body: JSON.stringify(body),
    headers: { Authorization: 'Bearer ' + env.NOTION_TOKEN, 'Notion-Version': '2026-03-11', 'Content-Type': 'application/json' }
  });
  if (!res.ok) throw new Error('notion ' + res.status);
  return res.json();
}

const date = (ms) => ({ date: { start: new Date(ms).toISOString() } });
const consent = (a, now) => ({
  '수집·이용 동의': { checkbox: true }, '수집·이용 동의 시각': date(now),
  '소식 수신 동의': { checkbox: true }, '소식 수신 동의 시각': date(now),
  '동의 문구 버전': { rich_text: [{ type: 'text', text: { content: a.version } }] }
});

// 주소 하나에 한 줄. fresh는 처음 들어온 주소라는 뜻이다. 다시 신청하면 마지막 신청 시각만 고치고, 동의 기록은 문구 버전이 바뀌었을 때만 새로 적는다.
export async function save(env, a, now) {
  const found = await call(env, 'POST', `data_sources/${env.NOTION_DATA_SOURCE}/query`, {
    filter: { property: '이메일', email: { equals: a.email } },
    sorts: [{ timestamp: 'created_time', direction: 'ascending' }], page_size: 1
  });
  const page = found.results[0];
  if (!page) {
    const made = await call(env, 'POST', 'pages', {
      parent: { type: 'data_source_id', data_source_id: env.NOTION_DATA_SOURCE },
      properties: {
        '신청한 곳': { title: [{ type: 'text', text: { content: a.place } }] }, '이메일': { email: a.email },
        ...consent(a, now), '마지막 신청': date(now), 'Reach 상태': { select: { name: '대기' } }, 'Reach 횟수': { number: 0 }
      }
    });
    return { id: made.id, fresh: true, state: '대기', at: 0, count: 0 };
  }
  const p = page.properties, version = p['동의 문구 버전'].rich_text.map((t) => t.plain_text).join('');
  await call(env, 'PATCH', 'pages/' + page.id, { properties: { ...(version === a.version ? {} : consent(a, now)), '마지막 신청': date(now) } });
  return { id: page.id, fresh: false, state: p['Reach 상태'].select?.name ?? '대기', at: Date.parse(p['Reach 시각'].date?.start ?? '') || 0, count: p['Reach 횟수'].number ?? 0 };
}

export const mark = (env, id, state, count, now) => call(env, 'PATCH', 'pages/' + id, {
  properties: { 'Reach 상태': { select: { name: state } }, 'Reach 횟수': { number: count }, 'Reach 시각': date(now) }
});
