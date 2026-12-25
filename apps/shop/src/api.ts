import type { OrderView, PayRequest, ShopView } from "../shared/api.ts";
import type { BuyerErrors } from "../shared/buyer.ts";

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
export const createOrder = (input: { productId: string; channel: string; name: string; email: string; phone: string }) => call<{ order: OrderView; pay: PayRequest }>("/api/orders", input);
export const checkOrder = async (id: string) => (await call<{ order: OrderView }>(`/api/orders/${encodeURIComponent(id)}/check`, {})).order;
export const fileUrl = (id: string) => `/api/orders/${encodeURIComponent(id)}/file`;
