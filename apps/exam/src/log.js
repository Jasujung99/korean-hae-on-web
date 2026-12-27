// 활동 기록을 보낸다. 이름과 직접 쓴 답은 보내지 않는다. 실패해도 시험은 그대로 이어진다.
// visit은 화면을 열 때마다 새로 만들고 기기에 저장하지 않는다. 같은 사람이 다시 와도 이어 볼 수 없다.
const EXAM = 'jcj-2';
let visit = '', n = 0;

export function log(kind, data = {}) {
  try {
    visit ||= [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join('');
    fetch('/api/log', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visit, n: n++, exam: EXAM, kind, data }) }).catch(() => {});
  } catch { /* 기록은 없어도 된다 */ }
}

export function arrival() {
  const touch = matchMedia('(pointer: coarse)').matches, small = Math.min(screen.width, screen.height) < 600;
  let from = '';
  try { from = new URL(document.referrer).hostname; } catch { /* 주소를 바로 연 경우 */ }
  return { device: touch ? (small ? 'phone' : 'tablet') : 'pc', from: from === location.hostname ? '' : from };
}
