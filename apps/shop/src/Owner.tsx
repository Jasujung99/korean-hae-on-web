// 원장님의 주문 확인 화면(/owner/…). 새 주문 알림의 링크로만 들어온다. 열기만 해서는 아무것도 바뀌지 않는다.
import { useCallback, useEffect, useState } from "react";
import type { OwnerAction, OwnerView } from "../shared/api.ts";
import { deadline, moment } from "../shared/dates.ts";
import { won } from "../shared/products.ts";
import { ApiError, openOwner, ownerAct } from "./api.ts";
import logo from "./assets/logo-row.svg";
import { Message } from "./Done.tsx";
import { Rows } from "./ui.tsx";

export function Owner({ token }: { token: string }) {
  const [order, setOrder] = useState<OwnerView | null>(null);
  const [problem, setProblem] = useState("");
  const load = useCallback(() => {
    setProblem("");
    openOwner(token).then(setOrder, (error) => setProblem(error instanceof ApiError ? error.code : "unknown"));
  }, [token]);
  useEffect(load, [load]);
  return (
    <div className="sh-page">
      <header className="sh-header"><div><img src={logo} alt="해온 haeon" /><span className="sh-app">주문 확인</span></div></header>
      {order ? <Desk token={token} order={order} onChange={setOrder} />
        : problem === "no_link" ? <Message title="주문을 찾지 못했어요."><p>새 주문 알림의 링크를 다시 눌러 주세요. 지운 지 오래된 주문이면 열리지 않아요.</p></Message>
        : problem ? <Message title="화면을 불러오지 못했어요."><p>인터넷 연결을 확인하고 다시 불러와 주세요.</p><button type="button" className="sh-btn" onClick={load}>다시 불러오기</button></Message>
        : <Message title="불러오고 있어요." />}
    </div>
  );
}

/** 지금 상태를 알리는 세 줄 */
function headOf({ status, payer, buyer, amount, dueAt, mail }: OwnerView): { state: string; title: string; text: string } {
  const failed = mail?.status === "failed" || mail?.status === "unknown";
  if (status === "paid") {
    if (mail?.status === "accepted") return { state: "입금 확인함", title: "파일 받는 메일을 보냈어요.", text: `${buyer} 님에게 ${moment(mail.at!)}에 보냈어요.` };
    return failed
      ? { state: "입금 확인함", title: "메일을 아직 보내지 못했어요.", text: "입금 확인은 저장했어요. 조금 뒤 저절로 다시 보내고, 그래도 안 되면 Gmail로 알려요." }
      : { state: "입금 확인함", title: "파일 받는 메일을 보내고 있어요.", text: "이 화면은 닫아도 괜찮아요." };
  }
  if (status === "cancelled") return { state: "환불 완료", title: "환불을 마쳤어요.", text: mail?.status === "accepted" ? `${buyer} 님에게 환불 안내 메일을 보냈고, 파일 받는 링크를 닫았어요.` : "파일 받는 링크를 닫았어요. 환불 안내 메일은 조금 뒤 저절로 보내요." };
  const title = `${payer}, ${won(amount)}`;
  return status === "expired"
    ? { state: "기한이 지나 취소됨", title, text: `입금 기한은 ${deadline(dueAt)}이었어요. 늦게라도 입금됐다면 입금 확인을 눌러 파일을 보낼 수 있어요.` }
    : { state: "입금 기다리는 중", title, text: `은행 앱에서 이 이름과 금액이 들어왔는지 봐 주세요. 입금 기한은 ${deadline(dueAt)}이에요.` };
}

