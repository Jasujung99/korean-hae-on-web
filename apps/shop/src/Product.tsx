// 상품 페이지. 글은 src/content/workbook.json에 있다.
import { useRef, useState } from "react";
import { money, type Currency, type Product as ProductInfo } from "../shared/products.ts";
import handEP from "./assets/hand-EP.svg";
import handGS from "./assets/hand-GS.svg";
import copy from "./content/workbook.json";
import { En, fill, Heading, Rows } from "./ui.tsx";

const images = import.meta.glob<string>("./assets/*.webp", { eager: true, import: "default" });
export const image = (id: string) => images[`./assets/${id}.webp`]!;
const pages = copy.pages.map((page) => ({ ...page, src: image(page.id), label: `${page.no}쪽 ${page.name}` }));
const hands: Record<string, string> = { EP: handEP, GS: handGS };

function Gallery() {
  const [now, setNow] = useState(0);
  const viewer = useRef<HTMLDialogElement>(null);
  const page = pages[now]!;
  const go = (index: number) => setNow((index + pages.length) % pages.length);
  const open = (index: number) => {
    setNow(index);
    viewer.current?.showModal();
    viewer.current?.scrollTo(0, 0);
  };
  const enlarge = <p className="sh-tip">그림을 누르면 크게 볼 수 있어요. <En>Tap a page to enlarge.</En></p>;
  return (
    <>
      <section className="sh-gallery" aria-label="쪽 그림">
        <div className="sh-stage">
          <button type="button" className="sh-sheet" onClick={() => open(now)} aria-label="쪽 그림 크게 보기"><img src={page.src} alt={page.label} width="1000" height="1413" /></button>
          <button type="button" className="sh-arrow is-prev" onClick={() => go(now - 1)} aria-label="앞쪽 보기"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4.5L7 10l5.5 5.5" /></svg></button>
          <button type="button" className="sh-arrow is-next" onClick={() => go(now + 1)} aria-label="다음 쪽 보기"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 4.5L13 10l-5.5 5.5" /></svg></button>
        </div>
        <p className="sh-caption" aria-live="polite"><span>{page.no}쪽 · {page.name}</span><En>{now + 1} / {pages.length}</En></p>
        {enlarge}
        <div className="sh-thumbs">{pages.map((item, index) => <button type="button" key={item.id} onClick={() => go(index)} aria-label={item.label} aria-pressed={index === now}><img src={item.src} alt="" width="1000" height="1413" /></button>)}</div>
      </section>
      <section className="sh-slides" aria-label="쪽 그림" tabIndex={0}>
        <ul>{pages.map((item, index) => (
          <li key={item.id}>
            <button type="button" className="sh-sheet" onClick={() => open(index)} aria-label={`${item.label} 크게 보기`}><img src={item.src} alt={item.label} width="1000" height="1413" /></button>
            <p className="sh-caption"><span>{item.no}쪽 · {item.name}</span><En>{index + 1} / {pages.length}</En></p>
          </li>
        ))}</ul>
        {enlarge}
      </section>
      <dialog ref={viewer} className="sh-viewer" aria-label="쪽 그림 크게 보기">
        <div><strong>{page.no}쪽 · {page.name}</strong><button type="button" className="sh-btn is-quiet" onClick={() => viewer.current?.close()}>닫기</button></div>
        <img src={page.src} alt={page.label} width="1000" height="1413" />
      </dialog>
    </>
  );
}

