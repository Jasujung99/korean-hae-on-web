// 포트원 키 읽기. 환경 변수가 먼저고, 없으면 SHOP_KEYS_DIR 폴더의 파일을 본다(내 컴퓨터에서만).
// 셋 다 없으면 가짜 결제창으로 돈다. 일부만 있으면 멈추고 빠진 이름을 알려 준다. 값은 어디에도 찍지 않는다.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { BankAccount } from "../shared/api.ts";
import { businessNames, type Business } from "../shared/business.ts";

const WEBHOOK = { env: "SHOP_PORTONE_WEBHOOK_SECRET", file: "portone_webhook_secret.txt" };

const KEYS = {
  storeId: { env: "SHOP_PORTONE_STORE_ID", file: "portone_store_id.txt" },
  channelKey: { env: "SHOP_PORTONE_CHANNEL_KEY", file: "portone_channel_key.txt" },
  apiSecret: { env: "SHOP_PORTONE_API_SECRET", file: "portone_api_secret.txt" },
} as const;

/** 없어도 되는 둘째 결제사(나이스정보통신) */
const NICE = { env: "SHOP_PORTONE_NICE_CHANNEL_KEY", file: "portone_nice_channel_key.txt" };

export type PortOneKeys = Record<keyof typeof KEYS, string> & { niceChannelKey: string };

type Env = Record<string, string | undefined>;

function reader(env: Env) {
  const dir = env.SHOP_KEYS_DIR?.trim();
  return ({ env: name, file }: { env: string; file: string }) => {
    const value = env[name]?.trim();
    if (value) return value;
    const path = dir ? join(dir, file) : "";
    return path && existsSync(path) ? readFileSync(path, "utf8").replace(/^\uFEFF/, "").trim() : "";
  };
}

/** 결제 알림 서명을 확인하는 값. 없으면 알림을 받지 않는다. */
export const readWebhookSecret = (env: Env): string | null => reader(env)(WEBHOOK) || null;

export const readPaddleWebhookSecret = (env: Env): string | null => reader(env)({ env: "SHOP_PADDLE_WEBHOOK_SECRET", file: "paddle_webhook_secret.txt" }) || null;

/** 진짜로 메일이 나가므로 SHOP_SEND_MAIL=1을 줄 때만 쓴다. 없으면 보내지 않고 내용만 보여 준다. */
export function readMailKey(env: Env): string | null {
  if (env.SHOP_SEND_MAIL !== "1") return null;
  const key = reader(env)({ env: "SHOP_MAIL_API_KEY", file: "hostinger_mail_api_key.txt" });
  if (!key) throw new Error("SHOP_SEND_MAIL=1에는 SHOP_MAIL_API_KEY(hostinger_mail_api_key.txt)가 필요해요.");
  return key;
}

/** 메일을 못 보냈을 때 알릴 곳(alert/Code.gs를 배포한 주소). 없으면 알리지 않고 '알려야 함'으로 남긴다. */
export function readAlertUrl(env: Env): string | null {
  const url = reader(env)({ env: "SHOP_ALERT_URL", file: "shop_alert_url.txt" });
  if (url && !url.startsWith("https://script.google.com/")) throw new Error("shop_alert_url.txt는 https://script.google.com/으로 시작하는 웹 앱 주소여야 해요.");
  return url || null;
}

/**
 * 사업자 정보. 저장소가 공개라서 여기 적지 않고 SHOP_KEYS_DIR의 shop_business.json에서 읽는다.
 * 빠진 것이 있으면 required일 때 멈추고, 아니면 빈자리임을 적는다.
 */
export function readBusiness(env: Env, required: boolean): Business {
  const found = JSON.parse(reader(env)({ env: "SHOP_BUSINESS", file: "shop_business.json" }) || "{}") as Partial<Business>;
  const missing = businessNames.filter((name) => !found[name]);
  if (required && missing.length) throw new Error(`사업자 정보가 없어요(SHOP_KEYS_DIR의 shop_business.json): ${missing.join(", ")}`);
  return Object.fromEntries(businessNames.map((name) => [name, found[name] ?? "(사업자 정보 파일 없음)"])) as Business;
}

/** 입금받을 계좌. 저장소와 기록에 적지 않고 비밀값에서만 읽는다. */
export function readAccount(env: Env): BankAccount {
  const { bank = "", number = "", holder = "" } = JSON.parse(reader(env)({ env: "SHOP_ACCOUNT", file: "shop_bank_account.json" }) || "{}") as Partial<BankAccount>;
  if (!bank.trim() || !/^[\d-]{8,20}$/.test(number.trim()) || !holder.trim()) throw new Error("입금받을 계좌(shop_bank_account.json)의 은행, 계좌번호, 예금주를 확인해 주세요.");
  return { bank: bank.trim(), number: number.trim(), holder: holder.trim() };
}

