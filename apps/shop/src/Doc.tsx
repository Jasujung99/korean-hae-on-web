// 이용약관·개인정보처리방침·환불 규정. 글은 src/content의 HTML에 있다.
import { useMemo } from "react";
import privacy from "./content/privacy.html?raw";
import refund from "./content/refund.html?raw";
import terms from "./content/terms.html?raw";
import { fill, Title } from "./ui.tsx";

export const docs = {
  "/terms": { ko: "이용약관", en: "Terms of sale", html: terms },
  "/privacy": { ko: "개인정보처리방침", en: "Privacy policy", html: privacy },
  "/refund": { ko: "환불 규정", en: "Refund policy", html: refund },
} as const;
export type DocPath = keyof typeof docs;

export function Doc({ path }: { path: DocPath }) {
  const doc = docs[path];
  const html = useMemo(() => ({ __html: fill(doc.html) }), [doc]);
  return (
    <main className="sh-main sh-doc">
      <nav aria-label="규정 문서">{(Object.keys(docs) as DocPath[]).map((key) => <a key={key} href={key} aria-current={key === path ? "page" : undefined}>{docs[key].ko}</a>)}</nav>
      <article>
        <Title ko={doc.ko} en={doc.en} />
        <div className="sh-doc-body" dangerouslySetInnerHTML={html} />
      </article>
    </main>
  );
}
