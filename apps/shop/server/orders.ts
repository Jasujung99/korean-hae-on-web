// 주문 저장소. 시험은 메모리, 실제는 Supabase(server/supabase-orders.ts).
import type { OrderStatus } from "../shared/api.ts";
import type { Buyer } from "../shared/buyer.ts";
import type { Currency } from "../shared/products.ts";
import type { MemoryMailRepo } from "./mail/repo.ts";

export type Order = {
  /** 포트원 paymentId와 같다. 주문 하나에 결제 하나. */
  id: string;
  productId: string;
  name: string;
  amount: number;
  /** 이 주문의 결제창을 연 포트원 채널. 다른 채널로 결제된 것은 받지 않는다. */
  channelKey: string;
  currency: Currency;
  /** 패들 거래 번호. 있으면 패들 주문이다. */
  paddleId?: string;
  /** 패들은 구매자 정보를 결제창에서 직접 받으므로 없다. */
  buyer: Buyer | null;
  /** 주문한 브라우저의 쿠키를 해시한 값. 이 브라우저만 주문을 보고 자료를 받는다. */
  ownerHash: string;
  status: OrderStatus;
  createdAt: Date;
  /** 결제가 확인된 때 */
  paidAt?: Date;
};

export type OrderRepo = {
  add(order: Order): Promise<void>;
  find(id: string): Promise<Order | null>;
  /** 갈 수 있는 상태일 때만 바꾸고, 바꾼 뒤의 실제 상태를 돌려준다. */
  advance(id: string, status: OrderStatus): Promise<OrderStatus>;
};

/**
 * 그 상태로 바꿀 수 있는 앞 상태들. 화면의 확인과 결제 알림이 겹쳐 늦은 답이 나중에 와도
 * 결제된 주문이 되돌아가거나 취소된 주문이 다시 열리지 않는다.
 */
export const CAN_COME_FROM: Record<OrderStatus, readonly OrderStatus[]> = {
  waiting: [],
  failed: ["waiting"],
  paid: ["waiting", "failed"],
  mismatch: ["waiting", "failed"],
  cancelled: ["waiting", "failed", "paid", "mismatch"],
};

/** mails를 주면 DB의 트리거처럼 결제됨·환불됨과 함께 보낼 메일을 만든다. */
export function createMemoryOrderRepo(mails?: MemoryMailRepo): OrderRepo {
  const orders = new Map<string, Order>();
  return {
    async add(order) {
      if (orders.has(order.id)) throw new Error("duplicate order id");
      orders.set(order.id, { ...order });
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
  };
}
