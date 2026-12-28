import { useCallback, useEffect, useState } from "react";
import { firstChannel, type PayMode, type Place, type ShopView } from "../shared/api.ts";
import { products } from "../shared/products.ts";
import { getShop } from "./api.ts";
import { Checkout } from "./Checkout.tsx";
import { Doc, docs, type DocPath } from "./Doc.tsx";
import { Done, Message } from "./Done.tsx";
import { Product } from "./Product.tsx";
import { En, Footer, Header, isOpen } from "./ui.tsx";

const product = products[0]!;
const pathNow = () => window.location.pathname.replace(/\/+$/, "") || "/";
const TITLES: Record<string, string> = { "/": product.name, "/checkout": "주문하기", "/done": "파일 받기" };

export function App() {
  const [path, setPath] = useState(pathNow);
  const [shop, setShop] = useState<ShopView | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (isOpen) getShop().then(setShop, () => setFailed(true));
    const onPop = () => setPath(pathNow());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    document.title = `${docs[path as DocPath]?.ko ?? TITLES[path] ?? "없는 주소"} · 해온`;
  }, [path]);

  const onPaid = useCallback((id: string) => {
    window.history.pushState(null, "", `/done?paymentId=${encodeURIComponent(id)}`);
    window.scrollTo(0, 0);
    setPath("/done");
  }, []);

  // 결제를 열지 않은 배포본은 서버가 없어 나라를 알 수 없다. 그때는 원화로 둔다.
  const kind = !isOpen ? "portone" : shop ? firstChannel(shop)?.kind : failed ? "paddle" : null;
  const currency = kind ? (kind === "paddle" ? "USD" : "KRW") : null;

  function screen() {
    if (path === "/") return <Product product={product} currency={currency} />;
    if (path in docs) return <Doc path={path as DocPath} />;
    if (path === "/checkout") {
      if (failed) return <Message title="화면을 불러오지 못했어요."><button type="button" className="sh-btn" onClick={() => window.location.reload()}>다시 불러오기</button></Message>;
      return isOpen && !shop ? <Message title="불러오고 있어요." /> : <Checkout product={product} shop={shop} onPaid={onPaid} />;
    }
    if (path === "/done" && isOpen) {
      const query = new URLSearchParams(window.location.search);
      return <Done id={query.get("paymentId") ?? ""} message={query.has("code") ? query.get("message") || "결제를 마치지 않았어요." : undefined} />;
    }
    return <Message title="없는 주소예요."><a className="sh-btn is-quiet" href="/">상품으로 돌아가기</a></Message>;
  }

  return (
    <div className="sh-page">
      <Header />
      {!isOpen && (path === "/" || path === "/checkout") && <p className="sh-note" role="note"><span>판매를 준비하고 있어요. 아직 결제할 수 없어요. <En>Coming soon. Orders aren’t open yet.</En></span></p>}
      {import.meta.env.DEV && shop && (path === "/" || path === "/checkout") && <DevPlace place={shop.place} />}
      {shop && path === "/checkout" && <TestNote mode={shop.mode} />}
      {screen()}
      <Footer />
    </div>
  );
}

/** 내 컴퓨터에서만 나온다. 접속한 나라를 바꿔 본다. */
const DevPlace = ({ place }: { place: Place }) => (
  <nav className="sh-note is-place" aria-label="접속한 나라 바꿔 보기 (테스트용)">
    <span>접속한 나라 (테스트용)</span>
    <a href="/api/dev/country?to=KR" aria-current={place === "korea" || undefined}>한국</a>
    <a href="/api/dev/country?to=US" aria-current={place === "abroad" || undefined}>해외</a>
  </nav>
);

const TestNote = ({ mode }: { mode: PayMode }) => (
  <p className="sh-note" role="note"><span>{mode === "fake"
    ? "테스트 화면이에요. 포트원 키가 없어 가짜 결제창이 열리고, 돈은 나가지 않아요."
    : "테스트 결제예요. 카드에서 실제로 출금되고, 밤 11시~11시 50분에 자동 취소돼요. 간편결제는 자동 취소되지 않으니 고르지 마세요. KG이니시스는 KB국민·카카오뱅크, 나이스는 KB국민·NH농협 카드를 쓸 수 없어요. 해외 결제창에는 시험용 카드만 쓰고, PayPal에는 로그인하지 마세요."}</span></p>
);
