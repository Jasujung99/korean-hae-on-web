import { useCallback, useEffect, useState } from "react";
import type { ShopView } from "../shared/api.ts";
import { products } from "../shared/products.ts";
import { getShop } from "./api.ts";
import { Checkout } from "./Checkout.tsx";
import { Doc, docs, type DocPath } from "./Doc.tsx";
import { Done, LinkFiles, Message } from "./Done.tsx";
import { CheckoutEn } from "./en/Checkout.tsx";
import { DoneEn, LinkFilesEn } from "./en/Done.tsx";
import { OrderEn } from "./en/Order.tsx";
import { FooterEn } from "./en/parts.tsx";
import { ProductEn } from "./en/Product.tsx";
import { Order } from "./Order.tsx";
import { Product } from "./Product.tsx";
import { En, Footer, Header, isOpen } from "./ui.tsx";

const product = products[0]!;
const pathNow = () => window.location.pathname.replace(/\/+$/, "") || "/";
const TITLES: Record<string, { ko: string; en: string }> = {
  "/": { ko: product.name, en: "Hangul Writing Workbook" },
  "/order": { ko: "주문하기", en: "Checkout" },
  "/checkout": { ko: "주문하기", en: "Checkout" },
  "/done": { ko: "파일 받기", en: "Your files" },
  ...docs,
};

/** 주소가 말과 결제를 함께 정한다. "/en…"은 영어·달러, 나머지는 한국어·원.
 * 상품 페이지는 /order(계좌이체, 영어는 페이팔)로 간다. /checkout(카드, 영어는 패들)은 링크 없이 남겨 둔다. */
export function App() {
  const [address, setAddress] = useState(pathNow);
  const [shop, setShop] = useState<ShopView | null>(null);
  const [failed, setFailed] = useState(false);
  const english = address === "/en" || address.startsWith("/en/");
  const path = english ? address.slice(3) || "/" : address;
  /** 주문 확인 메일의 링크(/files/…) */
  const token = isOpen ? path.match(/^\/files\/([\w-]+)$/)?.[1] : undefined;
  const titles = TITLES[token ? "/done" : path];

  useEffect(() => {
    if (isOpen) getShop().then(setShop, () => setFailed(true));
    const onPop = () => setAddress(pathNow());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    document.documentElement.lang = english ? "en" : "ko";
    document.title = english ? `${titles?.en ?? "Page not found"} · haeon` : `${titles?.ko ?? "없는 주소"} · 해온`;
  }, [english, titles]);

  const onPaid = useCallback((id: string) => {
    const done = english ? "/en/done" : "/done";
    window.history.pushState(null, "", `${done}?paymentId=${encodeURIComponent(id)}`);
    window.scrollTo(0, 0);
    setAddress(done);
  }, [english]);

  function screen() {
    if (path === "/") return english ? <ProductEn product={product} /> : <Product product={product} />;
    if (path in docs) return <Doc path={path as DocPath} english={english} />;
    if (path === "/order") return english ? <OrderEn product={product} /> : <Order product={product} />;
    if (path === "/checkout") {
      if (failed) return <Message title={english ? "This page didn’t load." : "화면을 불러오지 못했어요."}><button type="button" className="sh-btn" onClick={() => window.location.reload()}>{english ? "Reload" : "다시 불러오기"}</button></Message>;
      if (isOpen && !shop) return <Message title={english ? "Loading." : "불러오고 있어요."} />;
      return english ? <CheckoutEn product={product} shop={shop} onPaid={onPaid} /> : <Checkout product={product} shop={shop} onPaid={onPaid} />;
    }
    if (token) return english ? <LinkFilesEn token={token} /> : <LinkFiles token={token} />;
    if (path === "/done" && isOpen) {
      const query = new URLSearchParams(window.location.search);
      const id = query.get("paymentId") ?? "";
      const message = query.has("code") ? query.get("message") || (english ? "The payment wasn’t completed." : "결제를 마치지 않았어요.") : undefined;
      return english ? <DoneEn id={id} message={message} /> : <Done id={id} message={message} />;
    }
    return <Message title={english ? "Page not found." : "없는 주소예요."}><a className="sh-btn is-quiet" href={english ? "/en" : "/"}>{english ? "Back to the workbook" : "상품으로 돌아가기"}</a></Message>;
  }

  return (
    <div className={`sh-page${english ? " is-en" : ""}`}>
      <Header path={token || path in TITLES ? path : "/"} english={english} />
      {(path === "/order" || (!isOpen && (path === "/" || path === "/checkout"))) && <p className="sh-note" role="note"><span>{english ? "Coming soon. Orders aren’t open yet." : <>판매를 준비하고 있어요. 아직 주문할 수 없어요. <En>Coming soon. Orders aren’t open yet.</En></>}</span></p>}
      {shop && path === "/checkout" && <TestNote shop={shop} english={english} />}
      {screen()}
      {english ? <FooterEn /> : <Footer />}
    </div>
  );
}

const TestNote = ({ shop, english }: { shop: ShopView; english: boolean }) => (
  <p className="sh-note" role="note"><span lang="ko">{english
    ? "테스트 결제예요. 패들 결제창에는 시험용 카드만 쓰고, PayPal에는 로그인하지 마세요."
    : shop.channels.some((item) => item.kind === "nicepay")
      ? "테스트 결제예요. 나이스페이 포스타트의 시험용 상점이라 돈이 나가지 않아요."
      : shop.mode === "fake"
      ? "포트원 키가 없어 가짜 결제창이 열리고, 돈은 나가지 않아요."
      : "테스트 결제예요. 카드에서 실제로 출금되고, 밤 11시~11시 50분에 자동 취소돼요. 간편결제는 자동 취소되지 않으니 고르지 마세요. KG이니시스는 KB국민·카카오뱅크, 나이스정보통신은 KB국민·NH농협 카드를 쓸 수 없어요."}</span></p>
);
