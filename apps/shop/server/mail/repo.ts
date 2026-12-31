// 주문 메일의 상태와 받기 링크. 시험은 메모리, 실제는 Supabase(server/supabase-orders.ts).
import type { MailStatus } from "../../shared/api.ts";

/** guide: 입금 안내. notice: 새 주문 알림(원장님께). order: 주문 확인과 파일 받는 링크. refund: 환불 안내(원화 주문만) */
export type MailKind = "guide" | "notice" | "order" | "refund";

export type Mail = {
  orderId: string;
  kind: MailKind;
  status: MailStatus;
  attempts: number;
  /** 구매자가 '다시 보내기'를 누른 횟수 */
  resends: number;
  createdAt: Date;
  /** 마지막으로 보내기 시작한 때 */
  triedAt: Date | null;
  /** 서버가 다시 볼 때. 없으면 더 할 일이 없다. */
  nextAt: Date | null;
  /** 메일 서버의 오류 코드 */
  code: string | null;
  /** 관리자 알림. due: 알려야 함, done: 알림 */
  alert: "none" | "due" | "done";
  version: number;
};

export type MailRepo = {
  find(orderId: string, kind: MailKind): Promise<Mail | null>;
  /** 이 주문의 모든 메일 */
  of(orderId: string): Promise<Mail[]>;
  /** since 뒤에 구매자에게 보내기 시작한 메일 수. 100까지만 센다. */
  sentSince(since: Date): Promise<number>;
  /** 읽은 뒤로 아무도 바꾸지 않았을 때만 바꾼다. 늦었으면 null. 같은 메일을 두 곳에서 보내지 않게 하는 자물쇠다. */
  change(mail: Mail, to: Partial<Pick<Mail, "status" | "attempts" | "resends" | "triedAt" | "nextAt" | "code" | "alert">>): Promise<Mail | null>;
  /** 지금 다시 봐야 하는 메일과, 아직 알리지 못한 메일 */
  due(now: Date): Promise<Mail[]>;
  addLink(hash: string, orderId: string): Promise<void>;
  /** 링크가 가리키는 주문 번호 */
  findLink(hash: string): Promise<string | null>;
};

export type MemoryMailRepo = MailRepo & { open(orderId: string, kind: MailKind): void; drop(orderId: string): void };

export function createMemoryMailRepo(): MemoryMailRepo {
  const mails = new Map<string, Mail>();
  const links = new Map<string, string>();
  const key = (orderId: string, kind: MailKind) => `${orderId} ${kind}`;
  return {
    open(orderId, kind) {
      const now = new Date();
      if (!mails.has(key(orderId, kind))) mails.set(key(orderId, kind), { orderId, kind, status: "ready", attempts: 0, resends: 0, createdAt: now, triedAt: null, nextAt: now, code: null, alert: "none", version: 0 });
    },
    async find(orderId, kind) {
      const mail = mails.get(key(orderId, kind));
      return mail ? { ...mail } : null;
    },
    drop(orderId) {
      for (const [name, mail] of mails) if (mail.orderId === orderId) mails.delete(name);
      for (const [hash, id] of links) if (id === orderId) links.delete(hash);
    },
    async of(orderId) {
      return [...mails.values()].filter((mail) => mail.orderId === orderId).map((mail) => ({ ...mail }));
    },
    async sentSince(since) {
      return [...mails.values()].filter((mail) => mail.kind !== "notice" && mail.triedAt && mail.triedAt >= since).length;
    },
    async change(mail, to) {
      const saved = mails.get(key(mail.orderId, mail.kind));
      if (!saved || saved.version !== mail.version) return null;
      Object.assign(saved, to, { version: saved.version + 1 });
      return { ...saved };
    },
    async due(now) {
      return [...mails.values()].filter((mail) => mail.alert === "due" || (mail.nextAt && mail.nextAt <= now)).map((mail) => ({ ...mail }));
    },
    async addLink(hash, orderId) {
      links.set(hash, orderId);
    },
    async findLink(hash) {
      return links.get(hash) ?? null;
    },
  };
}
