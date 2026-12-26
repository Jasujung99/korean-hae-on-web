// Supabase(PostgREST) 주문 저장소. 서버만 secret 키로 부른다. 키와 구매자 정보는 오류에도 남기지 않는다.
// 표: apps/learn/supabase/migrations/20261226000000_shop_orders.sql, 20261226010000_shop_orders_paddle.sql
import type { OrderStatus } from "../shared/api.ts";
import type { Currency } from "../shared/products.ts";
import { CAN_COME_FROM, type Order, type OrderRepo } from "./orders.ts";

type Row = {
  id: string; product_id: string; name: string; amount: number; channel_key: string; currency: Currency; paddle_id: string | null;
  buyer_name: string | null; buyer_email: string | null; buyer_phone: string | null; owner_hash: string; status: OrderStatus; created_at: string;
};

const ID = /^haeon-\d{8}-[0-9a-f]{16}$/;

export class OrderDbError extends Error {}

export function createSupabaseOrderRepo(config: { url: string; secretKey: string; environment: "test" | "live" }, fetcher: typeof fetch = fetch): OrderRepo {
  const table = `${config.url.replace(/\/$/, "")}/rest/v1/shop_orders`;

  async function call(method: string, query: string, body?: unknown): Promise<Row[]> {
    let response: Response;
    try {
      response = await fetcher(`${table}${query}`, {
        method,
        headers: {
          apikey: config.secretKey,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json", prefer: method === "POST" ? "return=minimal" : "return=representation" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new OrderDbError(`주문 DB에 연결하지 못함: ${error instanceof Error ? error.name : "unknown"}`);
    }
    if (!response.ok) {
      const code = ((await response.json().catch(() => ({}))) as { code?: string }).code ?? "unknown";
      throw new OrderDbError(`주문 DB 오류: HTTP ${response.status} ${code}`);
    }
    const text = await response.text();
    return text ? (JSON.parse(text) as Row[]) : [];
  }

  // 테스트 주문과 실제 주문은 서로 보이지 않는다.
  const only = (id: string) => `?id=eq.${id}&environment=eq.${config.environment}`;

  async function find(id: string): Promise<Order | null> {
    if (!ID.test(id)) return null;
    const row = (await call("GET", `${only(id)}&select=id,product_id,name,amount,channel_key,currency,paddle_id,buyer_name,buyer_email,buyer_phone,owner_hash,status,created_at&limit=1`))[0];
    if (!row) return null;
    return {
      id: row.id,
      productId: row.product_id,
      name: row.name,
      amount: row.amount,
      channelKey: row.channel_key,
      currency: row.currency,
      ...(row.paddle_id ? { paddleId: row.paddle_id } : {}),
      buyer: row.buyer_name && row.buyer_email && row.buyer_phone ? { name: row.buyer_name, email: row.buyer_email, phone: row.buyer_phone } : null,
      ownerHash: row.owner_hash,
      status: row.status,
      createdAt: new Date(row.created_at),
    };
  }

  return {
    find,
    async add(order) {
      await call("POST", "", {
        id: order.id,
        environment: config.environment,
        product_id: order.productId,
        name: order.name,
        amount: order.amount,
        channel_key: order.channelKey,
        currency: order.currency,
        paddle_id: order.paddleId ?? null,
        buyer_name: order.buyer?.name ?? null,
        buyer_email: order.buyer?.email ?? null,
        buyer_phone: order.buyer?.phone ?? null,
        owner_hash: order.ownerHash,
        status: order.status,
        created_at: order.createdAt.toISOString(),
      });
    },
    async advance(id, status) {
      if (!ID.test(id)) throw new OrderDbError("주문 번호 모양이 아님");
      const from = CAN_COME_FROM[status];
      // 앞 상태를 조건에 넣어 한 번에 바꾼다. 동시에 들어와도 한쪽만 바뀐다.
      const row = from.length ? (await call("PATCH", `${only(id)}&status=in.(${from.join(",")})&select=status`, { status, status_at: new Date().toISOString() }))[0] : undefined;
      if (row) return row.status;
      const order = await find(id);
      if (!order) throw new OrderDbError("바꿀 주문이 없음");
      return order.status;
    },
  };
}
