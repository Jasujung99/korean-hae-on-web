// 몇 분마다 하는 정리. 하나가 실패해도 나머지는 한다.
import type { Mailroom } from "./mail/mailroom.ts";
import type { MailSender } from "./mail/hostinger.ts";
import type { OrderRepo } from "./orders.ts";
import { settlePayPal, type PayPalGateway } from "./paypal.ts";

export function createKeeper(deps: { orders: OrderRepo; mailroom: Mailroom; sender: MailSender; paypal?: PayPalGateway; now?: () => Date; log?: (message: string) => void }) {
  const { orders, mailroom, sender, paypal } = deps;
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((message: string) => console.warn(`[shop] ${message}`));
  async function step(name: string, work: () => Promise<void>) {
    try {
      await work();
    } catch (error) {
      log(`${name} 실패: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }
  return async function keep(): Promise<void> {
    await step("입금 기한이 지난 주문 취소", () => orders.expire(now()));
    // 돈은 나갔는데 화면이 닫혀 우리가 답을 못 받은 결제를 찾는다. 승인만 된 결제를 여기서 받지는 않는다.
    if (paypal) await step("페이팔 확인", async () => {
      for (const order of await orders.unsettled(now())) {
        const { status } = await settlePayPal(order, { paypal, orders }, false);
        if (status !== "waiting") await orders.advance(order.id, status);
      }
    });
    await step("메일", () => mailroom.sweep());
    // 보낸 메일을 먼저 지운다. 메일을 지우지 못하면 주문도 남겨 두고 다음에 다시 한다.
    await step("보관 기간이 끝난 주문 지우기", async () => {
      const [id] = await orders.outdated();
      if (!id) return;
      await sender.forget(id);
      await orders.purge(id);
    });
  };
}
