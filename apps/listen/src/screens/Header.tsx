import type { ReactNode } from "react";
import logo from "@design/logos/logo-olive.svg";
import mark from "@design/logos/mark-olive.svg";

/** 위쪽 띠. PC는 글자 로고, 휴대폰은 작은 표시. children은 오른쪽 자리. */
export function Header({ children }: { children?: ReactNode }) {
  return (
    <header className="ls-header">
      <img className="ls-logo" src={logo} alt="해온 haeon" />
      <img className="ls-mark" src={mark} alt="해온" />
      <span className="ls-divider" aria-hidden="true" />
      <span className="ls-app">듣기</span>
      <span className="ls-tagline">Read to you, gently.</span>
      <div className="ls-header-end">{children}</div>
    </header>
  );
}
