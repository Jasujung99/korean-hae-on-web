// 해외용 영어 결제 확인과 파일 받기.
import { useState } from "react";
import type { OrderView, PayMethod } from "../../shared/api.ts";
import { money, paperName, papers, type Paper } from "../../shared/products.ts";
import { day } from "../../shared/dates.ts";
import { fileUrl, linkFileUrl } from "../api.ts";
import { isMissing, Message, useLink, useMail, useOrder } from "../Done.tsx";
import { Rows } from "../ui.tsx";
import { Mail, PaddleNet } from "./parts.tsx";

const PAPER: Record<Paper, { size: string; use: string }> = {
  a4: { size: "210 × 297 mm · PDF, 4.6 MB", use: "The standard size in most countries." },
  letter: { size: "8.5 × 11 in · PDF, 4.6 MB", use: "The standard size in the United States and Canada." },
};

const METHOD: Record<PayMethod, string> = { card: "Card", bank: "Korean bank transfer", paypal: "PayPal", paddle: "Paddle" };

function MailNoteEn({ id }: { id: string }) {
  const { mail, busy, result, resend } = useMail(id);
  if (!mail) return null;
  const here = "You can still download your files on this page.";
  const words = {
    ready: "We’re emailing your download link.",
    sending: "We’re emailing your download link.",
    accepted: `${result === "again" ? "We’ve emailed your download link again." : "We’ve emailed your download link."} It works on any device for one year. If you don’t see it, check your spam folder.`,
    failed: `We couldn’t send your download link yet. ${here}`,
    unknown: `We’re not sure your download link was sent. If you don’t see it, send it again. ${here}`,
    skipped: "",
  }[mail.status];
  return (
    <section className="sh-mail">
      <h2 className="sh-heading">Your download link</h2>
      <p>{mail.to ? <strong>{mail.to}</strong> : "Sent to the email you gave Paddle."}</p>
      <p role="status">{words}{result === "wait" && " We just sent it. Please try again in a minute."}{result === "error" && " We couldn’t send it again. Please try again in a moment."}</p>
      {mail.canResend && <button type="button" className="sh-btn is-quiet" disabled={busy} onClick={resend}>{busy ? "Sending" : "Send it again"}</button>}
      <p className="sh-tip">If the address was wrong or the email doesn’t come, send your order number to <Mail />.</p>
    </section>
  );
}

function FilesEn({ order, token }: { order: OrderView; token?: string }) {
  const [got, setGot] = useState<Paper[]>([]);
  // 패들은 환불을 패들이 정하므로 다르게 적는다.
  const paddle = order.method === "paddle";
  const paid = order.paidAt ?? order.createdAt;
  return (
    <main className="sh-main">
      <h1 className="sh-title">Your files are ready.</h1>
      <div className="sh-order">
        <div className="sh-details is-files">
          <p className="sh-lead">Download the file that fits your printer paper. You can take both.</p>
          <section className="sh-box is-lavender" aria-live="polite">
            {got.length ? (
              <><p><strong>Your download has started</strong></p><p>{paddle ? "A refund for a change of mind is no longer guaranteed. If a file is faulty or not as described, you can still get one." : "We can no longer refund a change of mind. If a file is faulty or not as described, you can still get a refund."}</p></>
            ) : (
              <><p><strong>Before you download</strong></p><p>{paddle ? "Once a download starts, a refund for a change of mind isn’t guaranteed." : "Once a download starts, we can’t refund a change of mind."}</p></>
            )}
          </section>
          <ul className="sh-files">{papers.map((paper) => (
            <li key={paper}>
              <strong>{paperName[paper]}</strong>
              <p><b>{PAPER[paper].size}</b><span>{PAPER[paper].use}</span></p>
              <a className="sh-btn" href={token ? linkFileUrl(token, paper) : fileUrl(order.id, paper)} aria-label={`Download the ${paperName[paper]} PDF`} onClick={() => setGot((list) => [...list, paper])}>{got.includes(paper) ? "Download again" : "Download"}</a>
            </li>
          ))}</ul>
          {!token && <MailNoteEn id={order.id} />}
          <p>If a file doesn’t open or isn’t as described, email your order number to <Mail />. You can get a refund even after downloading. <a href="/en/refund">Refund policy</a></p>
          {paddle && <p>Paddle has emailed your receipt. For questions about the payment, go to <PaddleNet />.</p>}
          {order.method === "paypal" && <p>PayPal emails your payment receipt separately.</p>}
        </div>
        <section className="sh-box is-sage sh-summary">
          <h2 className="sh-heading">Your order</h2>
          <Rows className="is-open" rows={[["Order number", order.id], ["Item", "Hangul Writing Workbook"], ["Total", `${money(order.amount, order.currency)}${paddle ? ", tax included" : ""}`], ["Paid with", METHOD[order.method]], ["Paid on", day(paid, {}, "en")], ["Download again", `Until ${day(paid, { years: 1 }, "en")}, one year from the day you paid`]]} />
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
  if (isMissing(problem)) return <Message title="We couldn’t find this order in this browser."><p>Open this page on the device and browser you paid with, or use the link in your order email.</p>{back}</Message>;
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
      if (order?.pending) return <Message title="PayPal is reviewing your payment."><p>This can take a while. When it goes through, we’ll email your download link. Please don’t pay again.</p>{number}{again}</Message>;
      if (message) return <Message title="Your payment didn’t go through."><p>{message}</p>{back}</Message>;
      return <Message title="Your payment isn’t complete yet."><p>If you just paid, please check again in a moment.</p>{number}{again}{back}</Message>;
  }
}

export function LinkFilesEn({ token }: { token: string }) {
  const { order, problem, load } = useLink(token);
  const back = <a className="sh-btn is-quiet" href="/en">Back to the workbook</a>;
  if (problem === "no_link") return <Message title="We couldn’t find this link."><p>Please press the button in your order email again. If it still doesn’t open, send your order number to <Mail />.</p>{back}</Message>;
  if (problem === "expired") return <Message title="This link has expired."><p>You can download the files for one year from the day you pay. If you need help, send your order number to <Mail />.</p>{back}</Message>;
  if (problem) return <Message title="This page didn’t load."><p>Check your connection and reload.</p><button type="button" className="sh-btn" onClick={load}>Reload</button></Message>;
  if (!order) return <Message title="Loading." />;
  if (order.status !== "paid") return <Message title="This order was canceled."><p>Hangul Writing Workbook · {money(order.amount, order.currency)}</p><p>The files can’t be downloaded after a refund.</p><p className="sh-number">Order number {order.id}</p>{back}</Message>;
  return <FilesEn order={order} token={token} />;
}
