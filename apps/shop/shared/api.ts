// 화면과 서버가 주고받는 모양.
import type { Currency, Product } from "./products.ts";

/** fake: 키 없이 가짜 결제창. test: 포트원 테스트 채널. 실제 결제(live)는 아직 없다. */
export type PayMode = "fake" | "test";

/**
 * waiting: 결제 기록이 없거나 끝나지 않음. paid: 확인 끝. failed: 결제 실패.
 * cancelled: 취소되거나 전액 환불됨(일부 환불은 paid 그대로). mismatch: 결제는 됐지만 주문과 달라 자료를 열지 않음.
 */
export type OrderStatus = "waiting" | "paid" | "failed" | "cancelled" | "mismatch";

export type OrderView = { id: string; productId: string; name: string; amount: number; currency: Currency; status: OrderStatus; /** 주문한 때(ISO) */ createdAt: string; /** 결제한 때(ISO) */ paidAt: string | null };

/**
 * ready: 보내기 전. sending: 보내는 중. accepted: 메일 서버가 받음(도착은 아님). failed: 보내지 못함.
 * unknown: 답을 못 받아 갔는지 모름. skipped: 그사이 주문이 바뀌어 보낼 필요가 없음.
 */
export type MailStatus = "ready" | "sending" | "accepted" | "failed" | "unknown" | "skipped";

/** 주문 확인 메일. to는 패들 주문이면 없다(패들 결제창에서 받는다). */
export type MailView = { status: MailStatus; to: string | null; canResend: boolean };

/** 고를 수 있는 결제사. blockedCards는 테스트에서 안 되는 카드. */
export type PayChannel = { id: string; name: string; blockedCards: string; kind: "portone" | "nicepay" | "paddle" };

export type ShopView = { mode: PayMode; products: readonly Product[]; channels: PayChannel[] };

/** 결제창을 여는 데 필요한 값. storeId와 channelKey는 화면에 나와도 되는 값이다. */
export type PortOneRequest = {
  kind: "portone";
  storeId: string;
  channelKey: string;
  paymentId: string;
  orderName: string;
  totalAmount: number;
  customer: { fullName: string; email: string };
};

/** 나이스페이 포스타트(직접 연결). clientKey는 화면에 나와도 되는 값이다. */
export type NicePayRequest = {
  kind: "nicepay";
  clientKey: string;
  paymentId: string;
  orderName: string;
  totalAmount: number;
  /** 카드 인증 결과를 받는 우리 서버 주소 */
  returnUrl: string;
  customer: PortOneRequest["customer"];
};

/** 패들은 서버가 거래를 먼저 만들고 화면은 그 번호로 창만 연다. clientToken은 화면에 나와도 되는 값이다. */
export type PayRequest = PortOneRequest | NicePayRequest | { kind: "paddle"; paymentId: string; transactionId: string; clientToken: string };
