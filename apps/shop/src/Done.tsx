// 결제 확인과 파일 받기.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { MailView, OrderView } from "../shared/api.ts";
import { day } from "../shared/dates.ts";
import { money, paperName, papers, type Paper } from "../shared/products.ts";
import { ApiError, checkOrder, fileUrl, getMail, linkFileUrl, noticeOf, openLink, resendMail } from "./api.ts";
import { business, En, Rows, Small, Title } from "./ui.tsx";

export function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <main className="sh-main">
      <section className="sh-message" aria-live="polite">
        <h1 className="sh-title">{title}</h1>
        {children}
      </section>
    </main>
  );
}

const PAPER: Record<Paper, { size: string; use: string }> = {
  a4: { size: "210 × 297mm · PDF 4.6MB", use: "한국을 비롯한 대부분의 나라에서 쓰는 종이예요." },
  letter: { size: "8.5 × 11인치 · PDF 4.6MB", use: "미국과 캐나다에서 쓰는 종이예요." },
};

export type Mailing = { mail: MailView | null; /** 서버에 한 번이라도 물어봤는지 */ asked: boolean; busy: boolean; result: "" | "again" | "wait" | "error"; resend: () => void };

/** 지금 기다리는 메일(입금 안내나 주문 확인)이 갔는지 본다. 보내는 중이면 끝날 때까지 몇 번 더 묻는다. */
export function useMail(id: string): Mailing {
  const [mail, setMail] = useState<MailView | null>(null);
  const [asked, setAsked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Mailing["result"]>("");
  useEffect(() => {
    let left = false;
    void (async () => {
      for (let count = 0; count < 8 && !left; count += 1) {
        const found = await getMail(id).catch(() => undefined);
        if (left) return;
        setAsked(true);
        if (found !== undefined) setMail(found);
        if (found === null || (found && found.status !== "ready" && found.status !== "sending")) return;
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    })();
    return () => { left = true; };
  }, [id]);
  async function resend() {
    setBusy(true);
    setResult("");
    try {
      setMail(await resendMail(id));
      setResult("again");
    } catch (error) {
      setResult(error instanceof ApiError && error.code === "mail_wait" ? "wait" : "error");
    }
    setBusy(false);
  }
  return { mail, asked, busy, result, resend };
}

function MailNote({ id }: { id: string }) {
  const { mail, busy, result, resend } = useMail(id);
  if (!mail) return null;
  const here = "파일은 이 화면에서 바로 받을 수 있어요.";
  const words = {
    ready: "메일을 보내고 있어요.",
    sending: "메일을 보내고 있어요.",
    accepted: `${result === "again" ? "메일을 다시 보냈어요." : "메일을 보냈어요."} 1년 동안 파일을 다시 받는 링크가 들어 있어요. 안 보이면 스팸함도 확인해 주세요.`,
    failed: `메일을 아직 보내지 못했어요. ${here}`,
    unknown: `메일이 갔는지 확인하지 못했어요. 메일이 안 보이면 다시 보내 주세요. ${here}`,
    skipped: "",
  }[mail.status];
  return (
    <section className="sh-mail">
      <Small ko="주문 확인 메일" en="Order email" />
      {mail.to && <p><strong>{mail.to}</strong></p>}
      <p role="status">{words}{result === "wait" && " 방금 보냈어요. 1분 뒤에 다시 눌러 주세요."}{result === "error" && " 다시 보내지 못했어요. 잠시 뒤 다시 눌러 주세요."}</p>
      {mail.canResend && <button type="button" className="sh-btn is-quiet" disabled={busy} onClick={resend}>{busy ? "보내는 중" : "메일 다시 보내기"}</button>}
      <p className="sh-tip">주소를 잘못 적었거나 메일이 계속 안 오면 {business.email}으로 주문 번호를 알려 주세요.</p>
    </section>
  );
}

/** token이 있으면 메일의 링크로 들어온 것이다. 그때는 메일 상태를 보여 주지 않는다. */
function Files({ order, token }: { order: OrderView; token?: string }) {
  const [got, setGot] = useState<Paper[]>([]);
  const bank = order.method === "bank";
  const paid = order.paidAt ?? order.createdAt;
  return (
    <main className="sh-main">
      <Title ko={token ? "파일을 받으세요." : bank ? "입금을 확인했어요." : "결제가 끝났어요."} en="Your files are ready." />
      <div className="sh-order">
        <div className="sh-details is-files">
          <p>프린터에 넣는 종이에 맞는 파일을 받으세요. 둘 다 받아도 돼요.</p>
          <section className="sh-box is-lavender" aria-live="polite">
            {got.length ? (
              <><p><strong>파일을 받기 시작했어요</strong></p><p>이제 단순 변심으로는 환불되지 않아요. 파일에 문제가 있거나 설명과 다르면 환불받을 수 있어요.</p><p><En>Change-of-mind refunds are now closed. Faulty files can still be refunded.</En></p></>
            ) : (
              <><p><strong>받기 전에 확인해 주세요</strong></p><p>A4와 Letter 중 하나라도 받기 시작하면 단순 변심으로는 환불되지 않아요.</p><p><En>Once a download starts, we can’t refund a change of mind.</En></p></>
            )}
          </section>
          <ul className="sh-files">{papers.map((paper) => (
            <li key={paper}>
              <strong>{paperName[paper]}</strong>
              <p><b>{PAPER[paper].size}</b><span>{PAPER[paper].use}</span></p>
              <a className="sh-btn" href={token ? linkFileUrl(token, paper) : fileUrl(order.id, paper)} aria-label={`${paperName[paper]} PDF 받기`} onClick={() => setGot((list) => [...list, paper])}>{got.includes(paper) ? "다시 받기" : "받기"}</a>
            </li>
          ))}</ul>
          {!token && <MailNote id={order.id} />}
          <p>파일이 열리지 않거나 설명과 다르면 {business.email}으로 주문 번호를 보내 주세요. 받은 뒤에도 환불받을 수 있어요. <a href="/refund">환불 규정</a></p>
        </div>
        <section className="sh-box is-sage sh-summary">
          <Small ko="주문 내용" en="Your order" />
          <Rows className="is-open" rows={[["주문 번호", order.id], ["상품", order.name], ["결제 금액", money(order.amount, order.currency)], [bank ? "입금 확인한 날" : "결제한 날", day(paid)], ["다시 받기", `${day(paid, { years: 1 })}까지 (${bank ? "입금을 확인한" : "결제한"} 날부터 1년)`]]} />
        </section>
      </div>
    </main>
  );
}

export type Finding = { order: OrderView | null; problem: unknown; checking: boolean; check: () => void };

/** 결제됐는지 서버에 묻는다. problem은 묻지 못한 까닭(없으면 null). */
export function useOrder(id: string, message?: string): Finding {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [checking, setChecking] = useState(true);

  const check = useCallback(async () => {
    setChecking(true);
    setProblem(null);
    try {
      let found = await checkOrder(id);
      // 방금 결제한 것이 결제사 기록에 늦게 나올 수 있어 몇 번 더 물어본다.
      for (let count = 0; count < 3 && !message && found.status === "waiting"; count += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        found = await checkOrder(id);
      }
      setOrder(found);
    } catch (error) {
      setProblem(error);
    } finally {
      setChecking(false);
    }
  }, [id, message]);
  useEffect(() => void check(), [check]);
  return { order, problem, checking, check };
}
export const isMissing = (problem: unknown) => problem instanceof ApiError && problem.code === "no_order";

export function Done({ id, message }: { id: string; message?: string }) {
  const { order, problem, checking, check } = useOrder(id, message);
  const back = <a className="sh-btn is-quiet" href="/">상품으로 돌아가기</a>;
  const again = <button type="button" className="sh-btn" onClick={check}>다시 확인하기</button>;
  const number = <p className="sh-number">주문 번호 {id}</p>;

  if (checking) return <Message title="결제를 확인하고 있어요." />;
  if (isMissing(problem)) return <Message title="이 브라우저에서 주문을 찾지 못했어요."><p>결제한 기기와 브라우저에서 열거나, 주문 확인 메일의 링크를 눌러 주세요.</p>{back}</Message>;
  if (problem) return <Message title="결제를 확인하지 못했어요."><p>{noticeOf(problem, "결제를 확인하지 못했어요. 다시 확인해 주세요.")}</p>{number}{again}</Message>;
  switch (order?.status) {
    case "paid":
      return <Files order={order} />;
    case "mismatch":
      return <Message title="결제 내용이 주문과 달라요."><p>자료를 열지 않았어요. 다시 결제하지 말고 주문 번호를 해온에 알려 주세요.</p>{number}</Message>;
    case "cancelled":
      return <Message title="취소된 주문이에요."><p>{order.name} · {money(order.amount, order.currency)}</p>{number}{back}</Message>;
    case "failed":
      return <Message title="결제되지 않았어요."><p>{message ?? "카드를 확인하고 다시 결제해 주세요."}</p>{back}</Message>;
    default:
      return message ? <Message title="결제되지 않았어요."><p>{message}</p>{back}</Message> : <Message title="결제가 아직 끝나지 않았어요."><p>방금 결제했다면 잠시 뒤 다시 확인해 주세요.</p>{number}{again}{back}</Message>;
  }
}

/** 메일의 링크가 가리키는 주문을 묻는다. */
export function useLink(token: string) {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const load = useCallback(() => {
    setProblem(null);
    openLink(token).then(setOrder, setProblem);
  }, [token]);
  useEffect(load, [load]);
  return { order, problem: problem instanceof ApiError ? problem.code : problem ? "unknown" : null, load };
}

/** 주문 확인 메일의 링크로 연 화면. 어느 기기에서나 1년 동안 열린다. */
export function LinkFiles({ token }: { token: string }) {
  const { order, problem, load } = useLink(token);
  const back = <a className="sh-btn is-quiet" href="/">상품으로 돌아가기</a>;
  if (problem === "no_link") return <Message title="링크를 찾지 못했어요."><p>메일의 단추를 다시 눌러 주세요. 그래도 열리지 않으면 {business.email}으로 주문 번호를 알려 주세요.</p>{back}</Message>;
  if (problem === "expired") return <Message title="다시 받을 수 있는 기간이 끝났어요."><p>파일은 1년 동안 받을 수 있어요. 도움이 필요하면 {business.email}으로 주문 번호를 알려 주세요.</p>{back}</Message>;
  if (problem) return <Message title="화면을 불러오지 못했어요."><p>인터넷 연결을 확인하고 다시 불러와 주세요.</p><button type="button" className="sh-btn" onClick={load}>다시 불러오기</button></Message>;
  if (!order) return <Message title="불러오고 있어요." />;
  if (order.status !== "paid") return <Message title="취소된 주문이에요."><p>{order.name} · {money(order.amount, order.currency)}</p><p>환불한 뒤에는 파일을 받을 수 없어요.</p><p className="sh-number">주문 번호 {order.id}</p>{back}</Message>;
  return <Files order={order} token={token} />;
}
