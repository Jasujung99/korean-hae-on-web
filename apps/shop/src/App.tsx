import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import logo from "@design/logos/logo-olive.svg";
import type { OrderView, PayChannel, PayMode, PortOneRequest, ShopView } from "../shared/api.ts";
import { readBuyer, type Buyer, type BuyerErrors } from "../shared/buyer.ts";
import { money, won, type Product } from "../shared/products.ts";
import { ApiError, checkOrder, createOrder, fileUrl, getShop } from "./api.ts";
import { openPayWindow, type PayResult } from "./pay.ts";

const FakePayWindow = import.meta.env.DEV ? lazy(() => import("./FakePayWindow.tsx")) : null;

const NOTICE: Record<string, string> = {
  offline: "연결이 끊겼어요. 인터넷을 확인하고 다시 눌러 주세요.",
  pay_failed: "패들에서 결제를 준비하지 못했어요. 설정한 값을 확인해 주세요.",
  lookup_failed: "결제를 아직 확인하지 못했어요. 잠시 뒤 다시 확인해 주세요. 새로 결제하지 않아도 돼요.",
};
const noticeOf = (error: unknown, fallback: string) => (error instanceof ApiError && NOTICE[error.code]) || fallback;

function readDone() {
  if (window.location.pathname !== "/done") return null;
  const query = new URLSearchParams(window.location.search);
  return { id: query.get("paymentId") ?? "", message: query.has("code") ? query.get("message") || "결제를 마치지 않았어요." : undefined };
}

