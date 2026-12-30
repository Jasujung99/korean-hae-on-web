// 구매자 정보 확인. 화면과 서버가 같은 규칙을 쓴다. 휴대폰 번호는 받지 않는다(포스타트 결제창에 필요하지 않다).
// 길이는 나이스페이 포스타트의 제한이다: 이름 30바이트, 이메일 60바이트.
// https://github.com/nicepayments/nicepay-manual/blob/main/api/payment-window-server.md

export type Buyer = { name: string; email: string };
export type BuyerErrors = Partial<Record<keyof Buyer, string>>;

export const BUYER_NAME_MAX_BYTES = 30;
export const BUYER_EMAIL_MAX_BYTES = 60;
/** 영문 주소. +, -, _ 같은 기호도 받는다. */
const EMAIL = /^[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
export const byteLength = (text: string) => new TextEncoder().encode(text).length;

const text = (value: unknown) => (typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim() : "");

export function readBuyer(input: Record<string, unknown>): { buyer: Buyer; errors: BuyerErrors } {
  const name = text(input.name);
  const email = text(input.email);
  const errors: BuyerErrors = {};

  if (!name) errors.name = "이름을 적어 주세요.";
  else if (byteLength(name) > BUYER_NAME_MAX_BYTES) errors.name = "이름이 길어요. 한글 10자, 영문 30자까지 쓸 수 있어요.";

  if (!EMAIL.test(email)) errors.email = "이메일 주소를 확인해 주세요.";
  else if (byteLength(email) > BUYER_EMAIL_MAX_BYTES) errors.email = "이메일 주소가 길어요. 60자까지 쓸 수 있어요.";

  return { buyer: { name, email }, errors };
}

const COMMON = ["naver.com", "gmail.com", "hanmail.net", "daum.net", "kakao.com", "nate.com", "icloud.com", "outlook.com", "hotmail.com", "yahoo.com"];
/** 위와 한 글자만 다르지만 정말 있는 곳 */
const REAL = ["mail.com", "email.com", "ymail.com"];

/** 한 글자를 빼거나 더하거나 바꾸거나, 이웃한 두 글자를 바꿔 적은 것인지 */
function oneSlip(a: string, b: string): boolean {
  let start = 0;
  while (start < Math.min(a.length, b.length) && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < Math.min(a.length, b.length) - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  const [x, y] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && y.length === 2 && x[0] === y[1] && x[1] === y[0]);
}

/** 많이 쓰는 메일 주소를 잘못 적은 것 같으면 고친 주소. gmial.com이면 gmail.com */
export function suggestEmail(email: string): string | null {
  const [name, domain = ""] = email.split("@");
  const host = domain.toLowerCase();
  if (!name || COMMON.includes(host) || REAL.includes(host)) return null;
  const meant = COMMON.find((item) => oneSlip(host, item));
  return meant ? `${name}@${meant}` : null;
}
