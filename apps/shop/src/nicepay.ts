// 나이스페이 포스타트 결제창. 카드 인증이 끝나면 나이스페이가 returnUrl(우리 서버)로 화면을 옮기고, 서버가 승인한 뒤 /done으로 보낸다.
import type { NicePayRequest } from "../shared/api.ts";
import type { PayResult } from "./pay.ts";

type NiceJs = { requestPay: (options: Record<string, unknown>) => void };
declare global {
  interface Window { AUTHNICE?: NiceJs }
}

let ready: Promise<NiceJs> | null = null;

function load(): Promise<NiceJs> {
  ready ??= new Promise<NiceJs>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://pay.nicepay.co.kr/v1/js/";
    script.onerror = () => reject(new Error("nicepay script"));
    script.onload = () => (window.AUTHNICE ? resolve(window.AUTHNICE) : reject(new Error("nicepay missing")));
    document.head.append(script);
  }).catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

/** "결제 요청을 취소하였습니다.[P091]"처럼 끝에 붙는 번호는 뺀다. */
const readable = (message = "") => message.replace(/\s*\[[A-Z]\d+\]\s*$/, "");

/** 인증이 끝나면 화면이 넘어가므로 답이 오지 않는다. 답이 오는 것은 창을 닫았거나 오류가 났을 때뿐이다. */
export async function openNicePayWindow(pay: NicePayRequest): Promise<PayResult> {
  const nice = await load();
  return new Promise((resolve) => {
    nice.requestPay({
      clientId: pay.clientKey,
      method: "card",
      orderId: pay.paymentId,
      amount: pay.totalAmount,
      goodsName: pay.orderName,
      buyerName: pay.customer.fullName,
      buyerEmail: pay.customer.email,
      returnUrl: pay.returnUrl,
      fnError: (result?: { errorMsg?: string }) => resolve({ kind: "done", message: readable(result?.errorMsg) || "결제를 마치지 않았어요." }),
    });
  });
}
