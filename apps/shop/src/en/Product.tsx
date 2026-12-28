// 해외용 영어 상품 페이지(달러). 한국어 화면(src/Product.tsx)과 같은 순서이고, 본문은 workbook.json의 영어 글을 함께 쓴다.
import { money, type Product as ProductInfo } from "../../shared/products.ts";
import copy from "../content/workbook.json";
import { Fact, Gallery, hands, image, type GalleryText } from "../Product.tsx";
import { business } from "../ui.tsx";
import { Ko, Mail, PaddleNet } from "./parts.tsx";

const slide = (no: string, name: string) => <><span className="sh-page-no">Page {no}</span>{name}</>;
const gallery: GalleryText = {
  pages: copy.pages.map(({ id, no, en }) => ({ id, tab: `p. ${no}`, label: `Page ${no}, ${en}`, title: `Page ${no} · ${en}`, caption: `Page ${no} · ${en}`, slide: slide(no, en) })),
  section: "Sample pages", enlarge: "Enlarge this page", prev: "Previous page", next: "Next page", close: "Close",
  tip: "Tap a page to enlarge.",
  enlargeOf: (label) => `Enlarge ${label}`, count: (now, all) => `${now} / ${all}`,
};
const WHO = ["For first-time learners", "Instructions and word meanings in English", "Made by the director of a Korean language school", "Printable for one class you teach"];
const REFUND = "Full refund within 14 days if you haven’t downloaded a file.";
const STYLES: Record<string, { hand: string; strokes: string; how: string[]; word: string }> = {
  straight: { hand: "Hangul written in straight strokes", strokes: "Stroke order of ㅈ, ㅊ and ㅎ in straight strokes", how: ["3 strokes", "4 strokes", "top stroke down"], word: "Boxes for tracing 사랑 three times in straight strokes" },
  flowing: { hand: "Hangul written in flowing strokes", strokes: "Stroke order of ㅈ, ㅊ and ㅎ in flowing strokes", how: ["2 strokes", "3 strokes", "top stroke across"], word: "Boxes for tracing 사랑 three times in flowing strokes" },
};
const PART_ALT: Record<string, string> = {
  "part-letters": "Stroke order and tracing boxes for the vowels ㅏ and ㅑ",
  "part-blocks": "A table that joins ㄱ and ㅏ to make 가",
  "part-words": "The words 앞, 값 and 없다 with real pronunciation, English meanings and tracing boxes",
  "part-sentences": "Sentences to trace on Korean grid paper and on lined paper",
};
const CHECKS = [
  ["It’s a PDF to print yourself.", "No printed book is shipped. Choose the file that fits your paper and print it."],
  ["No audio is included.", "This workbook is for writing practice. Learn the sounds in class or with other audio."],
  ["Please don’t resell or share the file.", "Don’t send it to other people or post it online."],
];
const CANNOT = ["Resell or give away the files or any part of them", "Share them with other people or post them online", "Edit them and distribute them as a different work"];

