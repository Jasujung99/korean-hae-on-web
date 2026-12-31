// 관리자 알림. 주문 메일을 보내는 호스팅어와 다른 길로 보내야 호스팅어가 멈춰도 닿는다.
// 받는 쪽은 alert/Code.gs(구글 Apps Script)이고, 그 스크립트를 만든 사람의 Gmail로 온다.

export type AlertSender = (message: { title: string; text: string }) => Promise<void>;

/** url은 아는 사람만 쓸 수 있는 비밀값이라 기록에 남기지 않는다. */
export function createAlertSender(options: { url: string; fetch?: typeof fetch }): AlertSender {
  const send = options.fetch ?? fetch;
  return async (message) => {
    let answer: { ok?: unknown } | null;
    try {
      const response = await send(options.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(message), signal: AbortSignal.timeout(20_000) });
      answer = (await response.json()) as typeof answer;
    } catch (error) {
      throw new Error(`알림 서버의 답이 없음: ${error instanceof Error ? error.name : "unknown"}`);
    }
    // Apps Script는 오류가 나도 200으로 답하므로 본문을 본다.
    if (answer?.ok !== true) throw new Error("알림 서버가 받지 않음");
  };
}
