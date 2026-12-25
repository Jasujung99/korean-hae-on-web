// 포트원 키 읽기. 환경 변수가 먼저고, 없으면 SHOP_KEYS_DIR 폴더의 파일을 본다(내 컴퓨터에서만).
// 셋 다 없으면 가짜 결제창으로 돈다. 일부만 있으면 멈추고 빠진 이름을 알려 준다. 값은 어디에도 찍지 않는다.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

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
