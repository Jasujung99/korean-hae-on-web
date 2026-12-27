// 기록에 남길 직접 쓴 답. 객관식은 picks에 있으니 빼고, 비워 둔 문항도 뺀다.
// 표지에 적은 이름이 글 안에 그대로 있으면 지운다. 한 글자는 다른 낱말까지 지울 수 있어 그냥 둔다.
export function typed(all, ans, who) {
  const name = who.trim(), hide = (x) => (name.length > 1 ? x.replaceAll(name, '○○') : x), out = {};
  for (const q of all) {
    const v = ans[q.no];
    if (q.f === 'choice' || !v) continue;
    if (Array.isArray(v)) { if (v.some((x) => String(x).trim())) out[q.no] = v.map((x) => hide(String(x).trim()).slice(0, 60)); }
    else if (v.trim()) out[q.no] = hide(v.trim()).slice(0, 1000);
  }
  return out;
}
