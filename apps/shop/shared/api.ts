// 화면과 서버가 주고받는 모양.
import type { Product } from "./products.ts";

/** fake: 키 없이 가짜 결제창. test: 포트원 테스트 채널. 실제 결제(live)는 아직 없다. */
export type PayMode = "fake" | "test";

/**
 * waiting: 결제 기록이 없거나 끝나지 않음. paid: 확인 끝. failed: 결제 실패.
 * cancelled: 취소·환불됨. mismatch: 결제는 됐지만 주문과 달라 자료를 열지 않음.
 */
export type OrderStatus = "waiting" | "paid" | "failed" | "cancelled" | "mismatch";

export type OrderView = { id: string; productId: string; name: string; amount: number; status: OrderStatus };

/** 고를 수 있는 결제사. blockedCards는 테스트에서 안 되는 카드. */
export type PayChannel = { id: string; name: string; blockedCards: string };

export type ShopView = { mode: PayMode; products: readonly Product[]; channels: PayChannel[] };

/** 결제창을 여는 데 필요한 값. storeId와 channelKey는 화면에 나와도 되는 값이다. */
export type PayRequest = {
  storeId: string;
  channelKey: string;
  paymentId: string;
  orderName: string;
  totalAmount: number;
  customer: { fullName: string; phoneNumber: string; email: string };
};
