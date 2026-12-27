// 신청한 주소를 Hostinger Reach에 넣는다. 더블 옵트인이 켜져 있으면 Reach가 확인 메일을 보낸다.
// true: 받음, false: 받지 않음(메일이 나가지 않은 것이 분명함). 결과를 알 수 없으면 오류를 던진다.
export async function add(env, email) {
  const res = await fetch(`https://developers.hostinger.com/api/reach/v1/profiles/${env.REACH_PROFILE}/contacts`, {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { Authorization: 'Bearer ' + env.REACH_TOKEN, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email, ...(env.REACH_TAG ? { tag_uuids: [env.REACH_TAG] } : {}) })
  });
  if (res.status >= 500) throw new Error('reach ' + res.status);
  if (!res.ok) console.error('subscribe', 'reach ' + res.status);
  return res.ok;
}
