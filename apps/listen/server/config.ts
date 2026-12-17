// 듣기 서버 설정. 비밀값은 환경 변수(운영은 Cloudflare Secrets)로만 받고 화면에 내보내지 않는다.

export type ListenConfig = {
  /** 쓰기 요청 Origin 확인에 쓰는 이 앱의 주소 */
  origin: string | null;
  /** pages.dev처럼 같은 앱을 가리키는 다른 주소 */
  extraOrigins: string[];
  db: { url: string; secretKey: string } | null;
  sessionSecret: string | null;
  ttsApiKey: string | null;
  /** 모든 링크 합 하루 TTS 요청 상한(LISTEN_DAILY_REQUESTS, 기본 60) */
  dailyRequests: number;
};

function readOrigin(name: string, value: string | undefined): string | null {
  const raw = value?.trim() ?? "";
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} must be an absolute http(s) URL`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`${name} must use http or https`);
  if (url.username || url.password) throw new Error(`${name} must not include credentials`);
  return url.origin;
}

function readCount(name: string, value: string | undefined, fallback: number): number {
  const raw = value?.trim() ?? "";
  if (!raw) return fallback;
  const count = Number(raw);
  if (!Number.isInteger(count) || count < 1 || count > 10_000) throw new Error(`${name} must be an integer between 1 and 10000`);
  return count;
}

export function readListenConfig(env: Record<string, string | undefined>): ListenConfig {
  const dbUrl = env.LISTEN_DB_URL?.trim() ?? "";
  const secretKey = env.LISTEN_DB_SECRET_KEY?.trim() ?? "";
  if (Boolean(dbUrl) !== Boolean(secretKey)) throw new Error("LISTEN_DB_URL and LISTEN_DB_SECRET_KEY must be set together");
  let db: ListenConfig["db"] = null;
  if (dbUrl) {
    const url = new URL(dbUrl);
    if (url.protocol !== "https:") throw new Error("LISTEN_DB_URL must use https");
    db = { url: url.origin, secretKey };
  }
  const sessionSecret = env.LISTEN_SESSION_SECRET?.trim() || null;
  if (sessionSecret && sessionSecret.length < 32) throw new Error("LISTEN_SESSION_SECRET must be at least 32 characters");
  const extraOrigins = (env.LISTEN_EXTRA_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => readOrigin("LISTEN_EXTRA_ORIGINS", item))
    .filter((item): item is string => item !== null);
  return {
    origin: readOrigin("LISTEN_APP_ORIGIN", env.LISTEN_APP_ORIGIN),
    extraOrigins,
    db,
    sessionSecret,
    ttsApiKey: env.GEMINI_API_KEY?.trim() || null,
    dailyRequests: readCount("LISTEN_DAILY_REQUESTS", env.LISTEN_DAILY_REQUESTS, 60),
  };
}
