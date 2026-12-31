// 해외에서 첫 화면("/")으로 들어오면 영어 화면("/en")으로 보낸다. 나라는 저장하지 않는다.

/** 보낼 주소. 그대로 두면 null. 나라를 모르면 해외로 본다. */
export function englishEntry(request: Request, country: string | null | undefined): string | null {
  const url = new URL(request.url);
  const koreanChosen = url.searchParams.get("lang") === "ko" || request.headers.get("sec-fetch-site") === "same-origin";
  return country === "KR" || koreanChosen ? null : `/en${url.search}`;
}
