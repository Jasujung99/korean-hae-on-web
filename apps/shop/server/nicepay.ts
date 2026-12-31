// 나이스페이 포스타트(Server 승인, Basic 인증) 시험용 상점의 승인·조회·망취소. 시크릿 키는 여기(서버)에서만 쓴다.
// https://github.com/nicepayments/nicepay-manual (api/payment-window-server.md, api/status-transaction.md, api/cancel.md, api/hook.md)
//
// 포트원과 다르게 결제창은 카드 '인증'까지만 한다. 서버가 승인을 요청해야 결제가 끝난다.
import { createHash, timingSafeEqual } from "node:crypto";
import type { OrderStatus } from "../shared/api.ts";
import type { Verdict } from "./judge.ts";
import type { Order } from "./orders.ts";
import { PaymentLookupError } from "./portone.ts";

// 실제 판매 주소(api.nicepay.co.kr)는 일부러 넣지 않았다.
const SANDBOX = "https://sandbox-api.nicepay.co.kr";
/** 거래가 없다는 답 */
const NOT_FOUND = ["A118", "A251", "U107"];

export type NicePayment = {
  resultCode?: string;
  resultMsg?: string;
  tid?: string;
  orderId?: string;
  status?: string;
  amount?: number;
  balanceAmt?: number;
  currency?: string;
  ediDate?: string;
  signature?: string;
};

/** 승인 답을 받지 못함. 결제됐는지 알 수 없으므로 망취소를 해야 한다. */
export class NiceApproveUnknown extends Error {}

export type NicePayGateway = {
  clientKey: string;
  /** 시크릿 키가 없으면 결제창만 열고 승인은 하지 않는다. */
  canApprove: boolean;
  /** 결제창이 돌려준 인증 결과가 나이스페이가 만든 것인지 본다. */
  isAuthentic: (auth: { authToken: string; amount: string; signature: string }) => boolean;
  approve: (tid: string, amount: number) => Promise<NicePayment>;
  /** 승인됐을 수도 있는 결제를 되돌린다. 1시간 안에만 된다. */
  netCancel: (orderId: string) => Promise<void>;
  find: (order: Pick<Order, "id" | "createdAt">) => Promise<NicePayment | null>;
  readWebhook: (body: string) => NicePayment | null;
};

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
function same(expected: string, given: unknown): boolean {
  if (typeof given !== "string" || !/^[0-9a-f]{64}$/i.test(given)) return false;
  return timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(given, "hex"));
}
const koreanDay = (date: Date) => new Date(date.getTime() + 9 * 60 * 60_000).toISOString().slice(0, 10).replaceAll("-", "");

export function createNicePayGateway(options: { clientKey: string; secretKey: string; fetch?: typeof fetch; now?: () => Date }): NicePayGateway {
  const { clientKey, secretKey } = options;
  const send = options.fetch ?? fetch;
  const now = options.now ?? (() => new Date());

  async function call(path: string, body?: Record<string, unknown>): Promise<NicePayment> {
    if (!secretKey) throw new PaymentLookupError("나이스페이 시크릿 키가 없음");
    let data: NicePayment | null;
    let status: number;
    try {
      const response = await send(`${SANDBOX}/v1/payments/${path}`, {
        method: body ? "POST" : "GET",
        headers: { Authorization: `Basic ${Buffer.from(`${clientKey}:${secretKey}`).toString("base64")}`, ...(body ? { "Content-Type": "application/json;charset=utf-8" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(30_000), // 나이스페이가 정한 읽기 제한 시간
      });
      status = response.status;
      data = (await response.json()) as NicePayment | null;
    } catch (error) {
      throw new PaymentLookupError(`나이스페이에 연결하지 못함: ${error instanceof Error ? error.name : "unknown"}`);
    }
    if (!data || typeof data.resultCode !== "string") throw new PaymentLookupError(`나이스페이 답을 읽지 못함: HTTP ${status}`);
    return data;
  }
  const signed = (data: NicePayment) => same(sha256(`${data.tid}${data.amount}${data.ediDate}${secretKey}`), data.signature);

  return {
    clientKey,
    canApprove: Boolean(secretKey),
    isAuthentic: ({ authToken, amount, signature }) => Boolean(secretKey) && same(sha256(`${authToken}${clientKey}${amount}${secretKey}`), signature),
    async approve(tid, amount) {
      const ediDate = now().toISOString();
      let data: NicePayment;
      try {
        data = await call(encodeURIComponent(tid), { amount, ediDate, signData: sha256(`${tid}${amount}${ediDate}${secretKey}`) });
      } catch (error) {
        throw new NiceApproveUnknown(error instanceof Error ? error.message : "승인 답 없음");
      }
      if (data.resultCode === "0000" && !signed(data)) throw new NiceApproveUnknown("승인 답의 서명이 다름");
      return data;
    },
    async netCancel(orderId) {
      const ediDate = now().toISOString();
      const data = await call("netcancel", { orderId, ediDate, signData: sha256(`${orderId}${ediDate}${secretKey}`) });
      if (data.resultCode !== "0000" && !NOT_FOUND.includes(data.resultCode!)) throw new PaymentLookupError(`망취소 실패: ${data.resultCode}`);
    },
    async find(order) {
      if (!secretKey) return null; // 승인할 수 없으니 결제된 것도 없다.
      const data = await call(`find/${encodeURIComponent(order.id)}?orderDate=${koreanDay(order.createdAt)}`);
      if (NOT_FOUND.includes(data.resultCode!)) return null;
      if (data.resultCode !== "0000") throw new PaymentLookupError(`나이스페이 조회 실패: ${data.resultCode}`);
      return data;
    },
    readWebhook(body) {
      if (!secretKey) return null;
      try {
        const data = JSON.parse(body) as NicePayment | null;
        return data && typeof data === "object" && signed(data) ? data : null;
      } catch {
        return null;
      }
    },
  };
}

/** 나이스페이가 알려 준 결제가 우리 주문과 맞는지 본다. */
export function judgeNicePay(order: Pick<Order, "id" | "amount">, payment: NicePayment | null): Verdict {
  const only = (status: OrderStatus): Verdict => ({ status, problems: [] });
  switch (payment?.status) {
    case "paid":
    case "partialCancelled": {
      // 일부만 환불하면 자료를 계속 준다. 나눠서 전액을 환불했으면 남은 금액이 0이다.
      if (payment.status === "partialCancelled" && payment.balanceAmt === 0) return only("cancelled");
      const problems: string[] = [];
      if (payment.orderId !== order.id) problems.push("orderId");
      if (payment.amount !== order.amount) problems.push("amount");
      if (payment.currency !== "KRW") problems.push("currency");
      return problems.length ? { status: "mismatch", problems } : only("paid");
    }
    case "failed":
    case "expired":
      return only("failed");
    case "cancelled":
      return only("cancelled");
    default:
      return only("waiting");
  }
}
