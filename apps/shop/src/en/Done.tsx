// 해외용 영어 결제 확인과 파일 받기.
import { useState } from "react";
import type { OrderView } from "../../shared/api.ts";
import { money, paperName, papers, type Paper } from "../../shared/products.ts";
import { fileUrl } from "../api.ts";
import { day, isMissing, Message, useOrder } from "../Done.tsx";
import { Rows } from "../ui.tsx";
import { Mail, PaddleNet } from "./parts.tsx";

const PAPER: Record<Paper, { size: string; use: string }> = {
  a4: { size: "210 × 297 mm · PDF, 4.6 MB", use: "The standard size in most countries." },
  letter: { size: "8.5 × 11 in · PDF, 4.6 MB", use: "The standard size in the United States and Canada." },
};

function FilesEn({ order }: { order: OrderView }) {
  const [got, setGot] = useState<Paper[]>([]);
  return (
    <main className="sh-main">
      <h1 className="sh-title">Your files are ready.</h1>
      <div className="sh-order">
        <div className="sh-details is-files">
          <p className="sh-lead">Download the file that fits your printer paper. You can take both.</p>
          <section className="sh-box is-lavender" aria-live="polite">
            {got.length ? (
              <><p><strong>Your download has started</strong></p><p>A refund for a change of mind is no longer guaranteed. If a file is faulty or not as described, you can still get one.</p></>
            ) : (
              <><p><strong>Before you download</strong></p><p>Once a download starts, a refund for a change of mind isn’t guaranteed.</p></>
            )}
          </section>
          <ul className="sh-files">{papers.map((paper) => (
            <li key={paper}>
              <strong>{paperName[paper]}</strong>
              <p><b>{PAPER[paper].size}</b><span>{PAPER[paper].use}</span></p>
              <a className="sh-btn" href={fileUrl(order.id, paper)} aria-label={`Download the ${paperName[paper]} PDF`} onClick={() => setGot((list) => [...list, paper])}>{got.includes(paper) ? "Download again" : "Download"}</a>
            </li>
          ))}</ul>
          <p>If a file doesn’t open or isn’t as described, email your order number to <Mail />. You can get a refund even after downloading. <a href="/en/refund">Refund policy</a></p>
          <p>Paddle has emailed your receipt. For questions about the payment, go to <PaddleNet />.</p>
        </div>
        <section className="sh-box is-sage sh-summary">
          <h2 className="sh-heading">Your order</h2>
          <Rows className="is-open" rows={[["Order number", order.id], ["Item", "Hangul Writing Workbook"], ["Total", `${money(order.amount, order.currency)}, tax included`], ["Paid on", day(order.createdAt, 0, "en-US")], ["Download again", `Until ${day(order.createdAt, 1, "en-US")}, one year from the day you paid`]]} />
        </section>
      </div>
    </main>
  );
}

export function DoneEn({ id, message }: { id: string; message?: string }) {
  const { order, problem, checking, check } = useOrder(id, message);
  const back = <a className="sh-btn is-quiet" href="/en">Back to the workbook</a>;
  const again = <button type="button" className="sh-btn" onClick={check}>Check again</button>;
  const number = <p className="sh-number">Order number {id}</p>;

  if (checking) return <Message title="Checking your payment." />;
  if (isMissing(problem)) return <Message title="We couldn’t find this order in this browser."><p>Open this page on the device and browser you paid with.</p>{back}</Message>;
  if (problem) return <Message title="We couldn’t check your payment."><p>Please check again in a moment. You don’t need to pay again.</p>{number}{again}</Message>;
  switch (order?.status) {
    case "paid":
      return <FilesEn order={order} />;
    case "mismatch":
      return <Message title="Your payment doesn’t match the order."><p>We haven’t opened the files. Please don’t pay again. Email your order number to <Mail />.</p>{number}</Message>;
    case "cancelled":
      return <Message title="This order was canceled."><p>Hangul Writing Workbook · {money(order.amount, order.currency)}</p>{number}{back}</Message>;
    case "failed":
      return <Message title="Your payment didn’t go through."><p>{message ?? "Please check your card and try again."}</p>{back}</Message>;
    default:
      if (message) return <Message title="Your payment didn’t go through."><p>{message}</p>{back}</Message>;
      return <Message title="Your payment isn’t complete yet."><p>If you just paid, please check again in a moment.</p>{number}{again}{back}</Message>;
  }
}
