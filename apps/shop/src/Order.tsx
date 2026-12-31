// 국내 주문(/order): 계좌이체. 주문하면 보낼 계좌를 보여 주는 화면(/order/guide)으로 간다.
import { useState, type FormEvent } from "react";
import type { ShopView } from "../shared/api.ts";
import { readBankBuyer, suggestEmail, type BuyerErrors } from "../shared/buyer.ts";
import { won, type Product } from "../shared/products.ts";
import { ApiError, createOrder, noticeOf } from "./api.ts";
import { image } from "./Product.tsx";
import { business, ConfirmEmail, En, Field, Meant, Small, Title } from "./ui.tsx";

const FIELDS = [
  { name: "name", label: "이름", en: "Name", type: "text", autoComplete: "name" },
  { name: "payer", label: "입금자 이름", en: "Name on the transfer", type: "text", autoComplete: "off", hint: "통장에 찍히는 이름을 적어 주세요. 이 이름으로 입금을 찾아요." },
  { name: "email", label: "이메일", en: "Email", type: "email", autoComplete: "email", hint: "계좌 안내와 파일 받는 링크를 이 주소로 보내요." },
] as const;
const EMPTY = { name: "", payer: "", email: "" };

export function Order({ product, shop, onOrdered }: { product: Product; /** 없으면 아직 주문을 받지 않는다 */ shop: ShopView | null; onOrdered: (id: string) => void }) {
  const [buyer, setBuyer] = useState(EMPTY);
  const [errors, setErrors] = useState<BuyerErrors>({});
  const [notice, setNotice] = useState("");
  const [agreed, setAgreed] = useState(false);
  /** '이 주소가 맞아요'에 표시한 주소. 주소를 고치면 표시가 풀린다. */
  const [confirmed, setConfirmed] = useState("");
  const [busy, setBusy] = useState(false);
  const typed = readBankBuyer(buyer);
  const email = typed.errors.email ? "" : typed.buyer.email;
  const meant = suggestEmail(email);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !shop) return;
    setErrors(typed.errors);
    const first = FIELDS.find((field) => typed.errors[field.name]);
    if (first) {
      setNotice(FIELDS.some((field) => !buyer[field.name].trim()) ? "이름, 입금자 이름, 이메일을 모두 적어 주세요." : "");
      document.getElementById(`order-${first.name}`)?.focus();
      return;
    }
    if (confirmed !== email) {
      setNotice("메일을 받을 주소가 맞는지 확인하고 표시해 주세요.");
      document.getElementById("confirm-email")?.focus();
      return;
    }
    if (!agreed) return setNotice("환불 안내 확인란에 표시하면 주문할 수 있어요.");
    setNotice("");
    setBusy(true);
    try {
      const { order } = await createOrder({ productId: product.id, channel: "bank", ...typed.buyer, payer: typed.payer });
      onOrdered(order.id);
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setNotice(noticeOf(error, "주문을 받지 못했어요. 다시 눌러 주세요."));
      setBusy(false);
    }
  }

  return (
    <main className="sh-main">
      <Title ko="주문하기" en="Checkout" />
      <form className="sh-order is-joined" onSubmit={submit} noValidate>
        <section className="sh-box is-sage sh-summary">
          <Small ko="주문 내용" en="Your order" />
          <div className="sh-item">
            <img src={image("p01")} alt={`${product.name} 표지`} width="1000" height="1413" />
            <p><strong>{product.name}</strong><En>{product.nameEn}</En><span>A4와 Letter PDF, 각 33쪽</span></p>
          </div>
          <p className="sh-total"><span>보낼 금액 <En>Total</En></span><strong>{won(product.price)}</strong></p>
        </section>

        <div className="sh-details">
          <section>
            <Small ko="결제 방법" en="Payment" />
            <p><strong>계좌이체</strong>로 결제해요. 주문하면 보낼 계좌와 금액을 보여 드리고 메일로도 보내요. 입금을 확인한 뒤 파일 받는 링크를 메일로 보내드려요. 보통 하루 안, 늦어도 3영업일 안에 보내요.</p>
            {/* 계좌이체만 열려 있으면 닫힌 화면으로 보내지 않는다. */}
            {(!shop || shop.paypal) && <a className="sh-switch" href="/en/order"><b>PayPal로 결제하기</b> <En>Pay with PayPal</En></a>}
          </section>
          <section>
            <Small ko="구매자 정보" en="Your details" />
            <fieldset className="sh-fields" disabled={!shop || busy}>
              {FIELDS.map(({ name, ...field }) => (
                <Field key={name} id={`order-${name}`} {...field} value={buyer[name]} error={errors[name]} onChange={(value) => setBuyer({ ...buyer, [name]: value })}>
                  {name === "email" && meant && <Meant email={meant} onPick={() => setBuyer({ ...buyer, email: meant })} />}
                </Field>
              ))}
            </fieldset>
            <p className="sh-fine">이 정보는 입금과 주문 확인, 문의 답변에만 써요. 만 14세 미만은 보호자가 주문해 주세요. <a href="/privacy">개인정보처리방침</a></p>
          </section>
          <section className="sh-box is-lavender">
            <Small ko="주문 전에 확인해 주세요" en="Before you order" />
            <ul className="sh-dots">
              <li>주문한 날부터 3일 안에 입금해 주세요. 입금하지 않으면 주문이 저절로 취소돼요.</li>
              <li>파일을 받기 전에는 파일 받는 메일이 온 날부터 7일 안에 전액 환불돼요.</li>
              <li>A4와 Letter 중 하나라도 받기 시작하면 단순 변심으로는 환불되지 않아요.</li>
              <li>파일에 문제가 있거나 설명과 다르면 받은 뒤에도 환불돼요.</li>
              <li>미성년자가 법정대리인의 동의 없이 결제하면 본인이나 법정대리인이 주문을 취소할 수 있어요.</li>
              <li>현금영수증이 필요하면 {business.email}으로 알려 주세요.</li>
            </ul>
            <p><En>Please transfer the payment within 3 days, or the order is cancelled automatically. You can get a full refund within 7 days if you haven’t downloaded the file. Once a download starts, we can’t refund a change of mind.</En></p>
            <p className="sh-links"><a href="/terms">이용약관</a><a href="/refund">환불 규정</a></p>
          </section>
        </div>

        <div className="sh-pay">
          {email && shop && <ConfirmEmail label="메일을 받을 주소" email={email} checked={confirmed === email} onChange={(yes) => { setConfirmed(yes ? email : ""); setNotice(""); }} />}
          <label className="sh-agree"><input type="checkbox" checked={agreed} disabled={!shop} onChange={(event) => { setAgreed(event.target.checked); setNotice(""); }} /><span>주문 내용과 환불 안내를 확인했고, 이용약관과 환불 규정에 동의해요. (필수)<En>I’ve checked my order and agree to the terms and refund policy. (Required)</En></span></label>
          <button type="submit" className="sh-btn is-main" disabled={!shop || busy}>{!shop ? "주문 준비 중이에요" : busy ? "주문을 넣는 중" : "주문하고 계좌번호 받기"}</button>
          <p className="sh-status" role="status">{notice}</p>
        </div>
      </form>
    </main>
  );
}
