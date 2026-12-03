// 토큰 만들기·해시, 교사 비밀번호 확인.
// 초대·기기·교사 세션 토큰은 원문을 저장하지 않고 서버 비밀값으로 만든 HMAC만 저장한다.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

export function makeHasher(secret: string) {
  if (secret.length < 32) throw new Error("LEARN_SESSION_SECRET must be at least 32 characters");
  return (purpose: "invite" | "device" | "teacher" | "claim" | "rate", value: string) =>
    createHmac("sha256", secret).update(`${purpose}:${value}`).digest("hex");
}

export type Hasher = ReturnType<typeof makeHasher>;

/** 같은 초대·같은 claim 키에서는 같은 기기 토큰이 나온다. 응답을 잃고 다시 눌러도 같은 세션을 돌려준다. */
export function deviceTokenFor(secret: string, inviteHash: string, claimKey: string): string {
  return createHmac("sha256", secret).update(`device-token:${inviteHash}:${claimKey}`).digest("base64url");
}

export function sameText(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export type TeacherAuth = {
  /** 이메일·비밀번호가 맞으면 auth.users의 id를 돌려준다. 비밀번호는 저장하거나 기록하지 않는다. */
  signIn(email: string, password: string): Promise<string | null>;
};

export function supabaseTeacherAuth(config: { url: string; publishableKey: string }, fetcher: typeof fetch = fetch): TeacherAuth {
  return {
    async signIn(email, password) {
      const response = await fetcher(`${config.url.replace(/\/$/, "")}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { apikey: config.publishableKey, "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { user?: { id?: unknown } };
      return typeof body.user?.id === "string" ? body.user.id : null;
    },
  };
}

export function memoryTeacherAuth(accounts: Array<{ email: string; password: string; userId: string }>): TeacherAuth {
  return {
    async signIn(email, password) {
      const row = accounts.find((item) => item.email === email.trim().toLowerCase());
      return row && sameText(row.password, password) ? row.userId : null;
    },
  };
}

/** 로그인 시도 제한: 같은 주소에서 10분에 10번까지. */
export function createAttemptLimiter(limit = 10, windowMs = 10 * 60_000, now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  return (key: string): boolean => {
    const since = now() - windowMs;
    const list = (hits.get(key) ?? []).filter((time) => time > since);
    if (list.length >= limit) {
      hits.set(key, list);
      return false;
    }
    list.push(now());
    hits.set(key, list);
    // 운영에서는 이 메모리가 오래 남는다. 주소가 많이 쌓이면 지난 것을 치운다.
    if (hits.size > 5000) {
      for (const [other, times] of hits) if (!times.some((time) => time > since)) hits.delete(other);
    }
    return true;
  };
}

export type SharedRateStore = {
  /** (key, 창 시작)의 횟수를 1 올리고 올린 뒤의 값을 돌려준다. */
  hitRateLimit?(key: string, windowStart: string): Promise<number>;
  /** 이 시각보다 앞선 창을 지운다. */
  purgeRateLimits?(before: string): Promise<void>;
};

/**
 * 서버 전체에서 세는 시도 제한.
 * - 메모리 제한을 먼저 본다. 거기서 막히면 DB를 부르지 않는다.
 * - DB 횟수는 정해진 창(10분) 단위로 센다. DB가 안 되면 메모리 제한만으로 판단한다.
 * - 주소는 그대로 저장하지 않고 서버 비밀값으로 만든 HMAC만 key에 넣는다.
 */
export function createSharedAttemptLimiter(options: {
  scope: "login" | "invite";
  store: SharedRateStore;
  hash: Hasher;
  limit?: number;
  windowMs?: number;
  now?: () => number;
}) {
  const { scope, store, hash, limit = 10, windowMs = 10 * 60_000, now = Date.now } = options;
  const local = createAttemptLimiter(limit, windowMs, now);
  return async (address: string): Promise<boolean> => {
    if (!local(address)) return false;
    if (!store.hitRateLimit) return true;
    const start = Math.floor(now() / windowMs) * windowMs;
    let count: number;
    try {
      count = await store.hitRateLimit(`${scope}:${hash("rate", address)}`, new Date(start).toISOString());
    } catch {
      return true;
    }
    if (!Number.isFinite(count)) return true;
    // 새 주소가 창을 처음 열 때만 가끔 하루 지난 창을 치운다. 실패해도 요청은 그대로 간다.
    if (count === 1 && Math.random() < 0.05) {
      await store.purgeRateLimits?.(new Date(start - 24 * 60 * 60_000).toISOString()).catch(() => {});
    }
    return count <= limit;
  };
}
