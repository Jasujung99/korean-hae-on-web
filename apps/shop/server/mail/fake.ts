// 메일을 보내지 않고 모아 두는 가짜. 내 컴퓨터에서만 쓴다.
// 이메일을 fail@, busy@, unknown@으로 시작하게 적으면 그 실패를 흉내 낸다.
import type { Letter, MailSender, SendResult } from "./hostinger.ts";

export function createFakeMailSender() {
  const letters: Letter[] = [];
  const sender: MailSender = {
    async send(letter): Promise<SendResult> {
      if (letter.to.startsWith("fail@")) return { status: "failed", code: "HTTP_422 ERR_VALIDATION_FAILED", retryAfter: null, fix: true };
      if (letter.to.startsWith("busy@")) return { status: "failed", code: "HTTP_429 ERR_RATE_LIMITED", retryAfter: 60, fix: false };
      if (letter.to.startsWith("unknown@")) return { status: "unknown", code: "NO_ANSWER" };
      letters.push(letter);
      return { status: "accepted" };
    },
    wasSent: async () => false,
    async forget(words) {
      for (let index = letters.length - 1; index >= 0; index -= 1) if (letters[index]!.text.includes(words)) letters.splice(index, 1);
    },
  };
  /** 목록은 /api/dev/mails, 한 통은 /api/dev/mails/0 (글자만 보려면 ?text) */
  function show(url: URL): Response {
    const html = (body: string) => new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    const letter = letters[Number(url.pathname.split("/")[4] ?? NaN)];
    if (letter) return url.searchParams.has("text") ? new Response(letter.text, { headers: { "Content-Type": "text/plain; charset=utf-8" } }) : html(letter.html);
    return html(`<!doctype html><meta charset="utf-8"><title>보내지 않은 메일</title><ol start="0">${letters.map((item, index) => `<li><a href="/api/dev/mails/${index}">${item.subject.replaceAll("<", "&lt;")}</a> (<a href="/api/dev/mails/${index}?text">글자만</a>)</li>`).join("")}</ol>`);
  }
  return { sender, letters, show };
}
