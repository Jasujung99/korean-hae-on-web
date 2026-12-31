// 페이팔의 공식 단추와 결제창(JS SDK v6). 단추는 페이팔이 그리고, 결제됐는지는 늘 서버가 확인한다.
// https://github.com/paypal-examples/v6-web-sdk-sample-integration
import type { DetailedHTMLProps, HTMLAttributes } from "react";
import type { ShopView } from "../../shared/api.ts";

export type PayPalSession = { start: (options: { presentationMode: "auto"; loadingScreen: { label: string } }) => Promise<void> };
export type PayPalHandlers = {
  /** 창이 열린 뒤에 부른다. */
  createOrder: () => Promise<{ orderId: string }>;
  onApprove: () => Promise<void>;
  onCancel: () => void;
  onError: (error: unknown) => void;
};
type Sdk = {
  findEligibleMethods: (options: { currencyCode: string; amount: string }) => Promise<{ isEligible: (name: string) => boolean }>;
  createPayPalOneTimePaymentSession: (handlers: PayPalHandlers) => PayPalSession;
  createPayPalGuestOneTimePaymentSession: (handlers: PayPalHandlers & { onWarn: (warning: unknown) => void }) => PayPalSession | Promise<PayPalSession>;
};
type Tag = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & { class?: string; type?: string };
declare global {
  interface Window { paypal?: { createInstance: (options: Record<string, unknown>) => Promise<Sdk> } }
}
declare module "react" {
  namespace JSX {
    interface IntrinsicElements { "paypal-button": Tag; "paypal-basic-card-container": Tag; "paypal-basic-card-button": Tag }
  }
}

let ready: Promise<Sdk> | null = null;
/** 스크립트와 준비는 한 화면에서 한 번만 한다. */
function load({ clientId, sandbox }: NonNullable<ShopView["paypal"]>): Promise<Sdk> {
  ready ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://www.${sandbox ? "sandbox." : ""}paypal.com/web-sdk/v6/core`;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("paypal script"));
    document.head.append(script);
  })
    .then(() => window.paypal!.createInstance({ clientId, components: ["paypal-payments", "paypal-guest-payments"], pageType: "checkout", locale: "en-US", ...(sandbox ? { testBuyerCountry: "US" } : {}) }))
    .catch((error) => {
      ready = null;
      throw error;
    });
  return ready;
}

export type PayPalSessions = { account: PayPalSession | null; /** 페이팔 계정 없이 카드로 내는 단추. 페이팔이 허락하지 않으면 없다. */ card: PayPalSession | null };
export async function preparePayPal(options: NonNullable<ShopView["paypal"]>, amount: string, handlers: PayPalHandlers): Promise<PayPalSessions> {
  const sdk = await load(options);
  const methods = await sdk.findEligibleMethods({ currencyCode: "USD", amount });
  /** 하나를 쓸 수 없어도 다른 하나는 보여 준다. 모르는 이름을 물으면 페이팔이 오류를 낸다. */
  const open = async (name: string, create: () => PayPalSession | Promise<PayPalSession>) => {
    try {
      return methods.isEligible(name) ? await create() : null;
    } catch {
      return null;
    }
  };
  return {
    account: await open("paypal", () => sdk.createPayPalOneTimePaymentSession(handlers)),
    card: await open("basic_cards", () => sdk.createPayPalGuestOneTimePaymentSession({ ...handlers, onWarn() {} })),
  };
}
