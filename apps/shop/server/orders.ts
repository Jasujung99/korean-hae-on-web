// 주문 저장소. 시험은 메모리, 실제는 Supabase(server/supabase-orders.ts).
import type { OrderStatus, PayMethod } from "../shared/api.ts";
import type { Buyer } from "../shared/buyer.ts";
import type { Currency } from "../shared/products.ts";
import type { MemoryMailRepo } from "./mail/repo.ts";

/** 결제창이 없는 계좌이체와 페이팔 주문의 channelKey */
export const BANK = "bank";
export const PAYPAL = "paypal";

export type Order = {
  /** 포트원 paymentId와 같다. 주문 하나에 결제 하나. */
  id: string;
  productId: string;
  name: string;
  amount: number;
  /** 이 주문의 결제창을 연 포트원 채널. 다른 채널로 결제된 것은 받지 않는다. 계좌이체는 "bank", 페이팔은 "paypal" */
  channelKey: string;
  currency: Currency;
  /** 패들 거래 번호. 있으면 패들 주문이다. */
  paddleId?: string;
  /** 페이팔 주문 번호 */
  paypalId?: string;
  /** 페이팔 결제(capture) 번호. 돈이 움직이기 시작한 뒤에 생긴다. */
  captureId?: string;
  /** 패들은 구매자 정보를 결제창에서 직접 받으므로 없다. 페이팔은 이메일만 받아 이름이 비어 있다. */
  buyer: Buyer | null;
  /** 계좌이체: 통장에 찍힐 이름과 입금 기한 */
  payer?: string;
  dueAt?: Date;
  /** 주문한 브라우저의 쿠키를 해시한 값. 이 브라우저만 주문을 보고 자료를 받는다. */
  ownerHash: string;
  status: OrderStatus;
  createdAt: Date;
  /** 결제가 확인된 때 */
  paidAt?: Date;
  /** 파일을 처음 받은 때 */
  downloadedAt?: Date;
};

export const methodOf = (order: Order): PayMethod =>
  order.channelKey === BANK ? "bank" : order.channelKey === PAYPAL ? "paypal" : order.paddleId ? "paddle" : "card";

export type OrderRepo = {
  add(order: Order): Promise<void>;
  find(id: string): Promise<Order | null>;
  /** 갈 수 있는 상태일 때만 바꾸고, 바꾼 뒤의 실제 상태를 돌려준다. */
  advance(id: string, status: OrderStatus): Promise<OrderStatus>;
  /** 상태와 따로 남기는 것. downloadedAt은 처음 한 번만 남는다. */
  note(id: string, details: { captureId?: string; country?: string; downloadedAt?: Date }): Promise<void>;
  /** 페이팔 주문 번호나 결제 번호로 찾는다. */
  findByPayPal(number: string): Promise<Order | null>;
  /** since 뒤에 들어온 주문 수. mine은 같은 이메일로 넣은 것 */
  recent(email: string, since: Date): Promise<{ mine: number; everyone: number }>;
  /** 기한까지 입금하지 않은 계좌이체 주문을 취소한다. */
  expire(now: Date): Promise<void>;
  /** 결과를 아직 모르는 페이팔 주문. 방금 만들었거나 페이팔이 살펴보는 중인 것 */
  unsettled(now: Date): Promise<Order[]>;
  /** 보관 기간이 끝난 주문 번호. 결제하지 않은 주문은 30일, 돈이 오간 주문은 5년 */
  outdated(): Promise<string[]>;
  /** 보관 기간이 끝난 주문을 메일 기록, 링크와 함께 지운다. 기간이 남았으면 지우지 않는다. */
  purge(id: string): Promise<void>;
};

/**
 * 그 상태로 바꿀 수 있는 앞 상태들. 화면의 확인과 결제 알림이 겹쳐 늦은 답이 나중에 와도
 * 결제된 주문이 되돌아가거나 취소된 주문이 다시 열리지 않는다.
 */
export const CAN_COME_FROM: Record<OrderStatus, readonly OrderStatus[]> = {
  waiting: [],
  failed: ["waiting"],
  // 기한이 지난 뒤에 입금한 것도 받는다.
  paid: ["waiting", "failed", "expired"],
  mismatch: ["waiting", "failed"],
  cancelled: ["waiting", "failed", "paid", "mismatch"],
  expired: ["waiting"],
};

/** 페이팔 주문을 이만큼은 몇 분마다 다시 묻는다. 그 뒤로는 돈이 움직이기 시작한 것만 묻는다. */
export const PAYPAL_WATCH = 60 * 60_000;
const DAY = 24 * 60 * 60_000;

/** mails를 주면 DB의 트리거처럼 주문·결제됨·환불됨과 함께 보낼 메일을 만든다. */
export function createMemoryOrderRepo(mails?: MemoryMailRepo): OrderRepo {
  const orders = new Map<string, Order>();
  const all = () => [...orders.values()];
  const isOld = (order: Order) => Date.now() - (order.paidAt ?? order.createdAt).getTime() > (order.paidAt || order.status === "mismatch" ? 5 * 365 * DAY : 30 * DAY);
  return {
    async add(order) {
      if (orders.has(order.id)) throw new Error("duplicate order id");
      orders.set(order.id, { ...order });
      if (order.channelKey === BANK) for (const kind of ["guide", "notice"] as const) mails?.open(order.id, kind);
    },
    async find(id) {
      const order = orders.get(id);
      return order ? { ...order } : null;
    },
    async advance(id, status) {
      const order = orders.get(id);
      if (!order) throw new Error("no order");
      if (CAN_COME_FROM[status].includes(order.status)) {
        if (status === "paid") {
          order.paidAt = new Date();
          mails?.open(id, "order");
        }
        if (status === "cancelled" && order.status === "paid" && order.currency === "KRW") mails?.open(id, "refund");
        order.status = status;
      }
      return order.status;
    },
    async note(id, { captureId, downloadedAt }) {
      const order = orders.get(id);
      if (!order) return;
      if (captureId) order.captureId = captureId;
      if (downloadedAt) order.downloadedAt ??= downloadedAt;
    },
    async findByPayPal(number) {
      const order = all().find((item) => item.paypalId === number || item.captureId === number);
      return order ? { ...order } : null;
    },
    async recent(email, since) {
      const recent = all().filter((order) => order.createdAt >= since);
      return { mine: recent.filter((order) => order.buyer?.email.toLowerCase() === email.toLowerCase()).length, everyone: recent.length };
    },
    async expire(now) {
      for (const order of orders.values()) if (order.channelKey === BANK && order.status === "waiting" && order.dueAt! < now) order.status = "expired";
    },
    async unsettled(now) {
      return all().filter((order) => order.channelKey === PAYPAL && order.status === "waiting" && (order.captureId || now.getTime() - order.createdAt.getTime() < PAYPAL_WATCH)).map((order) => ({ ...order }));
    },
    async outdated() {
      return all().filter(isOld).map((order) => order.id);
    },
    async purge(id) {
      const order = orders.get(id);
      if (order && isOld(order)) {
        orders.delete(id);
        mails?.drop(id);
      }
    },
  };
}
