import type { MailView, OrderView, PayRequest, ShopView } from "../shared/api.ts";
import type { BuyerErrors } from "../shared/buyer.ts";
import type { Paper } from "../shared/products.ts";

export class ApiError extends Error {
  code: string;
  fields: BuyerErrors;
  constructor(code: string, fields: BuyerErrors = {}) {
    super(code);
    this.code = code;
    this.fields = fields;
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError("offline");
  }
  const data = (await response.json().catch(() => ({}))) as { error?: string; fields?: BuyerErrors };
  if (!response.ok) throw new ApiError(data.error ?? "unknown", data.fields);
  return data as T;
}

export const getShop = () => call<ShopView>("/api/shop");
export const createOrder = (input: { productId: string; channel: string; name: string; email: string }) => call<{ order: OrderView; pay: PayRequest }>("/api/orders", input);
export const checkOrder = async (id: string) => (await call<{ order: OrderView }>(`/api/orders/${encodeURIComponent(id)}/check`, {})).order;
export const fileUrl = (id: string, paper: Paper) => `/api/orders/${encodeURIComponent(id)}/file?paper=${paper}`;

export const getMail = async (id: string) => (await call<{ mail: MailView | null }>(`/api/orders/${encodeURIComponent(id)}/mail`)).mail;
export const resendMail = async (id: string) => (await call<{ mail: MailView | null }>(`/api/orders/${encodeURIComponent(id)}/mail`, {})).mail;
/** 주문 확인 메일의 링크 */
export const openLink = async (token: string) => (await call<{ order: OrderView }>(`/api/files/${encodeURIComponent(token)}`)).order;
export const linkFileUrl = (token: string, paper: Paper) => `/api/files/${encodeURIComponent(token)}/file?paper=${paper}`;

const NOTICE: Record<string, string> = {
  offline: "연결이 끊겼어요. 인터넷을 확인하고 다시 눌러 주세요.",
  pay_failed: "패들에서 결제를 준비하지 못했어요. 설정한 값을 확인해 주세요.",
  lookup_failed: "결제를 아직 확인하지 못했어요. 잠시 뒤 다시 확인해 주세요. 새로 결제하지 않아도 돼요.",
};
export const noticeOf = (error: unknown, fallback: string) => (error instanceof ApiError && NOTICE[error.code]) || fallback;
