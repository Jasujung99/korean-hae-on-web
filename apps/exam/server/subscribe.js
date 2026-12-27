// 뉴스레터 신청 한 건을 검사하고, 확인 메일을 내보내도 되는지 정한다. 요청과 응답 모양은 README의 '뉴스레터 신청'.

// 신청을 받는 시험. 값은 노션 표의 Source에 적힌다. 시험을 더하면 여기에도 더한다.
const PLACES = { 'jcj-2': 'haeon-exam-jcj-2' };
// 화면에 보여 준 동의 문구의 버전. 문구를 고치면 새 버전을 더하고 README에 문구를 그대로 남긴다.
const VERSIONS = ['v1'];

const EMAIL = /^(?=.{1,64}@)[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;

// 맞으면 저장할 값, 아니면 { error }
export function check(body) {
  const place = Object.hasOwn(PLACES, body?.exam) ? PLACES[body.exam] : null;
  if (!place || !VERSIONS.includes(body.version)) return { error: 'request' };
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 200 || !EMAIL.test(email)) return { error: 'email' };
  if (body.privacy !== true || body.marketing !== true) return { error: 'consent' };
  return { email, place, version: body.version };
}

const DAY = 24 * 3600 * 1000, PER_ADDRESS = 3, PER_DAY = 30;

// 같은 주소에는 하루에 한 번, 모두 세 번까지만 넘긴다. count는 확인 메일이 나갔을 수 있는 횟수.
// 실패는 Reach가 받지 않은 것이 분명한 경우라 횟수와 간격을 따지지 않는다.
export const due = (row, now) => row.state === '실패' || row.count === 0 || (row.count < PER_ADDRESS && now - row.at >= DAY);

// 주소를 바꿔 가며 보내는 것까지 막으려고 하루 전체 횟수도 센다. 날짜와 횟수만 남는다.
export async function takeTurn(db, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  const row = await db.prepare('INSERT INTO mail_turns (day, n) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET n = n + 1 WHERE n < ? RETURNING n').bind(day, PER_DAY).first();
  return row !== null;
}

// 대시보드에 보여 줄 신청 수. 한국 날짜마다 횟수만 더한다.
export async function countSignup(db, now) {
  const day = new Date(now + 9 * 3600 * 1000).toISOString().slice(0, 10);
  await db.prepare('INSERT INTO mail_signups (day, n) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET n = n + 1').bind(day).run();
}
