// 개발 서버에서 키가 없을 때만 뜨는 가짜 결제창. 배포본에는 들어가지 않는다.
import { useEffect, useRef } from "react";
import type { PortOneRequest } from "../shared/api.ts";
import { won } from "../shared/products.ts";
import type { PayResult } from "./pay.ts";

export default function FakePayWindow({ pay, onClose }: { pay: PortOneRequest; onClose: (result: PayResult) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal?.();
  }, []);
  async function settle(outcome: "paid" | "failed" | "wrong-amount") {
    await fetch("/api/dev/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ paymentId: pay.paymentId, channelKey: pay.channelKey, amount: pay.totalAmount, outcome }) });
    onClose(outcome === "failed" ? { kind: "done", message: "카드 한도를 넘었어요. (가짜 실패)" } : { kind: "done" });
  }
  const cancel = () => onClose({ kind: "done", message: "결제창을 닫았어요." });
  return (
    <dialog ref={dialog} className="sh-fake" aria-label="가짜 결제창" onCancel={cancel}>
      <p className="sh-fake-kicker">가짜 결제창 · 돈이 나가지 않아요</p>
      <p className="sh-fake-title">{pay.orderName}</p>
      <p className="sh-fake-amount">{won(pay.totalAmount)}</p>
      <button type="button" className="sh-btn" onClick={() => settle("paid")}>결제 성공</button>
      <button type="button" className="sh-btn is-quiet" onClick={() => settle("failed")}>결제 실패</button>
      <button type="button" className="sh-btn is-quiet" onClick={() => settle("wrong-amount")}>100원만 결제된 것처럼</button>
      <button type="button" className="sh-btn is-quiet" onClick={cancel}>창 닫기</button>
    </dialog>
  );
}
