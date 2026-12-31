// 계좌이체 입금 안내(/order/guide?order=…). 주문한 브라우저에서만 열리고, 새로 고치거나 다시 열어도 된다.
import { useCallback, useEffect, useState } from "react";
import type { GuideView, OrderView } from "../shared/api.ts";
import { deadline, moment } from "../shared/dates.ts";
import { won } from "../shared/products.ts";
import { getGuide } from "./api.ts";
import { isMissing, Message, useMail } from "./Done.tsx";
import { business, En, Rows, Small, Title } from "./ui.tsx";

export function Guide({ id, onPaid }: { id: string; onPaid: (id: string) => void }) {
  const [found, setFound] = useState<{ order: OrderView; guide?: GuideView } | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const load = useCallback(() => {
    setProblem(null);
    getGuide(id).then((data) => (data.order.status === "paid" ? onPaid(id) : setFound(data)), setProblem);
  }, [id, onPaid]);
  useEffect(() => {
    load();
    // 은행 앱에 다녀오는 사이 입금이 확인됐을 수 있어, 화면으로 돌아오면 다시 본다.
    const onShow = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [load]);

  const back = <a className="sh-btn is-quiet" href="/">상품으로 돌아가기</a>;
  const number = <p className="sh-number">주문 번호 {id}</p>;
  if (found?.guide) return <Transfer order={found.order} guide={found.guide} />;
  if (found?.order.status === "expired") return <Message title="입금 기한이 지나 주문이 취소됐어요."><p>이미 입금했다면 {business.email}으로 주문 번호를 알려 주세요. 파일을 보내드리거나 모두 돌려드려요.</p>{number}{back}</Message>;
  if (found) return <Message title="취소된 주문이에요.">{number}{back}</Message>;
  if (isMissing(problem)) return <Message title="이 브라우저에서 주문을 찾지 못했어요."><p>주문한 기기와 브라우저에서 열거나, 입금 안내 메일을 봐 주세요.</p>{back}</Message>;
  if (problem) return <Message title="화면을 불러오지 못했어요."><p>인터넷 연결을 확인하고 다시 불러와 주세요.</p><button type="button" className="sh-btn" onClick={load}>다시 불러오기</button></Message>;
  return <Message title="불러오고 있어요." />;
}

function Transfer({ order, guide }: { order: OrderView; guide: GuideView }) {
  const { mail, asked } = useMail(order.id);
  const [copied, setCopied] = useState<"" | "yes" | "no">("");
  const amount = won(order.amount);
  const sent = mail?.status === "accepted";
  const sending = !asked || mail?.status === "ready" || mail?.status === "sending";
  // 은행 앱에 따라 붙임표를 받지 않는 칸이 있어 숫자만 복사한다.
  const copy = () => navigator.clipboard.writeText(guide.number.replace(/\D/g, "")).then(() => setCopied("yes"), () => setCopied("no"));
  const steps = [
    ["입금해 주세요", `은행 앱에서 이 계좌로 ${amount}을 보내 주세요.`],
    ["입금을 확인해요", "보통 하루 안, 늦어도 3영업일 안에 확인해요."],
    ["메일로 파일 받는 링크를 보내요", `${guide.email}으로 보내요. 메일이 안 보이면 스팸함도 봐 주세요.`],
  ] as const;
  return (
    <main className="sh-main">
      <div className="sh-intro">
        <Title ko="주문을 받았어요. 이제 입금해 주세요." en="Your order is in. Please transfer the payment." />
        <p role="status">{sent
          ? <>같은 내용을 <strong>{guide.email}</strong>으로도 보냈어요. 이 화면은 닫아도 괜찮아요.</>
          : sending
            ? <>같은 내용을 <strong>{guide.email}</strong>으로도 보내고 있어요.</>
            : "입금 안내 메일은 보내지 못했어요. 이 화면을 캡처하거나 계좌번호와 기한을 적어 두세요."}</p>
      </div>
      <div className="sh-pair">
        <section className="sh-box is-sage">
          <Small ko="보낼 곳" en="Transfer to" />
          <dl className="sh-send">
            <div><dt>계좌번호 <En>Account number</En></dt><dd>{guide.bank}<strong className="is-big">{guide.number}</strong></dd><button type="button" className="sh-btn is-quiet" onClick={copy}>{copied === "yes" ? "복사했어요" : "계좌번호 복사"}</button></div>
            <div><dt>예금주 <En>Account holder</En></dt><dd><strong>{guide.holder}</strong></dd></div>
            <div><dt>금액 <En>Amount</En></dt><dd><strong className="is-big">{amount}</strong></dd></div>
            <div><dt>입금자 이름 <En>Name on the transfer</En></dt><dd><strong>{guide.payer}</strong></dd></div>
            <div><dt>입금 기한 <En>Pay by</En></dt><dd><strong>{deadline(guide.dueAt)}</strong></dd></div>
          </dl>
          <p className="sh-fine" role="status">{copied === "no" ? "복사하지 못했어요. 계좌번호를 길게 눌러 복사해 주세요." : `다른 이름으로 보냈다면 ${business.email}으로 알려 주세요. 그래야 입금을 찾을 수 있어요.`}</p>
        </section>
        <div>
          <section>
            <Small ko="이렇게 진행돼요" en="What happens next" />
            <ol className="sh-steps">{steps.map(([title, text]) => <li key={title}><strong>{title}</strong>{text}</li>)}</ol>
          </section>
          <section>
            <Small ko="주문 내용" en="Your order" />
            <Rows className="is-open" rows={[["주문 번호", order.id], ["상품", order.name], ["이메일", guide.email], ["주문한 때", moment(order.createdAt)]]} />
            <p className="sh-fine">마음이 바뀌었다면 입금하지 않아도 돼요. 기한이 지나면 주문이 저절로 취소돼요.</p>
          </section>
        </div>
      </div>
    </main>
  );
}
