// 페이팔 결제. 시크릿은 여기(서버)에서만 쓴다. https://developer.paypal.com/docs/api/orders/v2/
//
// 1. 서버가 금액을 정해 페이팔 주문을 만들고, 화면은 그 번호로 페이팔 창을 연다.
// 2. 구매자가 창에서 승인하면 화면이 /check를 부르고, 그때 서버가 돈을 받는다(capture).
//    구매자가 화면을 떠난 뒤에는 받지 않는다. 그사이 새로 결제했다면 두 번 나가기 때문이다.
// 3. 페이팔에 다시 물어 금액·통화·주문 번호가 맞을 때만 '결제됨'으로 바꾼다.
import type { Verdict } from "./judge.ts";
import type { Order, OrderRepo } from "./orders.ts";
import { PaymentLookupError } from "./portone.ts";

type Amount = { currency_code?: string; value?: string };
export type PayPalOrder = {
  id?: string;
  /** CREATED, PAYER_ACTION_REQUIRED, APPROVED(승인했지만 돈은 아직), COMPLETED(capture를 만듦), VOIDED */
  status?: string;
  purchase_units?: Array<{ custom_id?: string; payments?: { captures?: Array<{ id?: string; status?: string; amount?: Amount }> } }>;
  payer?: { address?: { country_code?: string } };
};

export type PayPalGateway = {
  clientId: string;
  sandbox: boolean;
  /** 페이팔 주문 번호 */
  create(order: Pick<Order, "id" | "amount">, name: string): Promise<string>;
  find(paypalId: string): Promise<PayPalOrder | null>;
  /** 승인한 결제를 받는다. 같은 주문으로 다시 불러도 한 번만 받는다. 거절되면 "declined"이고 돈은 나가지 않는다. */
  capture(paypalId: string, orderId: string): Promise<PayPalOrder | "declined">;
};

const dollars = (cents: number) => (cents / 100).toFixed(2);

