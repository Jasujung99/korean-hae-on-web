// 주문 메일을 보내고 상태를 남긴다.
//
// - 보낼 메일은 주문이 결제됨·환불됨으로 바뀔 때 DB가 함께 만든다(트리거). 여기서는 그 줄을 집어 보낸다.
// - 집을 때 '보내는 중'으로 바꾼 한 곳만 보낸다. 화면의 확인과 결제 알림이 겹쳐도 메일은 한 번 나간다.
// - 보내지 않은 것이 확실할 때만 저절로 다시 보낸다. 답을 못 받으면 '결과 모름'으로 두고 보낸 편지함에서 찾아본다.
// - 끝내 못 보내거나 모르면 관리자에게 알린다. 알림도 실패하면 다음에 다시 알린다.
import { createHash, randomBytes } from "node:crypto";
import type { MailView } from "../../shared/api.ts";
import { linkIsOpen } from "../../shared/dates.ts";
import type { Order, OrderRepo } from "../orders.ts";
import type { AlertSender } from "../alert.ts";
import type { Letter, MailSender, SendResult } from "./hostinger.ts";
import type { Mail, MailKind, MailRepo } from "./repo.ts";

const MINUTE = 60_000;
/** 이만큼 지나도 '보내는 중'이면 서버가 멈춘 것이다. */
const STUCK = 2 * MINUTE;
/** 저절로 다시 보내는 동안에도 이보다 늦어지면 알린다. */
const LATE = 30 * MINUTE;
const GIVE_UP = 3 * 24 * 60 * MINUTE;
const RESENDS = 3;

export type Mailroom = ReturnType<typeof createMailroom>;
export type Writer = (order: Order, kind: MailKind, details: { to: string; token: string; /** 결제됨·환불됨으로 바뀐 때. 늦게 보내도 이 날짜를 적는다. */ at: Date }) => Letter;

const hash = (token: string) => createHash("sha256").update(`shop-link:${token}`).digest("hex");
const wanted = (order: Order, kind: MailKind) => order.status === (kind === "order" ? "paid" : "cancelled");

