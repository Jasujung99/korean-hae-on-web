// Cloudflare Pages에서 도는 판매 서버(functions/api/[[path]].ts가 부른다). 계좌이체와 페이팔 주문만 받는다.
// 비밀값이 빠졌거나 틀리면 시작하지 않는다. 주문을 받고 나서 메일이나 확인이 안 되는 일을 막는다.
import { createAlertSender } from "./alert.ts";
import { createShopApp } from "./app.ts";
import { readAccount, readAlertUrl, readBusiness, readDb, readMailKey, readPayPalKeys } from "./config.ts";
import { createKeeper } from "./keeper.ts";
import { createHostingerSender } from "./mail/hostinger.ts";
import { createMailroom } from "./mail/mailroom.ts";
import { createNotice, createWriter } from "./mail/messages.ts";
import { BANK, PAYPAL } from "./orders.ts";
import { createPayPalGateway } from "./paypal.ts";
import { createSupabaseMailRepo, createSupabaseOrderRepo } from "./supabase-orders.ts";

/** 비공개 R2 버킷. 파일 이름은 hangul-workbook/a4.pdf처럼 상품과 종이로 정한다. */
type Bucket = { get(key: string): Promise<{ body: ReadableStream } | null> };
export type CloudEnv = { SHOP_FILES: Bucket } & Record<string, unknown>;

export function createCloudShop(bindings: CloudEnv) {
  const env: Record<string, string | undefined> = { ...(bindings as Record<string, string | undefined>), SHOP_USE_DB: "1", SHOP_SEND_MAIL: "1" };
  const need = (name: string) => {
    const value = env[name]?.trim();
    if (!value) throw new Error(`${name}이 없음`);
    return value;
  };
  const environment = need("SHOP_ENV");
  if (environment !== "live" && environment !== "test") throw new Error("SHOP_ENV는 live나 test여야 함");
  const live = environment === "live";
  const site = new URL(need("SHOP_SITE")).origin;
  const secret = need("SHOP_KEEP_SECRET");
  if (secret.length < 32) throw new Error("SHOP_KEEP_SECRET이 너무 짧음");
  const alertUrl = readAlertUrl(env);
  if (!alertUrl) throw new Error("SHOP_ALERT_URL이 없음");

  const db = { ...readDb(env)!, environment } as const;
  const orders = createSupabaseOrderRepo(db);
  const business = readBusiness(env, true);
  const account = readAccount(env);
  const paypalKeys = readPayPalKeys(env, !live);
  const paypal = paypalKeys ? createPayPalGateway({ ...paypalKeys, sandbox: !live, site }) : undefined;
  const sender = createHostingerSender({ apiKey: readMailKey(env)!, from: "noreply@haeonkorean.com" });
  const mailroom = createMailroom({
    orders, mails: createSupabaseMailRepo(db), sender,
    write: createWriter({ site, business, account, cardBy: () => "" }),
    notice: createNotice({ site, business }),
    alert: createAlertSender({ url: alertUrl }),
  });
  // 주문을 닫아도(SHOP_OPEN에서 빼도) 이미 받은 주문의 확인, 파일 받기, 환불은 그대로 된다.
  const open = (env.SHOP_OPEN ?? "").split(",").map((name) => name.trim());
  return createShopApp({
    mode: live ? "live" : "test",
    origins: [site],
    storeId: "",
    channels: [
      ...(open.includes(BANK) ? [{ id: BANK, name: "계좌이체", blockedCards: "", kind: "bank" as const, key: BANK }] : []),
      ...(open.includes(PAYPAL) && paypal ? [{ id: PAYPAL, name: "PayPal", blockedCards: "", kind: "paypal" as const, key: PAYPAL }] : []),
    ],
    lookup: async () => null,
    paypal, account, orders, mailroom,
    webhookSecret: null,
    readFile: async (productId, paper) => (await bindings.SHOP_FILES.get(`${productId}/${paper}.pdf`))?.body ?? null,
    keep: { secret, run: createKeeper({ orders, mailroom, sender, paypal }) },
    secureCookies: true,
  });
}