export function ProductEn({ product }: { product: ProductInfo }) {
  const price = <strong>{money(product.usdCents, "USD")}</strong>;
  const { styles, sounds, path, maker } = copy;
  return (
    <>
      <main className="sh-main sh-product">
        <div className="sh-top">
          <Gallery text={gallery} />
          <div className="sh-buy">
            <div>
              <p className="sh-tag">{copy.tagEn}</p>
              <h1>Hangul Writing Workbook</h1>
              <p className="sh-ko-name"><Ko>{product.name}</Ko></p>
            </div>
            <div className="sh-pitch"><p className="sh-big">{copy.bigEn}</p><p className="sh-lead">{copy.leadEn}</p></div>
            <div className="sh-who"><ul>{WHO.map((item) => <li key={item}>{item}</li>)}</ul></div>
            <div>
              <p className="sh-cost">{price} <span>Tax included. You get both the A4 and Letter PDFs.</span></p>
              <a className="sh-btn is-main" href="/en/checkout">Buy now</a>
              <p className="sh-stop">{REFUND} Please look through the sample pages first. <a href="/en/refund">Refund policy</a></p>
            </div>
          </div>
        </div>

        <section>
          <h2 className="sh-h2">{styles.en}</h2>
          <div className="sh-intro"><p className="sh-lead">{styles.textEn}</p></div>
          <div className="sh-two is-styles">{styles.list.map((style) => {
            const text = STYLES[style.id]!;
            return (
              <div className={`sh-style is-${style.id}`} key={style.id}>
                <img src={hands[style.id]} alt={text.hand} width="492" height="240" />
                <h3>{style.en} <Ko>{style.ko}</Ko></h3>
                <p>{style.textEn}</p>
                <div className="sh-paper">
                  <img src={image(`strokes-${style.id}`)} alt={text.strokes} width="1200" height="381" loading="lazy" />
                  <ul>{style.strokes.map(([letter], index) => <li key={letter}><b lang="ko">{letter}</b> {text.how[index]}</li>)}</ul>
                  <img src={image(`word-${style.id}`)} alt={text.word} width="640" height="168" loading="lazy" />
                </div>
              </div>
            );
          })}</div>
          <p className="sh-tip">From pages 5 and 22. Only the four sentences on pages 28–29 use one style.</p>
        </section>

        <section className="sh-split">
          <div>
            <h2 className="sh-h2">{sounds.en}</h2>
            <p className="sh-lead">{sounds.textEn}</p>
            <ul className="sh-pairs">{sounds.pairs.map(([word, sound, meaning]) => <li key={word}><b lang="ko">{word}</b><span lang="ko">[{sound}]</span><span>{meaning}</span></li>)}</ul>
            <p>{sounds.lessEn}</p>
          </div>
          <figure><img src={image("sound")} alt="Words that end in the sound [ㄱ], with real pronunciation, English meanings and tracing boxes" width="900" height="900" loading="lazy" /><figcaption>Part of page 24.</figcaption></figure>
        </section>

        <section>
          <h2 className="sh-h2">{path.en}</h2>
          <div className="sh-intro"><p className="sh-lead">{path.textEn}</p></div>
          <ol className="sh-parts">{copy.parts.map((part, index) => (
            <li key={part.id}>
              <img src={image(part.id)} alt={PART_ALT[part.id]} width="760" height="475" loading="lazy" />
              <h3><span className="sh-no">0{index + 1}</span>{part.en}<span className="sh-pages">Pages {part.pages.replace("~", "–").replace("쪽", "")}</span></h3>
              <p>{part.textEn}</p>
            </li>
          ))}</ol>
          <p className="sh-tip">Parts of pages 3, 14, 24, 28 and 31.</p>
        </section>

        <section>
          <h2 className="sh-h2">{maker.en}</h2>
          <div className="sh-maker"><p className="sh-made">{maker.textEn}</p></div>
        </section>

        <section>
          <h2 className="sh-h2">Before you buy</h2>
          <ul className="sh-checks">{CHECKS.map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}</ul>
        </section>

        <section className="sh-close" aria-label="Buy the workbook">
          <svg viewBox="0 0 420 300" aria-hidden="true"><path d="M206 300C232 196 300 82 420 6V84C334 132 262 206 206 300Z" /></svg>
          <p className="sh-made">{copy.madeEn}</p>
          <div>{price}<a className="sh-btn is-main" href="/en/checkout">Buy now</a></div>
          <p>{REFUND}</p>
        </section>

        <section id="info">
          <h2 className="sh-h2">Product details</h2>
          <div className="sh-facts">
            <Fact item={{ name: "Files", main: "Two PDFs, A4 and US Letter. Each has 33 pages and is about 4.6 MB.", more: ["The content is the same. Only the paper size is different.", "Instructions are in Korean and English."] }} />
            <Fact item={{ name: "You’ll need", main: "An app or web browser that opens PDFs, and a printer." }} />
            <Fact item={{ name: "Download", main: "Download right after you pay, and again for one year from the day you pay.", more: ["Your download page opens when the payment is complete. Nothing is shipped.", "The files you save don’t expire."] }} />
            <Fact item={{ name: "Refunds", main: `${REFUND} After a download starts, a change-of-mind refund isn’t guaranteed.` }}>
              <table className="sh-rows is-refund">
                <thead><tr><th scope="col">When</th><th scope="col">Refund</th></tr></thead>
                <tbody>
                  <tr><th scope="row">Before you download a file</th><td>Full refund if you ask within 14 days</td></tr>
                  <tr><th scope="row">After a download starts</th><td>Not guaranteed for a change of mind. You can ask within 14 days, and Paddle reviews each request.</td></tr>
                  <tr><th scope="row">Faulty or not as described</th><td>Full refund, even after download. Tell us within 3 months of getting the file and within 30 days of noticing the problem.</td></tr>
                </tbody>
              </table>
              <p>Ask at <PaddleNet />, or email your order number to <Mail />. If a minor pays without a parent or guardian’s consent, the minor or the guardian may cancel the order. If the law where you live gives you more rights, you keep them.</p>
              <a className="sh-more" href="/en/refund">Read the full refund policy</a>
            </Fact>
            <Fact item={{ name: "Use", main: "Print as many copies as you need for your own study or for one class you teach." }}>
              <p>You may not:</p>
              <ul className="sh-marks">{CANNOT.map((item) => <li key={item}><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5" /></svg>{item}</li>)}</ul>
              <a className="sh-more" href="/en/terms">Read the full terms and conditions</a>
            </Fact>
            <Fact item={{ name: "Made by", main: `haeon (Haeum Korean), Republic of Korea\n${business.email} · ${business.phone} (within Korea)`, more: ["Paddle.com is our online reseller and the Merchant of Record for your order.", "Published in December 2026. Typefaces: Eunpyeong Saga Dokseo (Eunpyeong-gu, KOGL Type 1) and Chosun Gungseo (The Chosun Ilbo)."] }} />
          </div>
        </section>
      </main>
      <div className="sh-bar"><p><span>Hangul Writing Workbook</span>{price}</p><a className="sh-btn" href="/en/checkout">Buy now</a></div>
    </>
  );
}
