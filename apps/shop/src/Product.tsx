// 상품 페이지. 글은 src/content/workbook.json에 있다.
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { money, type Currency, type Product as ProductInfo } from "../shared/products.ts";
import handStraight from "./assets/hand-EP.svg";
import handFlowing from "./assets/hand-GS.svg";
import copy from "./content/workbook.json";
import { En, fill, Heading } from "./ui.tsx";

const images = import.meta.glob<string>("./assets/*.webp", { eager: true, import: "default" });
export const image = (id: string) => images[`./assets/${id}.webp`]!;
const pages = copy.pages.map((page) => ({ ...page, src: image(page.id), label: `${page.no}쪽 ${page.name}` }));
const hands: Record<string, string> = { straight: handStraight, flowing: handFlowing };

const Arrow = ({ back = false }: { back?: boolean }) => <svg className="sh-chevron" viewBox="0 0 20 20" aria-hidden="true"><path d={back ? "M12.5 4.5L7 10l5.5 5.5" : "M7.5 4.5L13 10l-5.5 5.5"} /></svg>;

function Gallery() {
  const [now, setNow] = useState(0);
  const viewer = useRef<HTMLDialogElement>(null);
  const page = pages[now]!;
  const go = (index: number) => {
    setNow((index + pages.length) % pages.length);
    viewer.current?.scrollTo(0, 0);
  };
  const open = (index: number) => {
    viewer.current?.showModal();
    go(index);
  };
  // 창이 좁아 그림이 옆으로 넘치면 화살표 키는 가로로 움직이는 데 쓴다.
  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
    const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (step && event.currentTarget.scrollWidth <= event.currentTarget.clientWidth) go(now + step);
  };
  const enlarge = <p className="sh-tip">그림을 누르면 크게 볼 수 있어요. <En>Tap a page to enlarge.</En></p>;
  return (
    <>
      <section className="sh-gallery" aria-label="쪽 그림">
        <div className="sh-stage">
          <button type="button" className="sh-sheet" onClick={() => open(now)} aria-label="쪽 그림 크게 보기"><img src={page.src} alt={page.label} width="1000" height="1413" /></button>
          <button type="button" className="sh-arrow is-prev" onClick={() => go(now - 1)} aria-label="앞쪽 보기"><Arrow back /></button>
          <button type="button" className="sh-arrow is-next" onClick={() => go(now + 1)} aria-label="다음 쪽 보기"><Arrow /></button>
        </div>
        <p className="sh-caption" aria-live="polite"><span>{page.no}쪽 · {page.name} <En>{page.en}</En></span><En>{now + 1} / {pages.length}</En></p>
        {enlarge}
        <div className="sh-thumbs">{pages.map((item, index) => <button type="button" key={item.id} onClick={() => go(index)} aria-label={item.label} aria-pressed={index === now}><img src={item.src} alt="" width="1000" height="1413" /><span>{item.tab}</span></button>)}</div>
      </section>
      <section className="sh-slides" aria-label="쪽 그림" tabIndex={0}>
        <ul>{pages.map((item, index) => (
          <li key={item.id}>
            <button type="button" className="sh-sheet" onClick={() => open(index)} aria-label={`${item.label} 크게 보기`}><img src={item.src} alt={item.label} width="1000" height="1413" /></button>
            <p>{item.no}쪽 · {item.name} <En>{item.en}</En></p>
          </li>
        ))}</ul>
      </section>
      <dialog ref={viewer} className="sh-viewer" aria-label="쪽 그림 크게 보기" onKeyDown={onKeyDown}>
        <div>
          <button type="button" className="sh-arrow" onClick={() => go(now - 1)} aria-label="앞 그림 보기"><Arrow back /></button>
          <p aria-live="polite"><strong>{page.no}쪽 · {page.name}</strong><span>미리보기 {now + 1}/{pages.length}</span></p>
          <button type="button" className="sh-arrow" onClick={() => go(now + 1)} aria-label="다음 그림 보기"><Arrow /></button>
          <button type="button" className="sh-btn is-quiet" onClick={() => viewer.current?.close()}>닫기</button>
        </div>
        <img src={page.src} alt={page.label} width="1000" height="1413" />
      </dialog>
    </>
  );
}

