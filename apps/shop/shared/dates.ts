// 화면과 메일에 적는 날짜. 모두 한국 시각으로 센다.
const KOREA = 9 * 60 * 60_000;
type Move = { years?: number; days?: number };

/** 한국 달력의 그날에서 years년, days일 뒤 */
function shift(at: Date | string, { years = 0, days = 0 }: Move): Date {
  const date = new Date(new Date(at).getTime() + KOREA);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  date.setUTCDate(date.getUTCDate() + days);
  return date;
}

export const day = (at: Date | string, move: Move = {}, language: "ko" | "en" = "ko") =>
  shift(at, move).toLocaleDateString(language === "ko" ? "ko-KR" : "en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });

/** 메일의 링크로 다시 받을 수 있는 때인지. 결제한 날부터 1년이고, 마지막 날이 끝날 때까지다. */
export function linkIsOpen(paidAt: Date, now: Date): boolean {
  const end = shift(paidAt, { years: 1 });
  end.setUTCHours(24, 0, 0, 0);
  return now.getTime() + KOREA < end.getTime();
}
