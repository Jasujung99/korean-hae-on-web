import { useCallback, useEffect, useState } from "react";
import type { PayChannel, ShopView } from "../shared/api.ts";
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
import { Guide } from "./Guide.tsx";
import { Order } from "./Order.tsx";
import { Owner } from "./Owner.tsx";
import { Product } from "./Product.tsx";
import { En, Footer, Header } from "./ui.tsx";

const product = products[0]!;
const pathNow = () => window.location.pathname.replace(/\/+$/, "") || "/";
/** en이 없으면 한국어에만 있는 화면 */
const TITLES: Record<string, { ko: string; en?: string }> = {
  "/": { ko: product.name, en: product.nameEn },
  "/order": { ko: "주문하기", en: "Checkout" },
  "/order/guide": { ko: "입금 안내" },
  "/checkout": { ko: "주문하기", en: "Checkout" },
  "/done": { ko: "파일 받기", en: "Your files" },
  ...docs,
};
/** 그 주소에서 받는 결제. 서버가 하나도 열지 않았으면 칸과 단추를 막아 둔다. */
const KINDS: Record<string, ReadonlyArray<PayChannel["kind"]>> = {
  "/": ["bank"], "/order": ["bank"], "/checkout": ["portone", "nicepay"],
  "/en": ["paypal"], "/en/order": ["paypal"], "/en/checkout": ["paddle"],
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
  const token = path.match(/^\/files\/([\w-]+)$/)?.[1];
  /** 새 주문 알림의 링크(/owner/…). 원장님만 쓴다. */
  const owner = address.match(/^\/owner\/([\w-]+)$/)?.[1];
  const titles = owner ? { ko: "주문 확인" } : TITLES[token ? "/done" : path];
  const kinds = KINDS[address];
  const open = shop?.channels.some((item) => kinds?.includes(item.kind)) ? shop : null;

  useEffect(() => {
    const onPop = () => setAddress(pathNow());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    if (kinds && !shop) getShop().then(setShop, () => setFailed(true));
  }, [kinds, shop]);
  useEffect(() => {
    document.documentElement.lang = english ? "en" : "ko";
    document.title = english ? `${titles?.en ?? "Page not found"} · haeon` : `${titles?.ko ?? "없는 주소"} · 해온`;
  }, [english, titles]);

  const go = useCallback((to: string, replace = false) => {
    window.history[replace ? "replaceState" : "pushState"](null, "", to);
    window.scrollTo(0, 0);
    setAddress(pathNow());
  }, []);
  const onPaid = useCallback((id: string) => go(`${english ? "/en" : ""}/done?paymentId=${encodeURIComponent(id)}`), [english, go]);
  const onDeposit = useCallback((id: string) => go(`/done?paymentId=${encodeURIComponent(id)}`, true), [go]);

  function screen() {
    if (path === "/") return english ? <ProductEn product={product} /> : <Product product={product} />;
    if (path in docs) return <Doc path={path as DocPath} english={english} />;
    if (kinds) {
      if (failed) return <Message title={english ? "This page didn’t load." : "화면을 불러오지 못했어요."}><button type="button" className="sh-btn" onClick={() => window.location.reload()}>{english ? "Reload" : "다시 불러오기"}</button></Message>;
      if (!shop) return <Message title={english ? "Loading." : "불러오고 있어요."} />;
      if (path === "/order") return english ? <OrderEn product={product} shop={open} onPaid={onPaid} /> : <Order product={product} shop={open} onOrdered={(id) => go(`/order/guide?order=${encodeURIComponent(id)}`)} />;
      return english ? <CheckoutEn product={product} shop={open} onPaid={onPaid} /> : <Checkout product={product} shop={open} onPaid={onPaid} />;
    }
    if (token) return english ? <LinkFilesEn token={token} /> : <LinkFiles token={token} />;
    const query = new URLSearchParams(window.location.search);
    if (path === "/order/guide" && !english) return <Guide id={query.get("order") ?? ""} onPaid={onDeposit} />;
    if (path === "/done") {
      const id = query.get("paymentId") ?? "";
      const message = query.has("code") ? query.get("message") || (english ? "The payment wasn’t completed." : "결제를 마치지 않았어요.") : undefined;
      return english ? <DoneEn id={id} message={message} /> : <Done id={id} message={message} />;
    }
    return <Message title={english ? "Page not found." : "없는 주소예요."}><a className="sh-btn is-quiet" href={english ? "/en" : "/"}>{english ? "Back to the workbook" : "상품으로 돌아가기"}</a></Message>;
  }

  if (owner) return <Owner token={owner} />;
  return (
    <div className={`sh-page${english ? " is-en" : ""}`}>
      <Header path={token || TITLES[path]?.en ? path : "/"} english={english} />
      {kinds && shop && !open && <p className="sh-note" role="note"><span>{english ? "Coming soon. Orders aren’t open yet." : <>판매를 준비하고 있어요. 아직 주문할 수 없어요. <En>Coming soon. Orders aren’t open yet.</En></>}</span></p>}
      {path !== "/" && open && open.mode !== "live" && <TestNote shop={open} path={address} />}
      {screen()}
      {english ? <FooterEn /> : <Footer />}
    </div>
  );
}

const TEST: Record<string, string> = {
  "/order": "시험용 주문이에요. 실제 주문이 아니니 돈을 보내지 마세요.",
  "/en/order": "테스트 결제예요. 페이팔 시험용 계정과 시험용 카드만 쓰세요. 돈은 나가지 않아요.",
  "/en/checkout": "테스트 결제예요. 패들 결제창에는 시험용 카드만 쓰고, PayPal에는 로그인하지 마세요.",
};
const TestNote = ({ shop, path }: { shop: ShopView; path: string }) => (
  <p className="sh-note" role="note"><span lang="ko">{TEST[path] ?? (
    shop.channels.some((item) => item.kind === "nicepay")
      ? "테스트 결제예요. 나이스페이 포스타트의 시험용 상점이라 돈이 나가지 않아요."
      : shop.mode === "fake"
      ? "포트원 키가 없어 가짜 결제창이 열리고, 돈은 나가지 않아요."
      : "테스트 결제예요. 카드에서 실제로 출금되고, 밤 11시~11시 50분에 자동 취소돼요. 간편결제는 자동 취소되지 않으니 고르지 마세요. KG이니시스는 KB국민·카카오뱅크, 나이스정보통신은 KB국민·NH농협 카드를 쓸 수 없어요.")}</span></p>
);
