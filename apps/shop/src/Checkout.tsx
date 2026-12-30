// 주문하기. 결제를 열지 않은 배포본에서는 칸과 버튼을 막아 두고 서버를 부르지 않는다.
import { lazy, Suspense, useState, type FormEvent } from "react";
import type { PortOneRequest, ShopView } from "../shared/api.ts";
import { readBuyer, suggestEmail, type Buyer, type BuyerErrors } from "../shared/buyer.ts";
import { won, type Product } from "../shared/products.ts";
import { ApiError, createOrder, noticeOf } from "./api.ts";
import copy from "./content/workbook.json";
import { openPayWindow, unpaidReason, type PayResult } from "./pay.ts";
import { image } from "./Product.tsx";
import { En, Small, Title } from "./ui.tsx";

const FakePayWindow = import.meta.env.DEV ? lazy(() => import("./FakePayWindow.tsx")) : null;

const FIELDS: ReadonlyArray<{ name: keyof Buyer; label: string; en: string; type: string; autoComplete: string; hint?: string }> = [
  { name: "name", label: "이름", en: "Name", type: "text", autoComplete: "name" },
  { name: "email", label: "이메일", en: "Email", type: "email", autoComplete: "email", hint: "주문 내용과 파일을 다시 받는 링크를 이 주소로 보내요." },
];

