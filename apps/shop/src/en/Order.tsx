// 국외 주문(/en/order): 페이팔. 노란 단추와 카드 단추는 페이팔의 JS SDK가 그린다(paypal.ts).
import { useEffect, useRef, useState } from "react";
import type { ShopView } from "../../shared/api.ts";
import { readEmail, suggestEmail } from "../../shared/buyer.ts";
import { money, type Product } from "../../shared/products.ts";
import { ApiError, checkOrder, createOrder } from "../api.ts";
import { image } from "../Product.tsx";
import { Ko, Mail } from "./parts.tsx";
import { preparePayPal, type PayPalSession, type PayPalSessions } from "./paypal.ts";

const NOTICE: Record<string, string> = {
  offline: "You’re offline. Check your connection and try again.",
  too_many: "You’ve started too many orders today. Please try again tomorrow.",
  busy: "We can’t take more orders today. Please try again tomorrow.",
};
const AGAIN = "You haven’t paid yet. Press a button to try again.";
const UNOPENED = "PayPal couldn’t open. Please try again.";

export function OrderEn({ product, shop, onPaid }: { product: Product; /** 없으면 아직 주문을 받지 않는다 */ shop: ShopView | null; onPaid: (id: string) => void }) {
  const [email, setEmail] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [notice, setNotice] = useState("");
  /** 페이팔 단추는 새 창이 열리고, 카드 단추는 그 자리에서 카드 양식이 펼쳐진다. */
  const [paying, setPaying] = useState<"window" | "card" | null>(null);
  const [sessions, setSessions] = useState<PayPalSessions | "failed" | null>(null);
  const address = readEmail(email);
  const meant = suggestEmail(address ?? "");
  const paypal = shop?.paypal;
  /** 페이팔이 부르는 함수들이 늘 지금 값을 보게 한다. */
  const now = useRef({ email: "", id: "", problem: "", onPaid });
  now.current.onPaid = onPaid;

  useEffect(() => {
    if (!paypal) return;
    let left = false;
    const stop = (text: string) => {
      setNotice(text);
      setPaying(null);
    };
    /** 서버에 묻는다. 승인했으면 이때 돈을 받는다. 결제되지 않은 것이 분명할 때만 이 화면에 남는다. */
    const finish = async (fallback: string) => {
      const { id, onPaid: open } = now.current;
      const order = await checkOrder(id).catch(() => null);
      if (order?.status === "failed") return stop("PayPal couldn’t take this payment, and you weren’t charged. Please try another card or PayPal account.");
      if (order?.status === "waiting" && !order.pending) return stop(fallback);
      open(id);
    };
    preparePayPal(paypal, (product.usdCents / 100).toFixed(2), {
      async createOrder() {
        try {
          const { pay } = await createOrder({ productId: product.id, channel: "paypal", email: now.current.email });
          if (pay.kind !== "paypal") throw new Error("wrong order");
          now.current.id = pay.paymentId;
          return { orderId: pay.paypalId };
        } catch (error) {
          now.current.problem = (error instanceof ApiError && NOTICE[error.code]) || "";
          throw error;
        }
      },
      onApprove: () => finish("PayPal hasn’t confirmed this payment yet. Please check your email from PayPal before you try again."),
      onCancel: () => stop(AGAIN),
      onError() {
        const { id, problem } = now.current;
        if (id) void finish(AGAIN);
        else stop(problem || UNOPENED);
      },
    }).then((found) => !left && setSessions(found), () => !left && setSessions("failed"));
    return () => { left = true; };
  }, [paypal, product]);

  function pay(way: "window" | "card", session: PayPalSession) {
    if (!address) {
      setNotice(email.trim() ? "Please check your email address." : "Enter your email to continue.");
      document.getElementById("order-email")?.focus();
      return;
    }
    if (!agreed) return setNotice("Check the box above to continue.");
    Object.assign(now.current, { email: address, id: "", problem: "" });
    setNotice("");
    setPaying(way);
    // 브라우저가 창을 막지 않도록, 누른 순간에 다른 일을 기다리지 않고 바로 연다. 주문은 창이 열린 뒤 만든다.
    session.start({ presentationMode: "auto", loadingScreen: { label: "connecting" } }).catch(() => {
      if (now.current.id) return; // 창이 열린 뒤의 일은 위의 함수들이 맡는다.
      setNotice(now.current.problem || UNOPENED);
      setPaying(null);
    });
  }

  const shown = sessions && sessions !== "failed" ? sessions : null;
  return (
    <main className="sh-main">
      <h1 className="sh-title">Checkout</h1>
      <div className="sh-order">
        <section className="sh-box is-sage sh-summary">
          <h2 className="sh-heading">Your order</h2>
          <div className="sh-item">
            <img src={image("p01")} alt={`Cover of the ${product.nameEn}`} width="1000" height="1413" />
            <p><strong>{product.nameEn}</strong><Ko>{product.name}</Ko><span>A4 and US Letter PDFs, 33 pages each</span></p>
          </div>
          <p className="sh-total"><span>Total</span><strong>{money(product.usdCents, "USD")}</strong></p>
        </section>

        <div className="sh-details">
          <section>
            <h2 className="sh-heading">Payment</h2>
            <p>{shown?.card
              ? "Pay with your PayPal account, or with a debit or credit card. PayPal handles both, and haeon never receives your card number."
              : "Pay with PayPal. You’ll pay in a PayPal window, and haeon never receives your card number."}</p>
            <p>PayPal accounts registered in Korea can’t pay here. Please pay by Korean bank transfer instead.</p>
            <a className="sh-switch" href="/order"><b>Pay by Korean bank transfer</b> <Ko>한국 계좌이체로 주문하기</Ko></a>
          </section>
          <section>
            <h2 className="sh-heading">Your details</h2>
            <fieldset className="sh-fields" disabled={!paypal || !!paying}>
              <div className="sh-field is-email">
                <label htmlFor="order-email">Email</label>
                <input id="order-email" type="email" autoComplete="email" value={email} onChange={(event) => { setEmail(event.target.value); setNotice(""); }} aria-describedby="order-email-hint" />
                {meant && <p className="sh-meant" role="status">Did you mean <button type="button" onClick={() => setEmail(meant)}>{meant}</button>?</p>}
                <p className="sh-tip" id="order-email-hint">We’ll send your download link here. It can be different from your PayPal email.</p>
              </div>
            </fieldset>
            <p className="sh-fine">We use these details only to handle your order and answer your questions. If you’re under 14, please ask a parent or guardian to order. <a href="/en/privacy">Privacy policy</a></p>
          </section>
          <section className="sh-box is-lavender">
            <h2 className="sh-heading">Before you pay</h2>
            <ul className="sh-dots">
              <li>You can get a full refund within 14 days if you haven’t downloaded a file.</li>
              <li>Once you start downloading the A4 or the Letter file, we can’t refund a change of mind.</li>
              <li>If a file is faulty or not as described, you can get a refund even after downloading.</li>
              <li>If a minor pays without a parent or guardian’s consent, the minor or the guardian may cancel the order.</li>
              <li>If the law where you live gives you more rights, you keep them.</li>
            </ul>
            <p className="sh-links"><a href="/en/terms">Terms and conditions</a><a href="/en/refund">Refund policy</a></p>
          </section>
        </div>

        <div className="sh-pay">
          {paying === "window" && (
            <div className="sh-paying" role="status">
              <h2 className="sh-heading">Finish paying in the PayPal window.</h2>
              <p>Keep this page open. Your files will open here as soon as the payment goes through.</p>
            </div>
          )}
          {paying !== "window" && <label className="sh-agree"><input type="checkbox" checked={agreed} disabled={!paypal || !!paying} onChange={(event) => { setAgreed(event.target.checked); setNotice(""); }} /><span>I’ve checked my order and agree to the terms and conditions and the refund policy. I understand that once I start a download, I can’t get a refund for a change of mind. (Required)</span></label>}
          {!paypal && <button type="button" className="sh-btn is-main" disabled>Orders aren’t open yet</button>}
          {paypal && !sessions && <p role="status">Loading PayPal.</p>}
          {sessions === "failed" && <><p role="status">PayPal didn’t load. Check your connection and reload this page.</p><button type="button" className="sh-btn" onClick={() => window.location.reload()}>Reload</button></>}
          {shown && !shown.account && !shown.card && <p role="status">PayPal isn’t available on this device. Please write to <Mail />.</p>}
          {paying === "card" && <p role="status">Enter your card details below. PayPal may take a few seconds to show the form.</p>}
          {/* 결제하는 동안에는 단추를 지우지 않고 감추기만 한다. 카드 양식은 카드 단추 아래에 펼쳐지므로 감추지 않는다. */}
          <div className="sh-paypal" hidden={!shown || paying === "window"}>
            {shown?.account && <paypal-button type="pay" class="paypal-gold" hidden={paying === "card"} onClick={() => pay("window", shown.account!)} />}
            {shown?.card && <paypal-basic-card-container><paypal-basic-card-button onClick={() => pay("card", shown.card!)} /></paypal-basic-card-container>}
          </div>
          <p className="sh-status" role="status">{notice}</p>
          <p className="sh-tip">You’re buying from haeon (Haeum Korean). PayPal handles the payment and emails your receipt.</p>
        </div>
      </div>
    </main>
  );
}