export function createPayPalGateway(options: { clientId: string; secret: string; sandbox: boolean; /** 상점 주소 */ site: string; fetch?: typeof fetch }): PayPalGateway {
  const send = options.fetch ?? fetch;
  const base = options.sandbox ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";
  let token = { value: "", until: 0 };

  async function request(path: string, init: RequestInit): Promise<{ status: number; data: Record<string, unknown> }> {
    try {
      const response = await send(`${base}${path}`, { ...init, signal: AbortSignal.timeout(20_000) });
      return { status: response.status, data: (await response.json().catch(() => ({}))) as Record<string, unknown> };
    } catch (error) {
      throw new PaymentLookupError(`페이팔에 연결하지 못함: ${error instanceof Error ? error.name : "unknown"}`);
    }
  }

  async function login(): Promise<string> {
    if (token.until > Date.now()) return token.value;
    const { status, data } = await request("/v1/oauth2/token", {
      method: "POST",
      headers: { Authorization: `Basic ${btoa(`${options.clientId}:${options.secret}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
    });
    if (status !== 200 || typeof data.access_token !== "string") throw new PaymentLookupError(`페이팔 로그인 실패: HTTP ${status}`);
    token = { value: data.access_token, until: Date.now() + (Number(data.expires_in) - 300) * 1000 };
    return token.value;
  }

  /** requestId가 같으면 페이팔이 한 번만 처리한다. */
  async function call(path: string, body?: { requestId: string; json: unknown }) {
    const answer = await request(path, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${await login()}`, "Content-Type": "application/json", ...(body ? { "PayPal-Request-Id": body.requestId, Prefer: "return=representation" } : {}) },
      body: body && JSON.stringify(body.json),
    });
    if (answer.status === 401) token.until = 0;
    const details = answer.data.details as Array<{ issue?: string }> | undefined;
    return { ...answer, issue: details?.[0]?.issue ?? String(answer.data.name ?? "") };
  }

  return {
    clientId: options.clientId,
    sandbox: options.sandbox,
    async create(order, name) {
      const amount = { currency_code: "USD", value: dollars(order.amount) };
      const { status, data, issue } = await call("/v2/checkout/orders", { requestId: order.id, json: {
        intent: "CAPTURE",
        purchase_units: [{ custom_id: order.id, invoice_id: order.id, description: `${name} (PDF)`, amount: { ...amount, breakdown: { item_total: amount } }, items: [{ name, quantity: "1", category: "DIGITAL_GOODS", unit_amount: amount }] }],
        payment_source: { paypal: { experience_context: { brand_name: "haeon", locale: "en-US", shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW", payment_method_preference: "IMMEDIATE_PAYMENT_REQUIRED", return_url: `${options.site}/en/order`, cancel_url: `${options.site}/en/order` } } },
      } });
      if (status >= 300 || typeof data.id !== "string") throw new PaymentLookupError(`페이팔이 주문을 만들지 못함: HTTP ${status} ${issue}`);
      return data.id;
    },
    async find(paypalId) {
      const { status, data, issue } = await call(`/v2/checkout/orders/${encodeURIComponent(paypalId)}`);
      if (status === 404) return null;
      if (status !== 200) throw new PaymentLookupError(`페이팔 조회 실패: HTTP ${status} ${issue}`);
      return data as PayPalOrder;
    },
    async capture(paypalId, orderId) {
      const { status, data, issue } = await call(`/v2/checkout/orders/${encodeURIComponent(paypalId)}/capture`, { requestId: `${orderId}-capture`, json: {} });
      if (status === 200 || status === 201) return data as PayPalOrder;
      // 422는 페이팔이 돈을 받지 않은 것이다. 이미 받았거나 아직 승인하지 않은 경우만 다르다.
      if (status === 422 && !["ORDER_ALREADY_CAPTURED", "ORDER_NOT_APPROVED"].includes(issue)) {
        console.warn(`[shop] ${orderId} 페이팔이 결제를 거절함: ${issue}`);
        return "declined";
      }
      throw new PaymentLookupError(`페이팔 결제 실패: HTTP ${status} ${issue}`);
    },
  };
}

const REFUSED = ["DECLINED", "FAILED"];
const captureOf = (found: PayPalOrder | null) => {
  const captures = found?.purchase_units?.[0]?.payments?.captures ?? [];
  return captures.find((item) => !REFUSED.includes(item.status ?? "")) ?? captures[0];
};

/** 페이팔이 알려 준 결제가 우리 주문과 맞는지 본다. */
export function judgePayPal(order: Pick<Order, "id" | "amount" | "paypalId">, found: PayPalOrder | null): Verdict {
  const capture = captureOf(found);
  if (capture && REFUSED.includes(capture.status ?? "")) return { status: "failed", problems: [] };
  if (capture?.status === "REFUNDED") return { status: "cancelled", problems: [] };
  // PENDING과 모르는 새 상태: 돈이 들어온 것이 아니므로 기다린다. 일부만 환불하면 자료를 계속 준다.
  if (capture?.status !== "COMPLETED" && capture?.status !== "PARTIALLY_REFUNDED") return { status: "waiting", problems: [] };
  const problems: string[] = [];
  if (found!.id !== order.paypalId) problems.push("paypalId");
  if (found!.purchase_units![0]!.custom_id !== order.id) problems.push("orderId");
  if (capture.amount?.currency_code !== "USD") problems.push("currency");
  if (capture.amount?.value !== dollars(order.amount)) problems.push("amount");
  return { status: problems.length ? "mismatch" : "paid", problems };
}

/** 페이팔에 물어 주문이 어떻게 됐는지 본다. take면 구매자가 승인한 결제를 지금 받는다. 결제 번호와 나라를 주문에 남긴다. */
export async function settlePayPal(order: Order, { paypal, orders }: { paypal: PayPalGateway; orders: OrderRepo }, take: boolean): Promise<Verdict> {
  let found = await paypal.find(order.paypalId!);
  if (take && found?.status === "APPROVED" && (order.status === "waiting" || order.status === "failed")) {
    const taken = await paypal.capture(order.paypalId!, order.id);
    if (taken === "declined") return { status: "failed", problems: [] };
    found = taken;
  }
  const captureId = captureOf(found)?.id;
  const country = found?.payer?.address?.country_code;
  if (captureId && captureId !== order.captureId) {
    await orders.note(order.id, { captureId, ...(/^[A-Z]{2}$/.test(country ?? "") ? { country } : {}) });
    order.captureId = captureId;
  }
  return judgePayPal(order, found);
}

/**
 * 페이팔 알림에서 우리 주문을 찾을 단서만 꺼낸다. 알림에 적힌 결과는 믿지 않고 페이팔에 다시 묻는다.
 * 그래서 서명을 확인하지 않는다. 남이 가짜 알림을 보내도 이미 있는 주문을 한 번 더 조회할 뿐이다.
 */
export function readPayPalEvent(body: string): { orderId?: string; numbers: string[] } {
  let resource: Record<string, any> = {};
  try {
    resource = (JSON.parse(body) as { resource?: Record<string, any> }).resource ?? {};
  } catch {
    // 모양이 다르면 우리 주문이 아닌 것으로 본다.
  }
  const text = (value: unknown) => (typeof value === "string" ? value : "");
  // 환불 알림에는 환불한 결제의 주소가 links의 up에 있다.
  const refunded = Array.isArray(resource.links) ? text(resource.links.find((link: { rel?: string }) => link?.rel === "up")?.href).split("/").pop()! : "";
  return {
    orderId: text(resource.custom_id) || text(resource.purchase_units?.[0]?.custom_id) || undefined,
    numbers: [text(resource.supplementary_data?.related_ids?.order_id), refunded, text(resource.id)].filter(Boolean),
  };
}
