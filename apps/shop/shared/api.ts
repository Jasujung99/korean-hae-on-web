// 화면과 서버가 주고받는 모양.
import type { Currency, Product } from "./products.ts";

/** fake: 키 없이 가짜 결제창. test: 포트원 테스트 채널. 실제 결제(live)는 아직 없다. */
export type PayMode = "fake" | "test";

/**
 * waiting: 결제 기록이 없거나 끝나지 않음. paid: 확인 끝. failed: 결제 실패.
 * cancelled: 취소되거나 전액 환불됨(일부 환불은 paid 그대로). mismatch: 결제는 됐지만 주문과 달라 자료를 열지 않음.
 */
export type OrderStatus = "waiting" | "paid" | "failed" | "cancelled" | "mismatch";

export type OrderView = { id: string; productId: string; name: string; amount: number; currency: Currency; status: OrderStatus; /** 주문한 때(ISO) */ createdAt: string };

/** 고를 수 있는 결제사. blockedCards는 테스트에서 안 되는 카드. */
export type PayChannel = { id: string; name: string; blockedCards: string; kind: "portone" | "paddle" };

/** 접속한 곳. 처음에 보여 줄 가격만 고른다. 나라를 모르면 abroad. */
export type Place = "korea" | "abroad";

export type ShopView = { mode: PayMode; products: readonly Product[]; channels: PayChannel[]; place: Place };

/** 처음에 보여 줄 결제 방법. 해외에서는 달러(패들), 한국에서는 원(포트원). 한쪽만 있으면 있는 쪽. */
export const firstChannel = ({ channels, place }: ShopView): PayChannel | undefined =>
  channels.find((item) => (item.kind === "paddle") === (place === "abroad")) ?? channels[0];

/** 결제창을 여는 데 필요한 값. storeId와 channelKey는 화면에 나와도 되는 값이다. */
export type PortOneRequest = {
  kind: "portone";
  storeId: string;
  channelKey: string;
  paymentId: string;
  orderName: string;
  totalAmount: number;
  customer: { fullName: string; phoneNumber: string; email: string };
};

/** 패들은 서버가 거래를 먼저 만들고 화면은 그 번호로 창만 연다. clientToken은 화면에 나와도 되는 값이다. */
export type PayRequest = PortOneRequest | { kind: "paddle"; paymentId: string; transactionId: string; clientToken: string };
