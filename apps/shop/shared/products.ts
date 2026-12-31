// 파는 자료 목록. 가격은 서버가 이 표에서만 정한다(화면이 보낸 금액은 쓰지 않는다).
// 상품 설명 글은 src/content/workbook.json에 있다.

export type Product = {
  id: string;
  /** 결제창에 주문 이름으로 나간다. KG이니시스는 40바이트를 넘으면 잘라 버린다. */
  name: string;
  /** 원 */
  price: number;
  /** 달러 가격(센트). 패들로 팔 때는 패들에 등록한 가격과 같아야 하고, 세금이 포함된 가격이어야 한다. */
  usdCents: number;
  /** 페이팔 영수증에 나가는 영어 이름 */
  nameEn: string;
};

export const ORDER_NAME_MAX_BYTES = 40;

export const products: readonly Product[] = [
  {
    id: "hangul-workbook",
    name: "한글 쓰기 워크북",
    price: 11900,
    usdCents: 1200,
    nameEn: "Hangul Writing Workbook",
  },
];

/** 상품 하나에 종이 크기만 다른 파일 두 개 */
export const papers = ["a4", "letter"] as const;
export type Paper = (typeof papers)[number];
export const paperName: Record<Paper, string> = { a4: "A4", letter: "Letter" };
export const findPaper = (value: unknown): Paper | null => papers.find((item) => item === value) ?? null;

export const findProduct = (id: unknown): Product | null => products.find((item) => item.id === id) ?? null;

export type Currency = "KRW" | "USD";
export const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;
export const money = (amount: number, currency: Currency) => (currency === "USD" ? `US$${(amount / 100).toFixed(amount % 100 ? 2 : 0)}` : won(amount));
