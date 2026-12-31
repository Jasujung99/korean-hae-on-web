// 결제창 열기. 여기서 받은 결과는 안내에만 쓰고, 결제됐는지는 늘 서버가 확인한다.
import type { PayRequest, PortOneRequest } from "../shared/api.ts";
import { checkOrder } from "./api.ts";

/** left: 다른 화면으로 넘어가는 중(휴대폰). done: 결제창이 닫힘. message가 있으면 끝내지 못한 까닭. */
export type PayResult = { kind: "left" } | { kind: "done"; message?: string };

export async function openPayWindow(pay: PayRequest): Promise<PayResult> {
  if (pay.kind === "paddle") return (await import("./paddle.ts")).openPaddleWindow(pay);
  if (pay.kind === "nicepay") return (await import("./nicepay.ts")).openNicePayWindow(pay);
  if (pay.kind !== "portone") throw new Error(`열 결제창이 없음: ${pay.kind}`);
  return openPortOneWindow(pay);
}

/**
 * 결제되지 않았으면 그 까닭, 아니면 null(결과 화면으로 간다).
 * 결제창이 실패라고 해도 서버에 한 번 물어본다. 이미 결제된 것을 다시 결제하게 하지 않으려고.
 */
export async function unpaidReason(id: string, result: PayResult): Promise<string | null> {
  if (result.kind === "left" || !result.message) return null;
  const order = await checkOrder(id).catch(() => null);
  return order?.status === "waiting" || order?.status === "failed" ? result.message : null;
}

async function openPortOneWindow({ kind: _, ...pay }: PortOneRequest): Promise<PayResult> {
  const PortOne = await import("@portone/browser-sdk/v2");
  const response = await PortOne.requestPayment({
    ...pay,
    currency: "KRW",
    payMethod: "CARD",
    // 휴대폰은 카드사 화면에 다녀온 뒤 이 주소로 돌아온다(?paymentId=…&code=…&message=…).
    redirectUrl: `${window.location.origin}/done`,
  });
  if (!response) return { kind: "left" };
  return response.code === undefined ? { kind: "done" } : { kind: "done", message: response.message || "결제를 마치지 않았어요." };
}
