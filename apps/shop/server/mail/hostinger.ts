// 호스팅어 메일 API로 보내기. API 키는 여기(서버)에서만 쓴다.
// https://api.mail.hostinger.com/api/v1 (POST /mailboxes/{id}/send, 성공은 204)
// 답장 받을 주소를 정할 수 없고, 같은 요청을 한 번만 처리하게 하는 번호도 없다. 그래서 보내지 않은 것이 확실할 때만 failed로 답한다.

export type Letter = { to: string; sender: string; subject: string; html: string; text: string };

export type SendResult =
  /** 메일 서버가 받음. 도착했다는 뜻은 아니다. */
  | { status: "accepted" }
  /** 보내지 않은 것이 확실함. retryAfter(초) 뒤에 다시 보내고, 없으면 다시 보내지 않는다. fix: 사람이 고쳐야 한다. */
  | { status: "failed"; code: string; retryAfter: number | null; fix: boolean }
  /** 답을 못 받음. 갔을 수도 있어 저절로 다시 보내지 않는다. */
  | { status: "unknown"; code: string };

export type MailSender = {
  send(letter: Letter): Promise<SendResult>;
  /** since 뒤에 보낸 메일 가운데 본문에 이 글자가 든 것이 보낸 편지함에 있는지. 확인하지 못하면 던진다. */
  wasSent(words: string, since: Date): Promise<boolean>;
  /** 본문에 이 글자가 든 보낸 메일을 모두 지운다. 주문 기록을 지울 때 함께 부른다. 지우지 못하면 던진다. */
  forget(words: string): Promise<void>;
};

const API = "https://api.mail.hostinger.com/api/v1";
type Answer = { status: number; code: string; retryAfter: number; data: unknown };

export function createHostingerSender(options: { apiKey: string; /** 보내는 메일함 주소 */ from: string; fetch?: typeof fetch }): MailSender {
  const request = options.fetch ?? fetch;
  let mailboxId = "";

  async function call(path: string, body?: unknown): Promise<Answer> {
    const response = await request(`${API}${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Bearer ${options.apiKey}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(20_000),
    });
    const data = (await response.json().catch(() => null)) as { code?: unknown } | null;
    // 오류 글에는 받는 주소가 들어 있을 수 있어 코드만 남긴다.
    const reason = typeof data?.code === "string" && /^[A-Z_]{1,60}$/.test(data.code) ? ` ${data.code}` : "";
    return { status: response.status, code: `HTTP_${response.status}${reason}`, retryAfter: Number(response.headers.get("retry-after") || NaN), data };
  }

  /** 보내지 않은 것이 확실한 답이면 failed, 아니면 null */
  function refused({ status, code, retryAfter }: Answer): SendResult | null {
    if (status === 429) return { status: "failed", code, retryAfter: Number.isFinite(retryAfter) ? retryAfter : 15 * 60, fix: false };
    // 키나 메일함 설정이 틀렸다. 고치면 저절로 나가게 한 시간마다 다시 보낸다.
    if (status === 401 || status === 403 || status === 404) return { status: "failed", code, retryAfter: 60 * 60, fix: true };
    if (status >= 400 && status < 500) return { status: "failed", code, retryAfter: null, fix: true };
    return null;
  }

  async function findMailbox(): Promise<Extract<SendResult, { status: "failed" }> | null> {
    if (mailboxId) return null;
    const wait = (code: string) => ({ status: "failed", code, retryAfter: 5 * 60, fix: false }) as const;
    let answer: Answer;
    try {
      answer = await call("/me");
    } catch {
      return wait("NO_ANSWER");
    }
    if (answer.status !== 200) {
      const result = refused(answer);
      return result?.status === "failed" ? result : wait(answer.code);
    }
    const { mailboxes = [] } = (answer.data as { data?: { mailboxes?: Array<{ resourceId: string; address: string }> } }).data ?? {};
    mailboxId = mailboxes.find((item) => item.address === options.from)?.resourceId ?? "";
    return mailboxId ? null : { status: "failed", code: "NO_MAILBOX", retryAfter: 60 * 60, fix: true };
  }

  async function searchSent(words: string): Promise<Array<{ uid: number; date: string }>> {
    const problem = await findMailbox();
    if (problem) throw new Error(`보낸 편지함을 보지 못함: ${problem.code}`);
    const { status, code, data } = await call(`/mailboxes/${mailboxId}/folders/INBOX.Sent/messages/search?perPage=25`, { body: words });
    if (status !== 200) throw new Error(`보낸 편지함을 보지 못함: ${code}`);
    return (data as { data?: Array<{ uid: number; date: string }> }).data ?? [];
  }

  return {
    async send({ to, sender, subject, html, text }) {
      const problem = await findMailbox();
      if (problem) return problem;
      let answer: Answer;
      try {
        answer = await call(`/mailboxes/${mailboxId}/send`, { to: [to], displayName: sender, subject, html, text });
      } catch {
        return { status: "unknown", code: "NO_ANSWER" };
      }
      if (answer.status >= 200 && answer.status < 300) return { status: "accepted" };
      return refused(answer) ?? { status: "unknown", code: answer.code };
    },
    async wasSent(words, since) {
      return (await searchSent(words)).some((item) => new Date(item.date) >= since);
    },
    async forget(words) {
      const uids = (await searchSent(words)).map((item) => item.uid);
      if (!uids.length) return;
      const { status, code } = await call(`/mailboxes/${mailboxId}/folders/INBOX.Sent/messages/delete`, { uids });
      if (status !== 204) throw new Error(`보낸 메일을 지우지 못함: ${code}`);
    },
  };
}
