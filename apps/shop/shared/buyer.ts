// 구매자 정보 확인. 화면과 서버가 같은 규칙을 쓴다.
// KG이니시스 PC 결제창은 이름·전화번호·이메일이 모두 있어야 열리고, 이름은 30바이트까지, 이메일 기호는 @와 .만 받는다.
// https://developers.portone.io/opi/ko/integration/pg/v2/inicis-v2?v=v2

export type Buyer = { name: string; email: string; phone: string };
export type BuyerErrors = Partial<Record<keyof Buyer, string>>;

export const BUYER_NAME_MAX_BYTES = 30;
export const byteLength = (text: string) => new TextEncoder().encode(text).length;

const text = (value: unknown) => (typeof value === "string" ? value.normalize("NFC").replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim() : "");

export function readBuyer(input: Record<string, unknown>): { buyer: Buyer; errors: BuyerErrors } {
  const name = text(input.name);
  const email = text(input.email);
  const phone = text(input.phone).replace(/^\+82[\s-]*0?/, "0").replace(/\D/g, "");
  const errors: BuyerErrors = {};

  if (!name) errors.name = "이름을 적어 주세요.";
  else if (byteLength(name) > BUYER_NAME_MAX_BYTES) errors.name = "이름이 길어요. 한글 10자, 영문 30자까지 쓸 수 있어요.";

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "이메일 주소를 확인해 주세요.";
  else if (!/^[A-Za-z0-9.]+@[A-Za-z0-9.]+$/.test(email)) errors.email = "결제창이 +, -, _ 같은 기호가 든 이메일을 받지 않아요. 다른 주소를 적어 주세요.";

  if (!/^0\d{8,10}$/.test(phone)) errors.phone = "전화번호를 확인해 주세요.";

  return { buyer: { name, email, phone }, errors };
}
