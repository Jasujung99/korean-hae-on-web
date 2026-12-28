// 이용약관·개인정보처리방침·환불 규정. 글은 src/content의 HTML에 있다. 영어판은 달러 주문에 쓰고, 패들 심사 조건에 맞춰 기준이 조금 다르다.
import { useMemo } from "react";
import privacyEn from "./content/en/privacy.html?raw";
import refundEn from "./content/en/refund.html?raw";
import termsEn from "./content/en/terms.html?raw";
import privacy from "./content/privacy.html?raw";
import refund from "./content/refund.html?raw";
import terms from "./content/terms.html?raw";
import { fill, Title } from "./ui.tsx";

export const docs = {
  "/terms": { ko: "이용약관", en: "Terms and conditions", html: terms, htmlEn: termsEn },
  "/privacy": { ko: "개인정보처리방침", en: "Privacy policy", html: privacy, htmlEn: privacyEn },
  "/refund": { ko: "환불 규정", en: "Refund policy", html: refund, htmlEn: refundEn },
} as const;
export type DocPath = keyof typeof docs;

export function Doc({ path, english = false }: { path: DocPath; english?: boolean }) {
  const doc = docs[path];
  const html = useMemo(() => ({ __html: fill(english ? doc.htmlEn : doc.html) }), [doc, english]);
  return (
    <main className="sh-main sh-doc">
      <nav aria-label={english ? "Policies" : "규정 문서"}>{(Object.keys(docs) as DocPath[]).map((key) => <a key={key} href={english ? `/en${key}` : key} aria-current={key === path ? "page" : undefined}>{docs[key][english ? "en" : "ko"]}</a>)}</nav>
      <article>
        {english ? <h1 className="sh-title">{doc.en}</h1> : <Title ko={doc.ko} en={doc.en} />}
        <div className="sh-doc-body" dangerouslySetInnerHTML={html} />
      </article>
    </main>
  );
}
