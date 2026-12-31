// Supabase(PostgREST) 주문·메일 저장소. 서버만 secret 키로 부른다. 키와 구매자 정보는 오류에도 남기지 않는다.
// 표: apps/learn/supabase/migrations/20261226000000_shop_orders.sql, 20261226010000_shop_orders_paddle.sql, 20261229000000_shop_orders_no_phone.sql, 20261230000000_shop_mails.sql, 20261231000000_shop_bank_paypal.sql
import type { OrderStatus } from "../shared/api.ts";
import type { Currency } from "../shared/products.ts";
import type { Mail, MailRepo } from "./mail/repo.ts";
import { BANK, CAN_COME_FROM, PAYPAL, PAYPAL_WATCH, type Order, type OrderRepo } from "./orders.ts";

type Row = {
  id: string; product_id: string; name: string; amount: number; channel_key: string; currency: Currency; paddle_id: string | null;
  buyer_name: string | null; buyer_email: string | null; owner_hash: string; status: OrderStatus; created_at: string; paid_at: string | null;
  payer_name: string | null; due_at: string | null; paypal_id: string | null; paypal_capture_id: string | null; downloaded_at: string | null;
};
const COLUMNS = "id,product_id,name,amount,channel_key,currency,paddle_id,buyer_name,buyer_email,owner_hash,status,created_at,paid_at,payer_name,due_at,paypal_id,paypal_capture_id,downloaded_at";
type MailRow = {
  order_id: string; kind: Mail["kind"]; status: Mail["status"]; attempts: number; resends: number; created_at: string;
  tried_at: string | null; next_at: string | null; code: string | null; alert: Mail["alert"]; version: number;
};

export const ID = /^haeon-\d{8}-[0-9a-f]{16}$/;
const PAYPAL_NUMBER = /^[A-Z0-9]{1,36}$/;

export class OrderDbError extends Error {}

type Config = { url: string; secretKey: string; environment: "test" | "live" };

function connect(config: Config, table: "shop_orders" | "shop_mails" | "shop_links" | `rpc/${string}`, fetcher: typeof fetch) {
  return async <T>(method: string, query: string, body?: unknown): Promise<T[]> => {
    let response: Response;
    try {
      response = await fetcher(`${config.url.replace(/\/$/, "")}/rest/v1/${table}${query}`, {
        method,
        headers: {
          apikey: config.secretKey,
          accept: "application/json",
          ...(body === undefined ? {} : { "content-type": "application/json" }),
          ...(body === undefined || table.startsWith("rpc/") ? {} : { prefer: method === "POST" ? "return=minimal" : "return=representation" }),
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

  const environment = `environment=eq.${config.environment}`;
  /** DB 함수. 이메일이 주소(URL)에 남지 않고, 지우기는 함수가 정한 것만 된다. */
  const run = <T>(name: string, args: Record<string, unknown>) => connect(config, `rpc/${name}`, fetcher)<T>("POST", "", { p_environment: config.environment, ...args });

  const read = (row: Row): Order => ({
    id: row.id,
    productId: row.product_id,
    name: row.name,
    amount: row.amount,
    channelKey: row.channel_key,
    currency: row.currency,
    ...(row.paddle_id ? { paddleId: row.paddle_id } : {}),
    ...(row.paypal_id ? { paypalId: row.paypal_id } : {}),
    ...(row.paypal_capture_id ? { captureId: row.paypal_capture_id } : {}),
    buyer: row.buyer_email ? { name: row.buyer_name ?? "", email: row.buyer_email } : null,
    ...(row.payer_name ? { payer: row.payer_name } : {}),
    ...(row.due_at ? { dueAt: new Date(row.due_at) } : {}),
    ownerHash: row.owner_hash,
    status: row.status,
    createdAt: new Date(row.created_at),
    ...(row.paid_at ? { paidAt: new Date(row.paid_at) } : {}),
    ...(row.downloaded_at ? { downloadedAt: new Date(row.downloaded_at) } : {}),
  });

  async function find(id: string): Promise<Order | null> {
    if (!ID.test(id)) return null;
    const row = (await call<Row>("GET", `${only(id)}&select=${COLUMNS}&limit=1`))[0];
    return row ? read(row) : null;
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
        paypal_id: order.paypalId ?? null,
        buyer_name: order.buyer?.name || null,
        buyer_email: order.buyer?.email ?? null,
        payer_name: order.payer ?? null,
        due_at: order.dueAt?.toISOString() ?? null,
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
    async note(id, { captureId, country, downloadedAt }) {
      if (!ID.test(id)) return;
      const details = { ...(captureId ? { paypal_capture_id: captureId } : {}), ...(country ? { buyer_country: country } : {}), ...(downloadedAt ? { downloaded_at: downloadedAt.toISOString() } : {}) };
      await call("PATCH", `${only(id)}${downloadedAt ? "&downloaded_at=is.null" : ""}&select=id`, details);
    },
    async findByPayPal(number) {
      if (!PAYPAL_NUMBER.test(number)) return null;
      const row = (await call<Row>("GET", `?${environment}&or=(paypal_id.eq.${number},paypal_capture_id.eq.${number})&select=${COLUMNS}&limit=1`))[0];
      return row ? read(row) : null;
    },
    async recent(email, since) {
      return (await run<{ mine: number; everyone: number }>("shop_recent_orders", { p_email: email, p_since: since.toISOString() }))[0] ?? { mine: 0, everyone: 0 };
    },
    async expire(now) {
      await call("PATCH", `?${environment}&channel_key=eq.${BANK}&status=eq.waiting&due_at=lt.${now.toISOString()}&select=id`, { status: "expired", status_at: now.toISOString() });
    },
    async unsettled(now) {
      const since = new Date(now.getTime() - PAYPAL_WATCH).toISOString();
      return (await call<Row>("GET", `?${environment}&channel_key=eq.${PAYPAL}&status=eq.waiting&or=(created_at.gte.${since},paypal_capture_id.not.is.null)&select=${COLUMNS}&order=created_at.desc&limit=2`)).map(read);
    },
    outdated: () => run<string>("shop_old_orders", {}),
    async purge(id) {
      await run("shop_purge_order", { p_id: id });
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
    async of(orderId) {
      return ID.test(orderId) ? (await call<MailRow>("GET", `?order_id=eq.${orderId}&${only}&select=*`)).map(read) : [];
    },
    async sentSince(since) {
      return (await call("GET", `?${only}&kind=neq.notice&tried_at=gte.${since.toISOString()}&select=order_id&limit=100`)).length;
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
      // Workers가 한 번에 부를 수 있는 바깥 요청이 적어(무료 50번) 조금씩 가져온다. 남은 것은 다음 차례에 본다.
      const [waiting, untold] = await Promise.all([
        call<MailRow>("GET", `?${only}&next_at=lte.${now.toISOString()}&select=*&order=next_at.asc&limit=4`),
        call<MailRow>("GET", `?${only}&alert=eq.due&select=*&order=created_at.asc&limit=3`),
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