function Marks({ items, mark }: { items: readonly string[]; mark: "can" | "cant" }) {
  return (
    <ul className={`sh-marks is-${mark}`}>
      {items.map((item) => <li key={item}><svg viewBox="0 0 16 16" aria-hidden="true">{mark === "can" ? <circle cx="8" cy="8" r="5.5" /> : <path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5" />}</svg>{item}</li>)}
    </ul>
  );
}

const rows = (list: string[][]) => list.map(([name, value]) => [name!, fill(value!)] as const);

export function Product({ product, currency }: { product: ProductInfo; /** 접속한 곳을 아직 모르면 null. 다른 가격이 잠깐 보이지 않게 자리만 비워 둔다. */ currency: Currency | null }) {
  const usd = currency === "USD";
  const price = <strong className={currency ? undefined : "is-waiting"}>{money(usd ? product.usdCents : product.price, currency ?? "KRW")}</strong>;
  const buy = usd ? <span>구매하기 · <span lang="en">Buy now</span></span> : "구매하기";
  return (
    <>
      <main className="sh-main sh-product">
        <div className="sh-top">
          <Gallery />
          <div className="sh-buy">
            <div>
              <p className="sh-kind">인쇄해서 쓰는 PDF <En>Printable PDF</En></p>
              <h1>{product.name}</h1>
              <En className="is-name">Hangul Writing Workbook</En>
            </div>
            <div><p className="sh-lead">{copy.lead}</p><p><En>{copy.leadEn}</En></p></div>
            <Rows className="is-facts" rows={rows(copy.facts)} />
            <div>
              <p className="sh-cost">{price} <span>{usd && "세금이 포함된 가격이에요. "}PDF 2개를 함께 받아요.</span></p>
              {usd && <p className="sh-cost-en"><En>Tax included. You get both the A4 and Letter PDFs.</En></p>}
              <a className="sh-btn is-main" href="/checkout">{buy}</a>
            </div>
            <section className="sh-box is-lavender" aria-label="환불 안내">
              <p><strong>결제 전에 확인해 주세요</strong></p>
              {copy.note.map((line) => <p key={line}>{line}</p>)}
              <p><En>{copy.noteEn}</En></p>
              <p className="sh-links"><a href="/refund">환불 규정</a><a href="/terms">이용약관</a></p>
            </section>
          </div>
        </div>

        <section>
          <Heading ko="상품 정보" en="Product details" />
          <div className="sh-two is-tables">{copy.info.map((list, index) => <Rows key={index} rows={rows(list)} />)}</div>
        </section>

        <section>
          <Heading ko="성격이 다른 두 서체로 함께 써요" en="Practice in two contrasting styles" />
          <div className="sh-two is-styles">{copy.styles.map((style) => (
            <div className={`sh-style is-${style.id}`} key={style.id}>
              <img src={hands[style.id]} alt={`${style.ko}로 쓴 한글`} width="492" height="240" />
              <h3>{style.ko} <En>{style.en}</En></h3>
              <p className="sh-serif">{style.text}</p>
              <p><En>{style.textEn}</En></p>
            </div>
          ))}</div>
        </section>

        <section>
          <Heading ko="낱자에서 문장까지" en="From letters to sentences" />
          <ol className="sh-parts">{copy.parts.map((part, index) => (
            <li key={part.id}>
              <img src={image(part.id)} alt={part.alt} />
              <h3><span className="sh-no">0{index + 1}</span>{part.ko} <En>{part.en}</En><span className="sh-pages">{part.pages}</span></h3>
              <p>{part.text}</p>
            </li>
          ))}</ol>
        </section>

        <section>
          <Heading ko="사기 전에 알아 두세요" en="Before you buy" />
          <ul className="sh-two is-check">{copy.check.map((item) => <li key={item.title}><h3>{item.title}</h3><p>{item.text}</p><p><En>{item.en}</En></p></li>)}</ul>
        </section>

        <div className="sh-two is-rules">
          <section>
            <Heading ko="환불 규정" en="Refunds" />
            <table className="sh-rows is-refund">
              <thead><tr><th scope="col">언제</th><th scope="col">환불</th></tr></thead>
              <tbody>{copy.refund.map((item) => <tr key={item.when}><th scope="row">{item.when}<En>{item.whenEn}</En></th><td>{item.what}<En>{item.whatEn}</En></td></tr>)}</tbody>
            </table>
            <p>{fill(copy.refundNote)}</p>
            <a className="sh-more" href="/refund">환불 규정 전체 보기</a>
          </section>
          <section>
            <Heading ko="이용 범위" en="Permitted use" />
            <div className="sh-use">
              <h3>할 수 있어요</h3><Marks items={copy.can} mark="can" />
              <h3>할 수 없어요</h3><Marks items={copy.cant} mark="cant" />
              <p><En>{copy.useEn}</En></p>
            </div>
            <a className="sh-more" href="/terms">이용약관 전체 보기</a>
          </section>
        </div>

        <section className="sh-close" aria-label="구매하기">
          <svg viewBox="0 0 420 300" aria-hidden="true"><path d="M206 300C232 196 300 82 420 6V84C334 132 262 206 206 300Z" /></svg>
          <p className="sh-made">{copy.made}</p>
          <p lang="en">{copy.madeEn}</p>
          <div>{price}<a className="sh-btn is-main" href="/checkout">{buy}</a></div>
        </section>
      </main>
      <div className="sh-bar"><p><span>{product.name}</span>{price}</p><a className="sh-btn" href="/checkout">{buy}</a></div>
    </>
  );
}
