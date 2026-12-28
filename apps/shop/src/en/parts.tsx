// 영어 화면이 함께 쓰는 조각.
import type { ReactNode } from "react";
import { business } from "../ui.tsx";

export const Ko = ({ children }: { children: ReactNode }) => <span lang="ko" className="ko">{children}</span>;
export const Mail = () => <a href={`mailto:${business.email}`}>{business.email}</a>;
export const PaddleNet = () => <a href="https://paddle.net" target="_blank" rel="noopener">paddle.net</a>;

export function FooterEn() {
  const rows: Array<[string, ReactNode]> = [
    ["Business", <>Haeum Korean <Ko>{business.company.split(" (")[0]}</Ko></>],
    ["Owner", <>{business.ownerEn} <Ko>{business.owner}</Ko></>],
    ["Business registration no.", business.number],
    ["Mail-order registration no.", /\d/.test(business.mailOrder) ? business.mailOrder : "Shown after registration"],
    ["Address", business.addressEn],
    ["Email", business.email],
    ["Phone (within Korea)", business.phone],
    ["Hosting", business.hosting],
  ];
  return (
    <footer className="sh-footer">
      <div>
        <nav aria-label="Policies">
          <a href="/en/terms">Terms and conditions</a>
          <a href="/en/privacy"><strong>Privacy policy</strong></a>
          <a href="/en/refund">Refund policy</a>
          <a href="https://paddle.net" target="_blank" rel="noopener">Payment help (paddle.net)</a>
          <a href={`https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${business.number.replace(/\D/g, "")}`} target="_blank" rel="noopener">Business registration (in Korean)</a>
        </nav>
        {/* 패들 심사에서 찾는 문장이라 그대로 둔다. */}
        <p className="sh-seller"><span>Orders in US dollars</span> Our order process is conducted by our online reseller Paddle.com. Paddle.com is the Merchant of Record for all our orders.</p>
        <dl>{rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
        <p className="sh-sign"><span>At ease. As yourself.</span><span>© 2026 haeonkorean</span></p>
      </div>
    </footer>
  );
}
