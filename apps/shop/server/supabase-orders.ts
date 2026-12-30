// Supabase(PostgREST) 주문·메일 저장소. 서버만 secret 키로 부른다. 키와 구매자 정보는 오류에도 남기지 않는다.
// 표: apps/learn/supabase/migrations/20261226000000_shop_orders.sql, 20261226010000_shop_orders_paddle.sql, 20261229000000_shop_orders_no_phone.sql, 20261230000000_shop_mails.sql
import type { OrderStatus } from "../shared/api.ts";
import type { Currency } from "../shared/products.ts";
import type { Mail, MailRepo } from "./mail/repo.ts";
import { CAN_COME_FROM, type Order, type OrderRepo } from "./orders.ts";

type Row = {
  id: string; product_id: string; name: string; amount: number; channel_key: string; currency: Currency; paddle_id: string | null;
  buyer_name: string | null; buyer_email: string | null; owner_hash: string; status: OrderStatus; created_at: string; paid_at: string | null;
};
type MailRow = {
  order_id: string; kind: Mail["kind"]; status: Mail["status"]; attempts: number; resends: number; created_at: string;
  tried_at: string | null; next_at: string | null; code: string | null; alert: Mail["alert"]; version: number;
};

const ID = /^haeon-\d{8}-[0-9a-f]{16}$/;

export class OrderDbError extends Error {}

type Config = { url: string; secretKey: string; environment: "test" | "live" };

function connect(config: Config, table: "shop_orders" | "shop_mails" | "shop_links", fetcher: typeof fetch) {
  return async <T>(method: string, query: string, body?: unknown): Promise<T[]> => {
    let response: Response;
    try {
      response = await fetcher(`${config.url.replace(/\/$/, "")}/rest/v1/${table}${query}`, {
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
    return text ? (JSON.parse(text) as T[]) : [];
  };
}

export function createSupabaseOrderRepo(config: Config, fetcher: typeof fetch = fetch): OrderRepo {
  const call = connect(config, "shop_orders", fetcher);

  // 테스트 주문과 실제 주문은 서로 보이지 않는다.
  const only = (id: string) => `?id=eq.${id}&environment=eq.${config.environment}`;

  async function find(id: string): Promise<Order | null> {
    if (!ID.test(id)) return null;
    const row = (await call<Row>("GET", `${only(id)}&select=id,product_id,name,amount,channel_key,currency,paddle_id,buyer_name,buyer_email,owner_hash,status,created_at,paid_at&limit=1`))[0];
    if (!row) return null;
    return {
      id: row.id,
      productId: row.product_id,
      name: row.name,
      amount: row.amount,
      channelKey: row.channel_key,
      currency: row.currency,
      ...(row.paddle_id ? { paddleId: row.paddle_id } : {}),
      buyer: row.buyer_name && row.buyer_email ? { name: row.buyer_name, email: row.buyer_email } : null,
      ownerHash: row.owner_hash,
      status: row.status,
      createdAt: new Date(row.created_at),
      ...(row.paid_at ? { paidAt: new Date(row.paid_at) } : {}),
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
        owner_hash: order.ownerHash,
        status: order.status,
        created_at: order.createdAt.toISOString(),
      });
    },
    async advance(id, status) {
      if (!ID.test(id)) throw new OrderDbError("주문 번호 모양이 아님");
      const from = CAN_COME_FROM[status];
      // 앞 상태를 조건에 넣어 한 번에 바꾼다. 동시에 들어와도 한쪽만 바뀐다.
      // 결제됨·환불됨으로 바뀌면 DB의 트리거가 보낼 메일을 함께 만든다.
      const at = new Date().toISOString();
      const row = from.length ? (await call<Row>("PATCH", `${only(id)}&status=in.(${from.join(",")})&select=status`, { status, status_at: at, ...(status === "paid" ? { paid_at: at } : {}) }))[0] : undefined;
      if (row) return row.status;
      const order = await find(id);
      if (!order) throw new OrderDbError("바꿀 주문이 없음");
      return order.status;
    },
  };
}

export function createSupabaseMailRepo(config: Config, fetcher: typeof fetch = fetch): MailRepo {
  const call = connect(config, "shop_mails", fetcher);
  const callLinks = connect(config, "shop_links", fetcher);
  const only = `environment=eq.${config.environment}`;
  const at = (value: string | null) => (value ? new Date(value) : null);
  const read = (row: MailRow): Mail => ({
    orderId: row.order_id, kind: row.kind, status: row.status, attempts: row.attempts, resends: row.resends, createdAt: new Date(row.created_at),
    triedAt: at(row.tried_at), nextAt: at(row.next_at), code: row.code, alert: row.alert, version: row.version,
  });

  return {
    async find(orderId, kind) {
      if (!ID.test(orderId)) return null;
      const row = (await call<MailRow>("GET", `?order_id=eq.${orderId}&kind=eq.${kind}&${only}&select=*&limit=1`))[0];
      return row ? read(row) : null;
    },
    async change(mail, { triedAt, nextAt, ...rest }) {
      // version을 조건에 넣어 한 번에 바꾼다. 두 곳이 같은 메일을 집어도 한쪽만 바뀐다.
      const row = (await call<MailRow>("PATCH", `?order_id=eq.${mail.orderId}&kind=eq.${mail.kind}&${only}&version=eq.${mail.version}&select=*`, {
        ...rest,
        ...(triedAt === undefined ? {} : { tried_at: triedAt?.toISOString() ?? null }),
        ...(nextAt === undefined ? {} : { next_at: nextAt?.toISOString() ?? null }),
        version: mail.version + 1,
      }))[0];
      return row ? read(row) : null;
    },
    async due(now) {
      const [waiting, untold] = await Promise.all([
        call<MailRow>("GET", `?${only}&next_at=lte.${now.toISOString()}&select=*&order=next_at.asc&limit=20`),
        call<MailRow>("GET", `?${only}&alert=eq.due&select=*&order=created_at.asc&limit=20`),
      ]);
      const seen = new Map([...untold, ...waiting].map((row) => [`${row.order_id} ${row.kind}`, read(row)]));
      return [...seen.values()];
    },
    async addLink(hash, orderId) {
      await callLinks("POST", "", { hash, order_id: orderId });
    },
    async findLink(hash) {
      return (await callLinks<{ order_id: string }>("GET", `?hash=eq.${hash}&select=order_id&limit=1`))[0]?.order_id ?? null;
    },
  };
}
