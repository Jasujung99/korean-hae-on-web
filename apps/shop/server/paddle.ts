// 패들 시험용(sandbox) 거래 만들기와 조회. API 키는 여기(서버)에서만 쓴다.
// https://developer.paddle.com/api-reference/transactions/create-transaction
// https://developer.paddle.com/api-reference/transactions/get-transaction
import type { OrderStatus } from "../shared/api.ts";
import type { Order } from "./orders.ts";
import type { Verdict } from "./judge.ts";
import { PaymentLookupError } from "./portone.ts";

// 실제 판매 주소(api.paddle.com)는 일부러 넣지 않았다.
const SANDBOX = "https://sandbox-api.paddle.com";

export type PaddleTransaction = {
  id?: string;
  status?: string;
  custom_data?: { order_id?: unknown } | null;
  items?: Array<{ quantity?: number; price?: { id?: string; unit_price?: { amount?: string; currency_code?: string } } }>;
  details?: { totals?: { discount?: string } };
  adjustments?: Array<{ action?: string; status?: string }>;
};

export type PaddleGateway = {
  clientToken: string;
  priceId: string;
  create: (orderId: string) => Promise<PaddleTransaction>;
  find: (transactionId: string) => Promise<PaddleTransaction | null>;
};

export function createPaddleGateway(options: { apiKey: string; clientToken: string; priceId: string; fetch?: typeof fetch }): PaddleGateway {
  const send = options.fetch ?? fetch;
  async function call(path: string, body?: unknown): Promise<PaddleTransaction | null> {
    let response: Response;
    let data: { data?: PaddleTransaction; error?: { code?: string } };
    try {
      response = await send(`${SANDBOX}${path}`, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Bearer ${options.apiKey}`, "Paddle-Version": "1", ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(10_000),
      });
      data = (await response.json()) as typeof data;
    } catch (error) {
      throw new PaymentLookupError(`패들에 연결하지 못함: ${error instanceof Error ? error.name : "unknown"}`);
    }
    if (response.status === 404 && data.error?.code === "not_found") return null;
    if (!response.ok || !data.data) throw new PaymentLookupError(`패들 요청 실패: HTTP ${response.status} ${data.error?.code ?? ""}`);
    return data.data;
  }
  return {
    clientToken: options.clientToken,
    priceId: options.priceId,
    async create(orderId) {
      const made = await call("/transactions", { items: [{ price_id: options.priceId, quantity: 1 }], custom_data: { order_id: orderId } });
      if (!made?.id) throw new PaymentLookupError("패들이 거래를 만들지 못함(가격 ID 확인)");
      return made;
    },
    find: (id) => call(`/transactions/${encodeURIComponent(id)}?include=adjustments`),
  };
}

/** 패들 거래가 우리 주문과 맞는지 본다. 세금은 나라마다 달라서 총액 대신 가격 ID·수량·할인을 본다. */
export function judgePaddle(order: Pick<Order, "id" | "paddleId">, transaction: PaddleTransaction | null, priceId: string): Verdict {
  const only = (status: OrderStatus): Verdict => ({ status, problems: [] });
  if (!transaction) return only("waiting");
  if (transaction.status === "canceled") return only("cancelled");
  // paid: 돈은 다 받았고 패들 안에서 처리하는 중. completed: 처리까지 끝남.
  if (transaction.status !== "completed" && transaction.status !== "paid") return only("waiting");
  const problems: string[] = [];
  const [item, ...rest] = transaction.items ?? [];
  if (transaction.id !== order.paddleId) problems.push("transactionId");
  if (transaction.custom_data?.order_id !== order.id) problems.push("orderId");
  if (item?.price?.id !== priceId || item.quantity !== 1 || rest.length) problems.push("items");
  if (Number(transaction.details?.totals?.discount ?? 0) !== 0) problems.push("discount");
  if (problems.length) return { status: "mismatch", problems };
  const refunded = transaction.adjustments?.some((item) => (item.action === "refund" || item.action === "chargeback") && item.status === "approved");
  return only(refunded ? "cancelled" : "paid");
}