export function createMailroom(deps: {
  orders: OrderRepo;
  mails: MailRepo;
  sender: MailSender;
  write: Writer;
  /** 패들 주문의 이메일. 주문에 저장하지 않고 보낼 때마다 패들에 묻는다. */
  paddleEmail?: (paddleId: string) => Promise<string>;
  alert?: AlertSender;
  now?: () => Date;
  log?: (message: string) => void;
}) {
  const { orders, mails } = deps;
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? ((message: string) => console.warn(`[shop] ${message}`));
  const after = (ms: number) => new Date(now().getTime() + ms);

  async function attempt(mail: Mail): Promise<SendResult | { status: "skipped" }> {
    let letter: Letter;
    try {
      const order = await orders.find(mail.orderId);
      if (!order || !wanted(order, mail.kind)) return { status: "skipped" };
      const to = order.buyer?.email ?? (order.paddleId && (await deps.paddleEmail?.(order.paddleId)));
      if (!to) throw new Error("받는 주소가 없음");
      const token = mail.kind === "order" ? randomBytes(18).toString("base64url") : "";
      if (token) await mails.addLink(hash(token), order.id);
      letter = deps.write(order, mail.kind, { to, token, at: mail.createdAt });
    } catch (error) {
      log(`${mail.orderId} 메일을 준비하지 못함: ${error instanceof Error ? error.message : "unknown"}`);
      return { status: "failed", code: "NOT_READY", retryAfter: 5 * 60, fix: false };
    }
    return deps.sender.send(letter);
  }

  async function deliver(mail: Mail): Promise<void> {
    const taken = await mails.change(mail, { status: "sending", attempts: mail.attempts + 1, triedAt: now(), nextAt: after(STUCK), code: null });
    if (!taken) return; // 다른 곳에서 먼저 집었다.
    const result = await attempt(taken);
    if (result.status === "accepted" || result.status === "skipped") {
      await mails.change(taken, { status: result.status, nextAt: null, alert: taken.alert === "due" ? "none" : taken.alert });
      return;
    }
    log(`${mail.orderId} ${mail.kind} 메일 ${result.status}: ${result.code}`);
    if (result.status === "unknown") {
      await mails.change(taken, { status: "unknown", code: result.code, nextAt: after(MINUTE) });
      return;
    }
    const next = result.retryAfter === null ? null : after(Math.max(result.retryAfter * 1000, MINUTE));
    const age = (next?.getTime() ?? 0) - taken.createdAt.getTime();
    const nextAt = next && age < GIVE_UP ? next : null;
    const saved = await mails.change(taken, { status: "failed", code: result.code, nextAt, alert: taken.alert === "none" && (!nextAt || result.fix || age > LATE) ? "due" : taken.alert });
    if (saved) await tell(saved);
  }

  /** '결과 모름'인 메일이 정말 나갔는지 보낸 편지함에서 찾는다. 없으면 다시 보내지 않고 알린다. */
  async function lookForSent(mail: Mail): Promise<void> {
    let sent = false;
    try {
      // 두 컴퓨터의 시계가 조금 다를 수 있다.
      sent = await deps.sender.wasSent(mail.orderId, new Date((mail.triedAt ?? mail.createdAt).getTime() - MINUTE));
    } catch (error) {
      log(`${mail.orderId} ${error instanceof Error ? error.message : "보낸 편지함 확인 실패"}`);
      if (now().getTime() - (mail.triedAt ?? mail.createdAt).getTime() < LATE) {
        await mails.change(mail, { nextAt: after(5 * MINUTE) });
        return;
      }
    }
    const saved = await mails.change(mail, sent ? { status: "accepted", code: null, nextAt: null } : { nextAt: null, alert: "due" });
    if (saved) await tell(saved);
  }

  async function tell(mail: Mail): Promise<void> {
    if (mail.alert !== "due" || !deps.alert) return;
    try {
      await deps.alert(describe(mail));
      await mails.change(mail, { alert: "done" });
    } catch (error) {
      log(`${mail.orderId} 관리자 알림 실패, 다음에 다시 알림: ${error instanceof Error ? error.message : "unknown"}`);
    }
  }

  // ready의 때는 DB 시계로 적혀 있어 서버 시계와 조금 다를 수 있다. 따지지 않고 바로 보낸다.
  const canSend = (mail: Mail) => mail.status === "ready" || (mail.status === "failed" && mail.nextAt !== null && mail.nextAt <= now());
  const canResend = (mail: Mail) => ["accepted", "failed", "unknown"].includes(mail.status) && mail.resends < RESENDS;

  const room = {
    /** 이 주문에 보낼 메일이 있으면 보낸다. */
    async deliverFor(orderId: string): Promise<void> {
      for (const kind of ["order", "refund"] as const) {
        const mail = await mails.find(orderId, kind);
        if (mail && canSend(mail)) await deliver(mail);
      }
    },

    /** 몇 분마다 부른다. 못 보낸 메일, 멈춘 메일, 모르는 메일, 못 알린 알림을 처리한다. */
    async sweep(): Promise<void> {
      for (const mail of await mails.due(now())) {
        try {
          if (canSend(mail)) await deliver(mail);
          else if (mail.nextAt && mail.nextAt <= now()) {
            const lost = mail.status === "sending" ? await mails.change(mail, { status: "unknown", code: "STOPPED" }) : mail;
            if (lost) await lookForSent(lost);
          } else await tell(mail);
        } catch (error) {
          log(`${mail.orderId} 메일 처리 실패: ${error instanceof Error ? error.message : "unknown"}`);
        }
      }
    },

    async view(order: Order): Promise<MailView | null> {
      const mail = await mails.find(order.id, "order");
      return mail && mail.status !== "skipped" ? { status: mail.status, to: order.buyer?.email ?? null, canResend: canResend(mail) } : null;
    },

    /** 구매자가 '다시 보내기'를 눌렀을 때. 구매자가 직접 고른 것이라 이미 간 메일도 다시 보낸다. 하루에 보낼 수 있는 메일이 정해져 있어 횟수를 막는다. */
    async resend(order: Order): Promise<"sent" | "wait" | "no"> {
      const mail = await mails.find(order.id, "order");
      if (!mail || !canResend(mail)) return "no";
      if (mail.triedAt && now().getTime() - mail.triedAt.getTime() < MINUTE) return "wait";
      const opened = await mails.change(mail, { status: "ready", resends: mail.resends + 1, nextAt: now(), alert: "none" });
      if (!opened) return "wait";
      await deliver(opened);
      return "sent";
    },

    /** 메일의 링크가 가리키는 주문. 모르는 링크면 null, 1년이 지났으면 "expired" */
    async openLink(token: string): Promise<Order | "expired" | null> {
      const id = /^[A-Za-z0-9_-]{24}$/.test(token) ? await mails.findLink(hash(token)) : null;
      const order = id ? await orders.find(id) : null;
      if (!order?.paidAt) return null;
      return linkIsOpen(order.paidAt, now()) ? order : "expired";
    },
  };
  return room;
}

/** 관리자 알림 글. 구매자 정보는 넣지 않고 주문 번호만 적는다. */
export function describe(mail: Mail): { title: string; text: string } {
  const name = mail.kind === "order" ? "주문 확인 메일" : "환불 안내 메일";
  const unknown = mail.status === "unknown";
  const http = Number(mail.code?.match(/^HTTP_(\d+)/)?.[1]);
  const next = unknown
    ? "메일 서버의 답을 받지 못했고 보낸 편지함에서도 찾지 못했어요. 두 번 갈 수 있어 저절로 다시 보내지 않아요."
    : mail.nextAt ? "저절로 다시 보내고 있어요." : "저절로 다시 보내지 않아요.";
  const todo = unknown ? "noreply@ 메일함의 보낸 편지함을 확인하고, 없으면 구매자에게 직접 보내 주세요."
    : http === 429 ? "호스팅어의 메일 보내기 한도에 걸렸어요. 한도가 풀리면 저절로 나가요."
    : [401, 403, 404].includes(http) || mail.code === "NO_MAILBOX" ? "호스팅어 메일 API 열쇠가 바뀌거나 지워지지 않았는지 확인해 주세요. 고치면 저절로 나가요."
    : http >= 400 && http < 500 ? "구매자가 적은 이메일 주소가 맞는지 확인하고 직접 보내 주세요."
    : "서버 기록에서 이 주문 번호를 확인해 주세요.";
  return {
    title: `[해온 자료] ${name}${unknown ? "이 갔는지 몰라요" : "을 보내지 못했어요"}`,
    text: [`주문 번호: ${mail.orderId}`, `메일: ${name}`, `지금까지 ${mail.attempts}번 시도 (${mail.code ?? "코드 없음"})`, "", next, todo].join("\n"),
  };
}