export function Checkout({ product, shop, onPaid }: { product: Product; /** 없으면 아직 결제를 받지 않는다 */ shop: ShopView | null; onPaid: (id: string) => void }) {
  const [buyer, setBuyer] = useState<Buyer>({ name: "", email: "" });
  const [errors, setErrors] = useState<BuyerErrors>({});
  const [notice, setNotice] = useState("");
  const [agreed, setAgreed] = useState(false);
  /** '이 주소가 맞아요'에 표시한 주소. 주소를 고치면 표시가 풀린다. */
  const [confirmed, setConfirmed] = useState("");
  const [busy, setBusy] = useState(false);
  const [channelId, setChannelId] = useState("");
  const [fakePay, setFakePay] = useState<PortOneRequest | null>(null);
  // 결제사가 여럿이면(시험할 때) 고른다.
  const channels = shop?.channels.filter((item) => item.kind !== "paddle") ?? [];
  const channel = channels.find((item) => item.id === channelId) ?? channels[0];
  // 접속한 나라와 가진 카드가 다를 수 있어서 영어(달러) 주문으로 가는 링크를 둔다.
  const typed = readBuyer(buyer);
  const email = typed.errors.email ? "" : typed.buyer.email;
  const meant = suggestEmail(email);
  const abroad = shop?.channels.some((item) => item.kind === "paddle");

  function choose(id: string) {
    setChannelId(id);
    setErrors({});
    setNotice("");
  }

  async function finish(id: string, result: PayResult) {
    if (result.kind === "left") return;
    const reason = await unpaidReason(id, result);
    if (reason === null) return onPaid(id);
    setNotice(`결제되지 않았어요. ${reason}`);
    setBusy(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !shop || !channel) return;
    setNotice("");
    const checked = readBuyer(buyer);
    setErrors(checked.errors);
    const first = FIELDS.find((field) => checked.errors[field.name]);
    if (first) {
      document.getElementById(`buyer-${first.name}`)?.focus();
      return;
    }
    if (confirmed !== email) {
      setNotice("주문 메일을 받을 주소가 맞는지 확인하고 표시해 주세요.");
      document.getElementById("confirm-email")?.focus();
      return;
    }
    if (!agreed) {
      setNotice("확인란에 표시하면 결제할 수 있어요.");
      return;
    }
    setBusy(true);
    try {
      const { pay } = await createOrder({ productId: product.id, channel: channel.id, ...checked.buyer });
      if (shop.mode === "fake" && pay.kind === "portone") setFakePay(pay);
      else await finish(pay.paymentId, await openPayWindow(pay));
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setNotice(noticeOf(error, "결제창을 열지 못했어요. 다시 눌러 주세요."));
      setBusy(false);
    }
  }

  return (
    <main className="sh-main">
      <Title ko="주문하기" en="Checkout" />
      <form className="sh-order" onSubmit={submit} noValidate>
        <section className="sh-box is-sage sh-summary">
          <Small ko="주문 내용" en="Your order" />
          <div className="sh-item">
            <img src={image("p01")} alt={`${product.name} 표지`} width="1000" height="1413" />
            <p><strong>{product.name}</strong><En>Hangul Writing Workbook</En><span>A4와 Letter PDF, 각 33쪽</span></p>
          </div>
          <p className="sh-total"><span>결제할 금액 <En>Total</En></span><strong>{won(product.price)}</strong></p>
        </section>

        <div className="sh-details">
          <section>
            <Small ko="결제 방법" en="Payment" />
            <p>한국에서 발급한 신용카드와 체크카드로 결제할 수 있어요. 결제하기를 누르면 결제창이 열려요. 카드 번호는 해온에 저장되지 않아요.</p>
            {abroad && <a className="sh-switch" href="/en/checkout"><b>해외 카드나 PayPal로 결제하기</b> <En>Pay with an international card or PayPal</En></a>}
            {channels.length > 1 && (
              <fieldset className="sh-channels" disabled={busy}>
                <legend>결제사 (테스트용)</legend>
                {channels.map((item) => (
                  <label key={item.id}>
                    <input type="radio" name="channel" value={item.id} checked={item.id === channel?.id} onChange={() => choose(item.id)} />
                    {item.name}
                  </label>
                ))}
              </fieldset>
            )}
          </section>
          <section>
            <Small ko="구매자 정보" en="Your details" />
            <fieldset className="sh-fields" disabled={!shop}>
              {FIELDS.map((field) => (
                <div className={`sh-field is-${field.name}`} key={field.name}>
                  <label htmlFor={`buyer-${field.name}`}>{field.label} <En>{field.en}</En></label>
                  <input
                    id={`buyer-${field.name}`}
                    type={field.type}
                    autoComplete={field.autoComplete}
                    value={buyer[field.name]}
                    onChange={(event) => setBuyer({ ...buyer, [field.name]: event.target.value })}
                    aria-invalid={Boolean(errors[field.name])}
                    aria-describedby={[errors[field.name] && `buyer-${field.name}-error`, field.hint && `buyer-${field.name}-hint`].filter(Boolean).join(" ") || undefined}
                  />
                  {errors[field.name] && <p className="sh-error" id={`buyer-${field.name}-error`}>{errors[field.name]}</p>}
                  {field.name === "email" && meant && <p className="sh-meant" role="status">혹시 <button type="button" onClick={() => setBuyer({ ...buyer, email: meant })}>{meant}</button> 아닌가요?</p>}
                  {field.hint && <p className="sh-tip" id={`buyer-${field.name}-hint`}>{field.hint}</p>}
                </div>
              ))}
            </fieldset>
            <p className="sh-fine">이 정보는 결제와 주문 확인, 문의 답변에만 써요. 만 14세 미만은 보호자가 주문해 주세요. <a href="/privacy">개인정보처리방침</a></p>
          </section>
          <section className="sh-box is-lavender">
            <Small ko="결제 전에 확인해 주세요" en="Before you pay" />
            <ul className="sh-dots">
              <li>파일을 받기 전에는 결제한 날부터 7일 안에 전액 환불돼요.</li>
              <li>A4와 Letter 중 하나라도 받기 시작하면 단순 변심으로는 환불되지 않아요.</li>
              <li>파일에 문제가 있거나 설명과 다르면 받은 뒤에도 환불돼요.</li>
              <li>미성년자가 법정대리인의 동의 없이 결제하면 본인이나 법정대리인이 주문을 취소할 수 있어요.</li>
            </ul>
            <p><En>{copy.noteEn}</En></p>
            <p className="sh-links"><a href="/terms">이용약관</a><a href="/refund">환불 규정</a></p>
          </section>
        </div>

        <div className="sh-pay">
          {email && shop && (
            <div className="sh-mailto">
              <p>주문 메일을 받을 주소 <En>Your order email goes to</En></p>
              <strong>{email}</strong>
              <label className="sh-agree"><input id="confirm-email" type="checkbox" checked={confirmed === email} onChange={(event) => { setConfirmed(event.target.checked ? email : ""); setNotice(""); }} /><span>이 주소가 맞아요. (필수)<En>This address is correct. (Required)</En></span></label>
            </div>
          )}
          <label className="sh-agree"><input type="checkbox" checked={agreed} disabled={!shop} onChange={(event) => { setAgreed(event.target.checked); setNotice(""); }} /><span>주문 내용과 환불 안내를 확인했고, 이용약관과 환불 규정에 동의해요. (필수)<En>I’ve checked my order and agree to the terms and refund policy. (Required)</En></span></label>
          <button type="submit" className="sh-btn is-main" disabled={busy || !shop}>{!shop ? "결제 준비 중이에요" : busy ? "결제창을 여는 중" : `${won(product.price)} 결제하기`}</button>
          <p className="sh-status" role="status">{notice}</p>
        </div>
      </form>
      {fakePay && FakePayWindow && (
        <Suspense fallback={null}>
          <FakePayWindow pay={fakePay} onClose={(result) => { setFakePay(null); void finish(fakePay.paymentId, result); }} />
        </Suspense>
      )}
    </main>
  );
}
