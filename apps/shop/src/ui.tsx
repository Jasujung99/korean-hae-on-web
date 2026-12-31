// 여러 화면이 함께 쓰는 조각.
import type { ReactNode } from "react";
import logo from "./assets/logo-row.svg";

export const business = __BUSINESS__;

/** 글에 든 {{phone}} 같은 자리에 사업자 정보를 넣는다. */
export const fill = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (_, key: string) => business[key as keyof Business] ?? "");

export const En = ({ children, className = "" }: { children: ReactNode; className?: string }) => <span lang="en" className={`en ${className}`}>{children}</span>;

export const Heading = ({ ko, en }: { ko: string; en: string }) => <h2 className="sh-h2">{ko} <En>{en}</En></h2>;
export const Title = ({ ko, en }: { ko: string; en: string }) => <h1 className="sh-title">{ko} <En>{en}</En></h1>;
export const Small = ({ ko, en }: { ko: string; en: string }) => <h2 className="sh-heading">{ko} <En>{en}</En></h2>;

/** 주문서의 한 칸 */
export function Field({ id, label, en, hint, error, onChange, children, ...input }: {
  id: string; label: string; en: string; type: string; autoComplete: string; hint?: string; value: string; error?: string; onChange: (value: string) => void; children?: ReactNode;
}) {
  return (
    <div className={`sh-field is-${input.type}`}>
      <label htmlFor={id}>{label} <En>{en}</En></label>
      <input id={id} {...input} onChange={(event) => onChange(event.target.value)} aria-invalid={Boolean(error)} aria-describedby={[error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(" ") || undefined} />
      {error && <p className="sh-error" id={`${id}-error`}>{error}</p>}
      {children}
      {hint && <p className="sh-tip" id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}
/** 메일 주소를 잘못 적은 것 같을 때 */
export const Meant = ({ email, onPick }: { email: string; onPick: () => void }) => <p className="sh-meant" role="status">혹시 <button type="button" onClick={onPick}>{email}</button> 아닌가요?</p>;
/** 적은 주소를 크게 보여 주고 맞는지 표시하게 한다. */
export const ConfirmEmail = ({ label, email, checked, onChange }: { label: string; email: string; checked: boolean; onChange: (checked: boolean) => void }) => (
  <div className="sh-mailto">
    <p>{label} <En>Your order email goes to</En></p>
    <strong>{email}</strong>
    <label className="sh-agree"><input id="confirm-email" type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /><span>이 주소가 맞아요. (필수)<En>This address is correct. (Required)</En></span></label>
  </div>
);

/** 첫 칸이 줄 이름인 표 */
export function Rows({ rows, className = "" }: { rows: ReadonlyArray<readonly [string, ReactNode]>; className?: string }) {
  return (
    <table className={`sh-rows ${className}`}>
      <tbody>{rows.map(([name, value]) => <tr key={name}><th scope="row">{name}</th><td>{value}</td></tr>)}</tbody>
    </table>
  );
}

/** 오른쪽 전환은 말, 가격, 결제, 규정을 한꺼번에 바꾼다. path는 /en을 뺀 주소. */
export function Header({ path, english }: { path: string; english: boolean }) {
  const { search } = window.location;
  const ko = path === "/" ? "/?lang=ko" : path + (path === "/done" ? search : "");
  const en = (path === "/" ? "/en" : `/en${path}`) + (path === "/done" ? search : "");
  return (
    <header className="sh-header">
      <div>
        <a href={english ? "/en" : "/"} aria-label={english ? "haeon materials, home" : "해온 자료 첫 화면"}><img src={logo} alt="해온 haeon" /></a>
        <span className="sh-app">{english ? "Materials" : "자료"}</span>
        <nav className="sh-lang" aria-label={english ? "Language and currency" : "말과 가격"}>
          <a href={ko} lang="ko" aria-current={english ? undefined : "true"}>한국어 · 원</a>
          <a href={en} lang="en" aria-current={english ? "true" : undefined}>English · US$</a>
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  const rows = [["상호", business.company], ["대표자", business.owner], ["사업자등록번호", business.number], ["통신판매업 신고번호", business.mailOrder], ["주소", business.address], ["전화", business.phone], ["이메일", business.email], ["호스팅 제공", business.hosting]];
  return (
    <footer className="sh-footer">
      <div>
        <nav aria-label="규정">
          <a href="/terms">이용약관</a>
          <a href="/privacy"><strong>개인정보처리방침</strong></a>
          <a href="/refund">환불 규정</a>
          <a href={`https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${business.number.replace(/\D/g, "")}`} target="_blank" rel="noopener">사업자정보 확인</a>
        </nav>
        <dl>{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        <p className="sh-sign"><span lang="en">At ease. As yourself.</span><span>© 2026 해온 haeonkorean</span></p>
      </div>
    </footer>
  );
}