/** 페이팔 키. 시험용과 실제 키는 파일이 다르다. 둘 다 없으면 페이팔을 켜지 않는다. */
export function readPayPalKeys(env: Env, sandbox: boolean): { clientId: string; secret: string } | null {
  const read = reader(env);
  const kind = sandbox ? "sandbox" : "live";
  const keys = { clientId: read({ env: "SHOP_PAYPAL_CLIENT_ID", file: `paypal_${kind}_client_id.txt` }), secret: read({ env: "SHOP_PAYPAL_SECRET", file: `paypal_${kind}_secret.txt` }) };
  if (!keys.clientId && !keys.secret) return null;
  if (!keys.clientId || !keys.secret) throw new Error(`페이팔 키가 하나만 있어요: paypal_${kind}_client_id.txt와 paypal_${kind}_secret.txt가 모두 필요해요.`);
  return keys;
}

/** 운영 DB라서 SHOP_USE_DB=1을 줄 때만 쓴다. 없으면 메모리에 둔다. */
export function readDb(env: Env): { url: string; secretKey: string } | null {
  if (env.SHOP_USE_DB !== "1") return null;
  const read = reader(env);
  const url = read({ env: "SHOP_DB_URL", file: "supabase_url.txt" });
  const secretKey = read({ env: "SHOP_DB_SECRET_KEY", file: "supabase_secret_key.txt" });
  if (!url.startsWith("https://") || !secretKey) throw new Error("SHOP_USE_DB=1에는 SHOP_DB_URL(https)과 SHOP_DB_SECRET_KEY가 필요해요.");
  return { url: new URL(url).origin, secretKey };
}

export function readPortOneKeys(env: Env): PortOneKeys | null {
  const read = reader(env);
  const keys: PortOneKeys = { storeId: read(KEYS.storeId), channelKey: read(KEYS.channelKey), apiSecret: read(KEYS.apiSecret), niceChannelKey: read(NICE) };
  const missing = (Object.keys(KEYS) as Array<keyof typeof KEYS>).filter((name) => !keys[name]);
  if (missing.length === 3) return null;
  if (missing.length) throw new Error(`포트원 키가 일부만 있어요. 빠진 것: ${missing.map((name) => `${KEYS[name].file}(${KEYS[name].env})`).join(", ")}`);
  if (!keys.storeId.startsWith("store-")) throw new Error("portone_store_id.txt는 store-로 시작하는 V2 Store ID여야 해요.");
  if (!keys.channelKey.startsWith("channel-key-")) throw new Error("portone_channel_key.txt는 channel-key-로 시작하는 채널 키여야 해요.");
  if (keys.niceChannelKey && !keys.niceChannelKey.startsWith("channel-key-")) throw new Error("portone_nice_channel_key.txt는 channel-key-로 시작하는 채널 키여야 해요.");
  return keys;
}

const NICEPAY = {
  clientKey: { env: "SHOP_NICEPAY_CLIENT_KEY", file: "nicepay_client_key.txt" },
  secretKey: { env: "SHOP_NICEPAY_SECRET_KEY", file: "nicepay_secret_key.txt" },
} as const;

/**
 * 나이스페이 포스타트 TEST 상점의 키. 클라이언트 키만 있으면 결제창은 열리지만 승인은 하지 않는다.
 * S2_는 시험용·Server 승인이라는 뜻이다. 실제 판매용(R로 시작)은 받지 않는다.
 */
export function readNicePayKeys(env: Env): Record<keyof typeof NICEPAY, string> | null {
  const read = reader(env);
  const keys = { clientKey: read(NICEPAY.clientKey), secretKey: read(NICEPAY.secretKey) };
  if (!keys.clientKey) {
    if (keys.secretKey) throw new Error("nicepay_secret_key.txt만 있어요. nicepay_client_key.txt도 필요해요.");
    return null;
  }
  if (!/^S2_[A-Za-z0-9]+$/.test(keys.clientKey)) throw new Error("nicepay_client_key.txt는 TEST 상점의 Server 승인 키(S2_)여야 해요.");
  return keys;
}

const PADDLE = {
  clientToken: { env: "SHOP_PADDLE_CLIENT_TOKEN", file: "paddle_client_token.txt", pattern: /^test_[a-zA-Z0-9]{27}$/ },
  apiKey: { env: "SHOP_PADDLE_API_KEY", file: "paddle_api_key.txt", pattern: /^pdl_sdbx_apikey_[A-Za-z0-9_]+$/ },
  priceId: { env: "SHOP_PADDLE_PRICE_ID", file: "paddle_price_id.txt", pattern: /^pri_[a-z\d]{26}$/ },
} as const;

/** 패들 시험용 키. 셋 다 있어야 패들이 켜진다. 실제 판매용 키는 받지 않는다. */
export function readPaddleKeys(env: Env): Record<keyof typeof PADDLE, string> | null {
  const read = reader(env);
  const keys = { clientToken: read(PADDLE.clientToken), apiKey: read(PADDLE.apiKey), priceId: read(PADDLE.priceId) };
  const names = Object.keys(PADDLE) as Array<keyof typeof PADDLE>;
  const missing = names.filter((name) => !keys[name]);
  if (missing.length === names.length) return null;
  if (missing.length) throw new Error(`패들 키가 일부만 있어요. 빠진 것: ${missing.map((name) => PADDLE[name].file).join(", ")}`);
  const wrong = names.filter((name) => !PADDLE[name].pattern.test(keys[name]));
  if (wrong.length) throw new Error(`패들 시험용(sandbox) 값이 아니에요: ${wrong.map((name) => PADDLE[name].file).join(", ")}`);
  return keys;
}
