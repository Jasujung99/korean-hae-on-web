// 구매자 정보 확인. 화면과 서버가 같은 규칙을 쓴다. 휴대폰 번호는 받지 않는다(포스타트 결제창에 필요하지 않다).
// 길이는 나이스페이 포스타트의 제한이다: 이름 30바이트, 이메일 60바이트.
// https://github.com/nicepayments/nicepay-manual/blob/main/api/payment-window-server.md

export type Buyer = { name: string; email: string };
export type BuyerErrors = Partial<Record<keyof Buyer | "payer", string>>;

export const BUYER_NAME_MAX_BYTES = 30;
export const BUYER_EMAIL_MAX_BYTES = 60;
/** 계좌이체와 페이팔에는 카드 결제창의 제한이 없다. DB의 제한만 지킨다. */
const LONG_NAME = 60;
const LONG_EMAIL = 254;
/** 영문 주소. +, -, _ 같은 기호도 받는다. */
const EMAIL = /^[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;
export const byteLength = (text: string) => new TextEncoder().encode(text).length;

const text = (value: unknown) => (typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim() : "");

const nameError = (label: string, name: string, max: number) =>
  !name ? `${label}을 적어 주세요.` : byteLength(name) > max ? `${label}이 길어요. 한글 ${max / 3}자, 영문 ${max}자까지 쓸 수 있어요.` : "";
const emailError = (email: string, max: number) =>
  !EMAIL.test(email) ? "이메일 주소를 확인해 주세요." : byteLength(email) > max ? `이메일 주소가 길어요. ${max}자까지 쓸 수 있어요.` : "";
/** 빈 글은 문제가 없다는 뜻이라 뺀다. */
const only = (errors: BuyerErrors) => Object.fromEntries(Object.entries(errors).filter(([, message]) => message)) as BuyerErrors;

/** 카드 주문 */
export function readBuyer(input: Record<string, unknown>): { buyer: Buyer; errors: BuyerErrors } {
  const buyer = { name: text(input.name), email: text(input.email) };
  return { buyer, errors: only({ name: nameError("이름", buyer.name, BUYER_NAME_MAX_BYTES), email: emailError(buyer.email, BUYER_EMAIL_MAX_BYTES) }) };
}

/** 계좌이체 주문. payer는 통장에 찍힐 이름이다. */
export function readBankBuyer(input: Record<string, unknown>): { buyer: Buyer; payer: string; errors: BuyerErrors } {
  const buyer = { name: text(input.name), email: text(input.email) };
  const payer = text(input.payer);
  return { buyer, payer, errors: only({ name: nameError("이름", buyer.name, LONG_NAME), payer: nameError("입금자 이름", payer, LONG_NAME), email: emailError(buyer.email, LONG_EMAIL) }) };
}

/** 페이팔 주문. 이메일만 받는다. */
export function readEmail(value: unknown): string | null {
  const email = text(value);
  return emailError(email, LONG_EMAIL) ? null : email;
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