export function App() {
  const [shop, setShop] = useState<ShopView | null>(null);
  const [failed, setFailed] = useState(false);
  const [done, setDone] = useState(readDone);
  const [channelId, setChannelId] = useState("");

  useEffect(() => {
    getShop().then(setShop, () => setFailed(true));
    const onPop = () => setDone(readDone());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((path: string) => {
    window.history.pushState(null, "", path);
    window.scrollTo(0, 0);
    setDone(readDone());
  }, []);

  const product = shop?.products[0];
  const channel = shop?.channels.find((item) => item.id === channelId) ?? shop?.channels[0];
  return (
    <div className="sh-page">
      <header className="sh-header">
        <a href="/" aria-label="해온 자료 첫 화면"><img src={logo} alt="해온 haeon" /></a>
        <span className="sh-app">자료</span>
      </header>
      {shop && channel && <TestNote mode={shop.mode} channel={channel} />}
      <main className="sh-main">
        {failed && <Message title="화면을 불러오지 못했어요."><button type="button" className="sh-btn" onClick={() => window.location.reload()}>다시 불러오기</button></Message>}
        {shop && done && <Done key={done.id} id={done.id} message={done.message} onBack={() => go("/")} />}
        {shop && !done && product && channel && <Buy product={product} mode={shop.mode} channels={shop.channels} channel={channel} onChannel={setChannelId} onPaid={(id) => go(`/done?paymentId=${encodeURIComponent(id)}`)} />}
      </main>
    </div>
  );
}

function TestNote({ mode, channel }: { mode: PayMode; channel: PayChannel }) {
  return (
    <p className="sh-note" role="note">
      {channel.kind === "paddle"
        ? "패들 시험용 결제예요. 진짜 카드 번호를 넣지 마세요. 시험용 카드만 쓰고, 돈은 나가지 않아요."
        : mode === "fake"
        ? "테스트 화면이에요. 포트원 키가 없어 가짜 결제창이 열리고, 돈은 나가지 않아요."
        : `테스트 결제예요. 카드에서 실제로 출금되고, 밤 11시~11시 50분에 자동 취소돼요. 간편결제는 자동 취소되지 않으니 고르지 마세요. ${channel.name}에서는 ${channel.blockedCards}를 쓸 수 없어요.`}
    </p>
  );
}

function Message({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <section className="sh-message" aria-live="polite">
      <h1 className="sh-title">{title}</h1>
      {children}
    </section>
  );
}

const FIELDS: ReadonlyArray<{ name: keyof Buyer; label: string; type: string; autoComplete: string; hint?: string }> = [
  { name: "name", label: "이름", type: "text", autoComplete: "name" },
  { name: "email", label: "이메일", type: "email", autoComplete: "email" },
  { name: "phone", label: "휴대폰 번호", type: "tel", autoComplete: "tel" },
];

function Buy({ product, mode, channels, channel, onChannel, onPaid }: { product: Product; mode: PayMode; channels: PayChannel[]; channel: PayChannel; onChannel: (id: string) => void; onPaid: (id: string) => void }) {
  const [buyer, setBuyer] = useState<Buyer>({ name: "", email: "", phone: "" });
  const [errors, setErrors] = useState<BuyerErrors>({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [fakePay, setFakePay] = useState<PortOneRequest | null>(null);

  async function finish(id: string, result: PayResult) {
    if (result.kind === "left") return;
    try {
      // 결제창이 실패라고 해도 서버에 한 번 물어본다. 이미 결제된 것을 다시 결제하게 하지 않으려고.
      const order = await checkOrder(id);
      if (result.message && (order.status === "waiting" || order.status === "failed")) {
        setNotice(`결제되지 않았어요. ${result.message}`);
        setBusy(false);
        return;
      }
    } catch {
      // 결과 화면에서 다시 확인한다.
    }
    onPaid(id);
  }

  const paddle = channel.kind === "paddle";
  const price = paddle ? money(product.usdCents, "USD") : won(product.price);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setNotice("");
    const checked = readBuyer(buyer);
    if (paddle) checked.errors = {};
    setErrors(checked.errors);
    const first = FIELDS.find((field) => checked.errors[field.name]);
    if (first) {
      document.getElementById(`buyer-${first.name}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const { pay } = await createOrder({ productId: product.id, channel: channel.id, ...checked.buyer });
      if (mode === "fake" && pay.kind === "portone") setFakePay(pay);
      else await finish(pay.paymentId, await openPayWindow(pay));
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields);
      setNotice(noticeOf(error, "결제창을 열지 못했어요. 다시 눌러 주세요."));
      setBusy(false);
    }
  }

  return (
    <div className="sh-buy">
      <section className="sh-product">
        <div className="sh-sheet" aria-hidden="true"><span>ㅏ</span><span>ㅓ</span><span>ㅗ</span><span>ㅜ</span><span>ㅡ</span><span>ㅣ</span></div>
        <h1 className="sh-title">{product.name}</h1>
        <p className="sh-summary">{product.summary}</p>
        <p className="sh-format">{product.format}</p>
        <p className="sh-price">{price}</p>
      </section>
      <form className="sh-form" onSubmit={submit} noValidate>
        <h2 className="sh-heading">구매자 정보</h2>
        {paddle && <p>이메일과 나라는 패들 결제창에서 적어요. 세금이 더해질 수 있어요.</p>}
        {!paddle && FIELDS.map((field) => (
          <div className="sh-field" key={field.name}>
            <label htmlFor={`buyer-${field.name}`}>{field.label}</label>
            <input
              id={`buyer-${field.name}`}
              type={field.type}
              autoComplete={field.autoComplete}
              value={buyer[field.name]}
              onChange={(event) => setBuyer({ ...buyer, [field.name]: event.target.value })}
              aria-invalid={Boolean(errors[field.name])}
              aria-describedby={errors[field.name] ? `buyer-${field.name}-error` : undefined}
            />
            {errors[field.name] && <p className="sh-error" id={`buyer-${field.name}-error`}>{errors[field.name]}</p>}
          </div>
        ))}
        {channels.length > 1 && (
          <fieldset className="sh-channels" disabled={busy}>
            <legend>결제사 (테스트용)</legend>
            {channels.map((item) => (
              <label key={item.id}>
                <input type="radio" name="channel" value={item.id} checked={item.id === channel.id} onChange={() => onChannel(item.id)} />
                {item.name}
              </label>
            ))}
          </fieldset>
        )}
        <button type="submit" className="sh-btn is-main" disabled={busy}>{busy ? "결제창을 여는 중" : `${price} 결제하기`}</button>
        <p className="sh-status" role="status">{notice}</p>
      </form>
      {fakePay && FakePayWindow && (
        <Suspense fallback={null}>
          <FakePayWindow pay={fakePay} onClose={(result) => { setFakePay(null); void finish(fakePay.paymentId, result); }} />
        </Suspense>
      )}
    </div>
  );
}

function Done({ id, message, onBack }: { id: string; message?: string; onBack: () => void }) {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [problem, setProblem] = useState("");
  const [checking, setChecking] = useState(true);

  const check = useCallback(async () => {
    setChecking(true);
    setProblem("");
    try {
      let found = await checkOrder(id);
      // 방금 결제한 것이 결제사 기록에 늦게 나올 수 있어 몇 번 더 물어본다.
      for (let count = 0; count < 3 && !message && found.status === "waiting"; count += 1) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        found = await checkOrder(id);
      }
      setOrder(found);
    } catch (error) {
      setProblem(error instanceof ApiError && error.code === "no_order" ? "no_order" : noticeOf(error, "결제를 확인하지 못했어요. 다시 확인해 주세요."));
    } finally {
      setChecking(false);
    }
  }, [id, message]);
  useEffect(() => void check(), [check]);

  const back = <button type="button" className="sh-btn is-quiet" onClick={onBack}>자료로 돌아가기</button>;
  const again = <button type="button" className="sh-btn" onClick={check}>다시 확인하기</button>;
  const number = <p className="sh-number">주문 번호 {id}</p>;

  if (checking) return <Message title="결제를 확인하고 있어요." />;
  if (problem === "no_order") return <Message title="이 브라우저에서 주문을 찾지 못했어요."><p>결제한 기기와 브라우저에서 열어 주세요.</p>{back}</Message>;
  if (problem) return <Message title="결제를 확인하지 못했어요."><p>{problem}</p>{number}{again}</Message>;
  switch (order?.status) {
    case "paid":
      return (
        <Message title="결제가 끝났어요.">
          <p>{order.name} · {money(order.amount, order.currency)}</p>
          <a className="sh-btn is-main" href={fileUrl(id)}>PDF 받기</a>
          {number}
          {back}
        </Message>
      );
    case "mismatch":
      return <Message title="결제 내용이 주문과 달라요."><p>자료를 열지 않았어요. 다시 결제하지 말고 주문 번호를 해온에 알려 주세요.</p>{number}</Message>;
    case "cancelled":
      return <Message title="취소된 결제예요."><p>{order.name} · {money(order.amount, order.currency)}</p>{number}{back}</Message>;
    case "failed":
      return <Message title="결제되지 않았어요."><p>{message ?? "카드를 확인하고 다시 결제해 주세요."}</p>{back}</Message>;
    default:
      return message ? <Message title="결제되지 않았어요."><p>{message}</p>{back}</Message> : <Message title="결제가 아직 끝나지 않았어요."><p>방금 결제했다면 잠시 뒤 다시 확인해 주세요.</p>{number}{again}{back}</Message>;
  }
}
