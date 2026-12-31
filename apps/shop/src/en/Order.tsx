// 국외 주문(/en/order): 페이팔. 페이팔 키와 서버가 준비되기 전이라 칸과 단추를 막아 둔다.
// 노란 단추는 페이팔의 JS SDK가 그리는 것이므로 흉내 내어 만들지 않는다.
import { money, type Product } from "../../shared/products.ts";
import { image } from "../Product.tsx";
import { Ko } from "./parts.tsx";

export function OrderEn({ product }: { product: Product }) {
  return (
    <main className="sh-main">
      <h1 className="sh-title">Checkout</h1>
      <form className="sh-order" onSubmit={(event) => event.preventDefault()}>
        <section className="sh-box is-sage sh-summary">
          <h2 className="sh-heading">Your order</h2>
          <div className="sh-item">
            <img src={image("p01")} alt="Cover of the Hangul Writing Workbook" width="1000" height="1413" />
            <p><strong>Hangul Writing Workbook</strong><Ko>{product.name}</Ko><span>A4 and US Letter PDFs, 33 pages each</span></p>
          </div>
          <p className="sh-total"><span>Total</span><strong>{money(product.usdCents, "USD")}</strong></p>
        </section>

        <div className="sh-details">
          <section>
            <h2 className="sh-heading">Payment</h2>
            <p>Pay with PayPal. You’ll pay in a PayPal window, and haeon never receives your card number.</p>
            <p>PayPal accounts registered in Korea can’t pay here. Please pay by Korean bank transfer instead.</p>
            <a className="sh-switch" href="/order"><b>Pay by Korean bank transfer</b> <Ko>한국 계좌이체로 주문하기</Ko></a>
          </section>
          <section>
            <h2 className="sh-heading">Your details</h2>
            <fieldset className="sh-fields" disabled>
              <div className="sh-field is-email">
                <label htmlFor="order-email">Email</label>
                <input id="order-email" type="email" aria-describedby="order-email-hint" />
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
          <label className="sh-agree"><input type="checkbox" disabled /><span>I’ve checked my order and agree to the terms and conditions and the refund policy. I understand that once I start a download, I can’t get a refund for a change of mind. (Required)</span></label>
          <button type="submit" className="sh-btn is-main" disabled>Orders aren’t open yet</button>
          <p className="sh-tip">You’re buying from haeon (Haeum Korean). PayPal handles the payment and emails your receipt.</p>
        </div>
      </form>
    </main>
  );
}
