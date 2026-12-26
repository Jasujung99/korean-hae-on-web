// 포트원이 알려 준 결제가 우리 주문과 맞는지 본다. 화면이 알려 준 결과는 믿지 않는다.
import type { OrderStatus } from "../shared/api.ts";
import type { Order } from "./orders.ts";
import type { PortOnePayment } from "./portone.ts";

export type Expected = { storeId: string };
export type Verdict = { status: OrderStatus; problems: string[] };

export function judge(order: Pick<Order, "id" | "amount" | "channelKey">, payment: PortOnePayment | null, expected: Expected): Verdict {
  if (!payment) return { status: "waiting", problems: [] };
  switch (payment.status) {
    case "PAID":
    case "PARTIAL_CANCELLED": {
      // 일부만 환불하면 자료를 계속 준다. 나눠서 전액을 환불했으면 취소다.
      if (payment.status === "PARTIAL_CANCELLED" && (payment.amount?.cancelled ?? 0) >= order.amount) return { status: "cancelled", problems: [] };
      const problems: string[] = [];
      if (payment.id !== order.id) problems.push("paymentId");
      if (payment.storeId !== expected.storeId) problems.push("storeId");
      if (payment.currency !== "KRW") problems.push("currency");
      if (payment.amount?.total !== order.amount) problems.push("amount");
      if (payment.channel?.key !== order.channelKey) problems.push("channelKey");
      // 아직 테스트만 받는다. 실제 결제를 열 때 이 줄을 설정으로 바꾼다.
      if (payment.channel?.type !== "TEST") problems.push("channelType");
      return { status: problems.length ? "mismatch" : "paid", problems };
    }
    case "FAILED":
      return { status: "failed", problems: [] };
    case "CANCELLED":
      return { status: "cancelled", problems: [] };
    default:
      // READY, PAY_PENDING, 모르는 새 상태: 자료를 열지 않고 기다린다.
      return { status: "waiting", problems: [] };
  }
}
