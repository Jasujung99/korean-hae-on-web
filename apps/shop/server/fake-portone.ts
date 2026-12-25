// 키가 없을 때 쓰는 가짜 포트원. 개발 서버에서만 붙인다. 돈도, 바깥 요청도 없다.
import type { PaymentLookup, PortOnePayment } from "./portone.ts";

export const FAKE_STORE_ID = "store-fake";
export const fakeChannelKey = (id: string) => `channel-key-fake-${id}`;
export type FakeOutcome = "paid" | "failed" | "wrong-amount";

export function createFakePortOne() {
  const payments = new Map<string, PortOnePayment>();
  const lookup: PaymentLookup = async (paymentId) => payments.get(paymentId) ?? null;
  return {
    lookup,
    settle(paymentId: string, channelKey: string, amount: number, outcome: FakeOutcome) {
      payments.set(paymentId, {
        status: outcome === "failed" ? "FAILED" : "PAID",
        id: paymentId,
        storeId: FAKE_STORE_ID,
        currency: "KRW",
        amount: { total: outcome === "wrong-amount" ? 100 : amount },
        channel: { type: "TEST", key: channelKey },
      });
    },
  };
}
