// 주문 저장소. 지금은 메모리뿐이라 개발 서버를 다시 켜면 비워진다. 배포할 때 Supabase 판을 더한다.
import type { OrderStatus } from "../shared/api.ts";
import type { Buyer } from "../shared/buyer.ts";
import type { Currency } from "../shared/products.ts";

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
};

export type OrderRepo = {
  add(order: Order): Promise<void>;
  find(id: string): Promise<Order | null>;
  setStatus(id: string, status: OrderStatus): Promise<void>;
};

export function createMemoryOrderRepo(): OrderRepo {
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
    async setStatus(id, status) {
      const order = orders.get(id);
      if (order) order.status = status;
    },
  };
}
