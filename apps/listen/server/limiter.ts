// 짧은 시간 몰림 막기. isolate 메모리에서만 센다(워커 isolate가 여럿이면 따로 센다).
// 돈이 드는 한도는 DB의 달 한도(listen_reserve_chars)가 지킨다. 이것은 공유 TTS 키의 분당·하루 요청 수를 아끼는 보조 장치다.

export function createWindowLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const since = now() - windowMs;
    const list = (hits.get(key) ?? []).filter((time) => time > since);
    if (list.length >= limit) {
      hits.set(key, list);
      return false;
    }
    list.push(now());
    hits.set(key, list);
    if (hits.size > 5000) {
      for (const [other, times] of hits) if (!times.some((time) => time > since)) hits.delete(other);
      // 모두 살아 있어도 크기를 묶는다(가장 먼저 들어온 열쇠부터 지운다).
      while (hits.size > 5000) hits.delete(hits.keys().next().value!);
    }
    return true;
  };
}