function Desk({ token, order, onChange }: { token: string; order: OwnerView; onChange: (order: OwnerView) => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const { state, title, text } = headOf(order);
  const amount = won(order.amount);
  const paid = order.status === "paid";
  const done = order.status === "cancelled";

  async function act(action: OwnerAction) {
    setBusy(true);
    setNotice("");
    try {
      onChange(await ownerAct(token, action));
      setAsking(false);
    } catch (error) {
      const code = error instanceof ApiError ? error.code : "";
      setNotice(code === "mail_wait" ? "방금 보냈거나 여러 번 보냈어요. 잠시 뒤 다시 눌러 주세요." : code === "offline" ? "연결이 끊겼어요. 인터넷을 확인하고 다시 눌러 주세요." : "처리하지 못했어요. 다시 눌러 주세요.");
    }
    setBusy(false);
  }
  const ask = paid
    ? { question: `${amount}을 손님에게 보냈나요?`, text: "누르면 손님에게 환불 안내 메일이 가고, 파일 받는 링크가 닫혀요.", yes: "네, 환불 끝내기", action: "refunded" as const }
    : { question: `${amount}이 들어온 것을 보았나요?`, text: "누르면 손님에게 파일 받는 링크가 바로 가요. 보낸 메일은 되돌릴 수 없어요.", yes: "네, 메일 보내기", action: "paid" as const };

  return (
    <main className="sh-main">
      <div className="sh-pair is-owner">
        <div>
          <section className="sh-now" aria-live="polite">
            <p>{state}</p>
            <h1>{title}</h1>
            <p>{text}</p>
          </section>
          {asking ? (
            <section className="sh-box is-lavender">
              <p className="sh-ask">{ask.question}</p>
              <p>{ask.text}</p>
              <p className="sh-btns">
                <button type="button" className="sh-btn is-main" disabled={busy} onClick={() => act(ask.action)}>{busy ? "처리하는 중" : ask.yes}</button>
                <button type="button" className="sh-btn is-main is-quiet" disabled={busy} onClick={() => setAsking(false)}>아직이에요</button>
              </p>
            </section>
          ) : paid ? (
            <>
              {order.mail && order.mail.status !== "ready" && order.mail.status !== "sending" && (
                <section>
                  <p className="sh-fine">손님이 메일을 못 받았다고 하면 다시 보내 주세요. 전에 보낸 링크도 그대로 열려요.</p>
                  <p className="sh-btns"><button type="button" className="sh-btn is-quiet" disabled={busy} onClick={() => act("resend")}>{busy ? "보내는 중" : "메일 다시 보내기"}</button></p>
                </section>
              )}
              <section className="sh-refund">
                <h2 className="sh-heading">환불할 때</h2>
                <ol>
                  <li>손님에게 환불받을 계좌를 메일로 물어봐요.</li>
                  <li>은행 앱에서 {amount}을 보내요. 신청한 날부터 3영업일 안이에요.</li>
                  <li>보낸 뒤에 아래 단추를 눌러요.</li>
                </ol>
                <p className="sh-btns"><button type="button" className="sh-btn is-main is-quiet" onClick={() => setAsking(true)}>환불 완료</button></p>
              </section>
            </>
          ) : !done && (
            <section>
              <p className="sh-btns"><button type="button" className="sh-btn is-main" onClick={() => setAsking(true)}>입금 확인</button></p>
              <p className="sh-tip">이름이나 금액이 다르면 누르지 말고 손님에게 메일로 물어봐 주세요.</p>
            </section>
          )}
          <p className="sh-status" role="status">{notice}</p>
        </div>
        <section className="sh-box is-sage">
          <h2 className="sh-heading">주문 내용</h2>
          <Rows className="is-open" rows={[
            ["입금자 이름", <strong>{order.payer}</strong>],
            ["금액", <strong>{amount}</strong>],
            ["주문한 사람", order.buyer],
            ["이메일", <a href={`mailto:${order.email}`}>{order.email}</a>],
            ["상품", order.name],
            ["주문한 때", moment(order.createdAt)],
            ["입금 확인", order.paidAt ? moment(order.paidAt) : "아직 확인 전이에요"],
            ["파일 받기", done ? "링크를 닫았어요" : !paid ? "아직 링크를 보내지 않았어요" : order.downloadedAt ? `${moment(order.downloadedAt)}에 받기 시작했어요` : "아직 받지 않았어요"],
            ["주문 번호", order.id],
          ]} />
        </section>
      </div>
    </main>
  );
}