/** 상품 정보 한 줄. 꼭 알려야 하는 내용은 늘 보이고, 누르면 나머지가 펼쳐진다. */
function Fact({ item, children }: { item: { name: string; main: string; more?: string[]; en?: string }; children?: ReactNode }) {
  const head = <><b>{item.name}</b><span>{fill(item.main)}</span></>;
  if (!item.more && !children) return <div className="sh-fact"><div>{head}</div></div>;
  return (
    <details className="sh-fact">
      <summary>{head}<Arrow /></summary>
      <div>
        {item.more?.map((line) => <p key={line}>{line}</p>)}
        {item.en && <p><En>{item.en}</En></p>}
        {children}
      </div>
    </details>
  );
}

export function Product({ product, currency }: { product: ProductInfo; /** 접속한 곳을 아직 모르면 null. 다른 가격이 잠깐 보이지 않게 자리만 비워 둔다. */ currency: Currency | null }) {
  const usd = currency === "USD";
  const price = <strong className={currency ? undefined : "is-waiting"}>{money(usd ? product.usdCents : product.price, currency ?? "KRW")}</strong>;
  const buy = usd ? <span>구매하기 · <span lang="en">Buy now</span></span> : "구매하기";
  const { styles, sounds, path, maker } = copy;
  return (
    <>
      <main className="sh-main sh-product">
        <div className="sh-top">
          <Gallery />
          <div className="sh-buy">
            <div>
              <p className="sh-tag">{copy.tag} <En>{copy.tagEn}</En></p>
              <h1>{product.name}</h1>
              <En className="is-name">Hangul Writing Workbook</En>
            </div>
            <div className="sh-pitch">
              <p className="sh-big">{copy.big}</p>
              <p className="sh-lead">{copy.lead}</p>
              <p><En>{copy.bigEn} {copy.leadEn}</En></p>
            </div>
            <div className="sh-who"><ul>{copy.who.map((item) => <li key={item}>{item}</li>)}</ul><p><En>{copy.whoEn}</En></p></div>
            <div>
              <p className="sh-cost">{price} <span>{usd && "세금이 포함된 가격이에요. "}PDF 2개를 함께 받아요.</span></p>
              {usd && <p className="sh-cost-en"><En>Tax included. You get both the A4 and Letter PDFs.</En></p>}
              <a className="sh-btn is-main" href="/checkout">{buy}</a>
              <p className="sh-stop">{copy.stop} <a href="/refund">환불 규정</a></p>
              <p><En>{copy.stopEn}</En></p>
            </div>
          </div>
        </div>

        <section>
          <Heading ko={styles.ko} en={styles.en} />
          <div className="sh-intro"><p className="sh-lead">{styles.text}</p><p><En>{styles.textEn}</En></p></div>
          <div className="sh-two is-styles">{styles.list.map((style) => (
            <div className={`sh-style is-${style.id}`} key={style.id}>
              <img src={hands[style.id]} alt={style.hand} width="492" height="240" />
              <h3>{style.ko} <En>{style.en}</En></h3>
              <p>{style.text}</p>
              <p><En>{style.textEn}</En></p>
              <div className="sh-paper">
                <img src={image(`strokes-${style.id}`)} alt={style.alt} width="1200" height="381" loading="lazy" />
                <ul>{style.strokes.map(([letter, how]) => <li key={letter}><b>{letter}</b> {how}</li>)}</ul>
                <img src={image(`word-${style.id}`)} alt={style.word} width="640" height="168" loading="lazy" />
              </div>
            </div>
          ))}</div>
          <p className="sh-tip">{styles.note}</p>
        </section>

        <section className="sh-split">
          <div>
            <Heading ko={sounds.ko} en={sounds.en} />
            <p className="sh-lead">{sounds.text}</p>
            <p><En>{sounds.textEn}</En></p>
            <ul className="sh-pairs">{sounds.pairs.map(([word, sound, meaning]) => <li key={word}><b>{word}</b><span>[{sound}]</span><En>{meaning}</En></li>)}</ul>
            <p>{sounds.less}</p>
            <p><En>{sounds.lessEn}</En></p>
          </div>
          <figure><img src={image("sound")} alt={sounds.alt} width="900" height="900" loading="lazy" /><figcaption>{sounds.from}</figcaption></figure>
        </section>

        <section>
          <Heading ko={path.ko} en={path.en} />
          <div className="sh-intro"><p className="sh-lead">{path.text}</p><p><En>{path.textEn}</En></p></div>
          <ol className="sh-parts">{copy.parts.map((part, index) => (
            <li key={part.id}>
              <img src={image(part.id)} alt={part.alt} width="760" height="475" loading="lazy" />
              <h3><span className="sh-no">0{index + 1}</span>{part.ko} <En>{part.en}</En><span className="sh-pages">{part.pages}</span></h3>
              <p>{part.text}</p>
              <p><En>{part.textEn}</En></p>
            </li>
          ))}</ol>
          <p className="sh-tip">{path.note}</p>
        </section>

        <section>
          <Heading ko={maker.ko} en={maker.en} />
          <div className="sh-maker"><p className="sh-made">{maker.text}</p><p><En>{maker.textEn}</En></p></div>
        </section>

        <section>
          <Heading ko="사기 전에 꼭 확인해 주세요" en="Before you buy" />
          <ul className="sh-checks">{copy.check.map((item) => <li key={item.title}><h3>{item.title}</h3><p>{item.text}</p><p><En>{item.en}</En></p></li>)}</ul>
        </section>

        <section className="sh-close" aria-label="구매하기">
          <svg viewBox="0 0 420 300" aria-hidden="true"><path d="M206 300C232 196 300 82 420 6V84C334 132 262 206 206 300Z" /></svg>
          <p className="sh-made">{copy.made}</p>
          <p lang="en">{copy.madeEn}</p>
          <div>{price}<a className="sh-btn is-main" href="/checkout">{buy}</a></div>
          <p>{copy.stopShort} <En>{copy.stopShortEn}</En></p>
        </section>

        <section id="info">
          <Heading ko="상품 정보" en="Product details" />
          <div className="sh-facts">
            <Fact item={copy.info.file} />
            <Fact item={copy.info.need} />
            <Fact item={copy.info.get} />
            <Fact item={copy.info.refund}>
              <table className="sh-rows is-refund">
                <thead><tr><th scope="col">언제</th><th scope="col">환불</th></tr></thead>
                <tbody>{copy.refund.map((item) => <tr key={item.when}><th scope="row">{item.when}<En>{item.whenEn}</En></th><td>{item.what}<En>{item.whatEn}</En></td></tr>)}</tbody>
              </table>
              <p>{fill(copy.refundNote)}</p>
              <p><En>{fill(copy.refundNoteEn)}</En></p>
              <a className="sh-more" href="/refund">환불 규정 전체 보기</a>
            </Fact>
            <Fact item={copy.info.use}>
              <p>이런 일은 할 수 없어요.</p>
              <ul className="sh-marks">{copy.cant.map((item) => <li key={item}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5" /></svg>{item}</li>)}</ul>
              <p><En>{copy.cantEn}</En></p>
              <a className="sh-more" href="/terms">이용약관 전체 보기</a>
            </Fact>
            <Fact item={copy.info.maker} />
          </div>
        </section>
      </main>
      <div className="sh-bar"><p><span>{product.name}</span>{price}</p><a className="sh-btn" href="/checkout">{buy}</a></div>
    </>
  );
}
