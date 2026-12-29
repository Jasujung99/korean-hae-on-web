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
