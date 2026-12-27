// 화면이 보낸 활동 한 건을 검사해 저장할 값만 남긴다. 정해 둔 모양이 아니면 null.
// 표지에 적은 이름, IP 주소, 브라우저 정보는 받지도 남기지도 않는다.
const int = (x, max) => (Number.isInteger(x) && x >= 0 && x <= max ? x : null);
const whole = (o) => (Object.values(o).includes(null) ? null : o);
const text = (x, re) => (typeof x === 'string' && re.test(x) ? x : null);

// 직접 쓴 답 { 문항 번호: 글 또는 칸마다 쓴 말 }. 모양이 다른 것은 그 문항만 뺀다.
const line = (x, max) => x.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').slice(0, max);
const wrote = (x) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return {};
  const out = {};
  for (const [no, v] of Object.entries(x).slice(0, 60)) {
    if (!/^[1-9][0-9]?$/.test(no) || no > 60) continue;
    if (typeof v === 'string') out[no] = line(v, 1000);
    else if (Array.isArray(v) && v.length <= 6 && v.every((y) => typeof y === 'string')) out[no] = v.map((y) => line(y, 60));
  }
  return out;
};

const KINDS = {
  // 들어옴. from은 바로 앞 사이트의 주소 이름만(예: www.google.com)
  visit: (d, country) => ({ device: ['phone', 'tablet', 'pc'].includes(d.device) ? d.device : 'pc', from: text(d.from, /^[a-z0-9.-]{1,100}$/) ?? '', country: text(country, /^[A-Z0-9]{2}$/) ?? '' }),
  start: () => ({}),
  // 시험 중 처음 펼친 쪽의 첫 문항 번호
  page: (d) => whole({ no: int(d.no, 60) }),
  // 시험을 끝내지 않고 나감
  leave: (d) => whole({ no: int(d.no, 60), t: int(d.t, 3600), done: int(d.done, 60) }),
  // picks: 문항마다 한 글자. 객관식은 고른 번호, 나머지는 답했으면 1, 비었으면 0
  // right: 맞음 1, 틀림 0, 직접 채점하는 쓰기는 -
  // wrote: 객관식이 아닌 문항에 쓴 답
  submit: (d) => {
    const o = whole({ late: int(d.late, 1), t: int(d.t, 3600), score: int(d.score, 100), picks: text(d.picks, /^[0-9]{1,60}$/), right: text(d.right, /^[01-]{1,60}$/) });
    return o && o.picks.length === o.right.length ? { ...o, wrote: wrote(d.wrote) } : null;
  },
  review: () => ({}),
  self: (d) => whole({ no: int(d.no, 60), n: [0, 2, 4].includes(d.n) ? d.n : null }),
  end: () => ({}),
  kofi: () => ({})
};

export function clean(body, country) {
  if (!body || typeof body !== 'object' || !Object.hasOwn(KINDS, body.kind)) return null;
  const visit = text(body.visit, /^[0-9a-f]{32}$/), exam = text(body.exam, /^[a-z0-9-]{1,20}$/), n = int(body.n, 199);
  const data = KINDS[body.kind](body.data && typeof body.data === 'object' ? body.data : {}, country);
  if (!visit || !exam || n === null || !data) return null;
  return { visit, n, exam, kind: body.kind, data: JSON.stringify(data) };
}

// 검색 로봇과 링크 미리보기는 세지 않는다. 브라우저 정보는 이 판단에만 쓰고 버린다.
export const isBot = (agent) => !agent || /bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternalhit|scrap/i.test(agent);
