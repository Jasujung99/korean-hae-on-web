// 해외용 영어 주문(달러, 패들). 이메일과 나라는 패들 결제창에서 받는다.
import { useState, type FormEvent } from "react";
import type { ShopView } from "../../shared/api.ts";
import { money, type Product } from "../../shared/products.ts";
import { ApiError, createOrder } from "../api.ts";
import { openPayWindow, unpaidReason } from "../pay.ts";
import { image } from "../Product.tsx";
import { Ko } from "./parts.tsx";

export function CheckoutEn({ product, shop, onPaid }: { product: Product; /** 없으면 아직 결제를 받지 않는다 */ shop: ShopView | null; onPaid: (id: string) => void }) {
  const [agreed, setAgreed] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const channel = shop?.channels.find((item) => item.kind === "paddle");
  const price = money(product.usdCents, "USD");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !channel) return;
    if (!agreed) return setNotice("Check the box above to continue.");
    setNotice("");
    setBusy(true);
    try {
      const { pay } = await createOrder({ productId: product.id, channel: channel.id, name: "", email: "", phone: "" });
      const reason = await unpaidReason(pay.paymentId, await openPayWindow(pay));
      if (reason === null) return onPaid(pay.paymentId);
      setNotice(`Your payment didn’t go through. ${reason}`);
    } catch (error) {
      setNotice(error instanceof ApiError && error.code === "offline" ? "You’re offline. Check your connection and try again." : "The payment window couldn’t open. Please try again.");
    }
    setBusy(false);
  }

  return (
    <main className="sh-main">
      <h1 className="sh-title">Checkout</h1>
      <form className="sh-order" onSubmit={submit} noValidate>
        <section className="sh-box is-sage sh-summary">
          <h2 className="sh-heading">Your order</h2>
          <div className="sh-item">
            <img src={image("p01")} alt="Cover of the Hangul Writing Workbook" width="1000" height="1413" />
            <p><strong>Hangul Writing Workbook</strong><Ko>{product.name}</Ko><span>A4 and US Letter PDFs, 33 pages each</span></p>
          </div>
          <p className="sh-total"><span>Total, tax included</span><strong>{price}</strong></p>
        </section>

        <div className="sh-details">
          <section>
            <h2 className="sh-heading">Payment</h2>
            <p>Pay by card or PayPal. When you press the button, Paddle’s payment window opens. Tax is included in the price, and haeon never receives your card number.</p>
            <a className="sh-switch" href="/checkout"><b>Pay with a Korean card instead</b> <Ko>한국 카드로 결제하기</Ko></a>
          </section>
          <section>
            <h2 className="sh-heading">Your details</h2>
            <p>You’ll enter your email and country in Paddle’s payment window. Paddle sends your receipt to that email.</p>
            <p className="sh-fine">We use these details only to handle your order and answer your questions. If you’re under 14, please ask a parent or guardian to order. <a href="/en/privacy">Privacy policy</a></p>
          </section>
          <section className="sh-box is-lavender">
            <h2 className="sh-heading">Before you pay</h2>
            <ul className="sh-dots">
              <li>You can get a full refund within 14 days if you haven’t downloaded a file.</li>
              <li>Once you start downloading the A4 or the Letter file, a refund for a change of mind isn’t guaranteed. Paddle reviews each request.</li>
              <li>If a file is faulty or not as described, you can get a refund even after downloading.</li>
              <li>If a minor pays without a parent or guardian’s consent, the minor or the guardian may cancel the order.</li>
              <li>If the law where you live gives you more rights, you keep them.</li>
            </ul>
            <p className="sh-links"><a href="/en/terms">Terms and conditions</a><a href="/en/refund">Refund policy</a></p>
          </section>
        </div>

        <div className="sh-pay">
          <label className="sh-agree"><input type="checkbox" checked={agreed} disabled={!channel} onChange={(event) => { setAgreed(event.target.checked); setNotice(""); }} /><span>I’ve checked my order and agree to the terms and conditions and the refund policy. I understand that once I start a download, a refund for a change of mind isn’t guaranteed. (Required)</span></label>
          <button type="submit" className="sh-btn is-main" disabled={busy || !channel}>{!channel ? "Orders aren’t open yet" : busy ? "Opening the payment window" : `Pay ${price}`}</button>
          <p className="sh-status" role="status">{notice}</p>
          <p className="sh-tip">Paddle.com is our online reseller and the Merchant of Record for this order. When you pay, Paddle’s <a href="https://www.paddle.com/legal/buyer-terms" target="_blank" rel="noopener">Buyer Terms</a> also apply.</p>
        </div>
      </form>
    </main>
  );
}
