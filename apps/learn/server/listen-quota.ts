// 해온 듣기 몫 계산. 서버(listen-invites.ts)와 교사 화면(People.tsx)이 같은 식을 쓴다. 다른 모듈을 끌어오지 않는다.
/** 새 듣기 링크의 처음 몫. 남은 몫이 이보다 적으면 남은 만큼만 준다. */
export const LISTEN_DEFAULT_DAILY = 10;
export const LISTEN_DEFAULT_MONTHLY = 10_000;

/** 링크 하나의 몫. 0이면 잠시 멈춤 */
export type ListenQuota = { dailyRequests: number; monthlyChars: number };

/** 모든 교사의 링크를 합친 값 */
export type ListenTotals = {
  /** 전체 한도 */
  dailyRequests: number;
  monthlyChars: number;
  /** 열린 링크들에 나눠 준 몫 */
  assignedDaily: number;
  assignedMonthly: number;
  /** 실제로 쓴 양(끊은 링크 포함) */
  usedToday: number;
  usedMonth: number;
};

/** 이 링크에 줄 수 있는 가장 큰 몫. 이미 전체를 넘겨 나눠 준 상태라도 지금 몫까지는 그대로 둘 수 있다. */
export function listenRoom(totals: ListenTotals, current: ListenQuota | null): ListenQuota {
  const daily = current?.dailyRequests ?? 0;
  const monthly = current?.monthlyChars ?? 0;
  return {
    dailyRequests: Math.max(daily, totals.dailyRequests - (totals.assignedDaily - daily)),
    monthlyChars: Math.max(monthly, totals.monthlyChars - (totals.assignedMonthly - monthly)),
  };
}

/** 새로 열 때 채워 둘 몫 */
export function listenStartQuota(totals: ListenTotals): ListenQuota {
  const room = listenRoom(totals, null);
  return {
    dailyRequests: Math.min(LISTEN_DEFAULT_DAILY, room.dailyRequests),
    monthlyChars: Math.min(LISTEN_DEFAULT_MONTHLY, room.monthlyChars),
  };
}
