// 포트원 V2 결제 조회. API Secret은 여기(서버)에서만 쓴다.
// 응답 모양은 공식 @portone/server-sdk 0.21의 타입(Payment, PaymentAmount, SelectedChannel)을 따른다.

export type PortOnePayment = {
  status: string;
  id?: string;
  storeId?: string;
  currency?: string;
  /** total은 처음 결제한 금액, cancelled는 지금까지 취소한 금액의 합 */
  amount?: { total?: number; cancelled?: number };
  channel?: { type?: string; key?: string };
};

/** 결제 기록이 없으면 null. 조회하지 못하면 던진다. */
export type PaymentLookup = (paymentId: string) => Promise<PortOnePayment | null>;

export class PaymentLookupError extends Error {}

export function createPortOneLookup(options: { apiSecret: string; storeId: string; fetch?: typeof fetch; timeoutMs?: number }): PaymentLookup {
  const send = options.fetch ?? fetch;
  return async (paymentId) => {
    const url = `https://api.portone.io/payments/${encodeURIComponent(paymentId)}?storeId=${encodeURIComponent(options.storeId)}`;
    let response: Response;
    let body: unknown;
    try {
      response = await send(url, {
        headers: { Authorization: `PortOne ${options.apiSecret}` },
        signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
      });
      body = await response.json();
    } catch (error) {
      throw new PaymentLookupError(`포트원에 연결하지 못함: ${error instanceof Error ? error.name : "unknown"}`);
    }
    const type = body && typeof body === "object" && "type" in body ? String(body.type) : "";
    if (response.status === 404 && type === "PAYMENT_NOT_FOUND") return null;
    if (!response.ok) throw new PaymentLookupError(`포트원 조회 실패: HTTP ${response.status} ${type}`);
    if (!body || typeof body !== "object" || !("status" in body)) throw new PaymentLookupError("포트원 응답에 status가 없음");
    return body as PortOnePayment;
  };
}
