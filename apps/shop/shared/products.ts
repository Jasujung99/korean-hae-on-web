// 파는 자료 목록. 가격은 서버가 이 표에서만 정한다(화면이 보낸 금액은 쓰지 않는다).
// 지금 것은 결제 흐름을 보려는 테스트용 상품이다. 실제 상품과 가격은 정해지면 바꾼다.

export type Product = {
  id: string;
  /** 결제창에 주문 이름으로 나간다. KG이니시스는 40바이트를 넘으면 잘라 버린다. */
  name: string;
  /** 원 */
  price: number;
  /** 패들 가격(센트). 패들에 등록한 가격과 같아야 한다. 세금은 결제창에서 더해질 수 있다. */
  usdCents: number;
  summary: string;
  format: string;
};

export const ORDER_NAME_MAX_BYTES = 40;

export const products: readonly Product[] = [
  {
    id: "vowel-writing",
    name: "한글 기본 모음 쓰기",
    price: 3900,
    usdCents: 500,
    summary: "모음이 만들어지는 원리를 보고, ㅏ ㅓ ㅗ ㅜ ㅡ ㅣ를 따라 쓰는 학습지예요.",
    format: "PDF · 결제하면 바로 받기",
  },
];

export const findProduct = (id: unknown): Product | null => products.find((item) => item.id === id) ?? null;

export type Currency = "KRW" | "USD";
export const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
export const money = (amount: number, currency: Currency) => (currency === "USD" ? `US$${(amount / 100).toFixed(2)}` : won(amount));
