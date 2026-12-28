// 패들 시험용 결제창. 패들이 준 스크립트는 한 화면에서 한 번만 준비할 수 있다.
import type { PayRequest } from "../shared/api.ts";
import type { PayResult } from "./pay.ts";

type PaddleEvent = { name?: string };
type PaddleJs = {
  Environment: { set: (name: "sandbox") => void };
  Initialize: (options: { token: string; checkout: { settings: Record<string, unknown> }; eventCallback: (event: PaddleEvent) => void }) => void;
  Checkout: { open: (options: { transactionId: string }) => void; close: () => void };
};
declare global {
  interface Window { Paddle?: PaddleJs }
}

let ready: Promise<PaddleJs> | null = null;
let onEvent: (event: PaddleEvent) => void = () => {};

function load(token: string): Promise<PaddleJs> {
  ready ??= new Promise<PaddleJs>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.onerror = () => reject(new Error("paddle script"));
    script.onload = () => {
      if (!window.Paddle) return reject(new Error("paddle missing"));
      window.Paddle.Environment.set("sandbox");
      // 해외 구매자가 쓰는 창이라 말을 정하지 않는다. 패들이 브라우저 언어에 맞춘다.
      window.Paddle.Initialize({ token, checkout: { settings: { displayMode: "overlay", showAddDiscounts: false } }, eventCallback: (event) => onEvent(event) });
      resolve(window.Paddle);
    };
    document.head.append(script);
  }).catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}

export async function openPaddleWindow(pay: Extract<PayRequest, { kind: "paddle" }>): Promise<PayResult> {
  const paddle = await load(pay.clientToken);
  return new Promise((resolve) => {
    const finish = (result: PayResult) => {
      onEvent = () => {};
      paddle.Checkout.close();
      resolve(result);
    };
    let loaded = false;
    onEvent = (event) => {
      if (event.name === "checkout.loaded") loaded = true;
      if (event.name === "checkout.completed") finish({ kind: "done" });
      if (event.name === "checkout.closed") finish({ kind: "done", message: "You closed the payment window." });
      // 창이 열린 뒤의 오류(이메일을 비움 등)는 창 안에서 고칠 수 있으므로 닫지 않는다.
      if (event.name === "checkout.error" && !loaded) finish({ kind: "done", message: "The payment window couldn’t open." });
    };
    paddle.Checkout.open({ transactionId: pay.transactionId });
  });
}
