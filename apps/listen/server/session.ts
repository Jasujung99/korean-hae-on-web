// 초대 링크 토큰과 기기 쿠키.
// - 링크 토큰은 원문을 저장하지 않고 SHA-256 해시만 DB에 둔다. 토큰은 32바이트 난수라 해시만으로 거꾸로 찾을 수 없다.
//   소리 앱(교사 화면)이 링크를 만들고 이 앱이 확인하므로, 두 앱이 비밀값을 나누지 않도록 HMAC 대신 SHA-256을 쓴다.
// - 기기 쿠키는 초대 id와 세대(epoch)에 이 앱의 비밀값으로 서명한 값이다. 링크를 새로 만들면 세대가 올라가 옛 쿠키가 끊긴다.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Recipe } from "../shared/voices.ts";

export const SESSION_COOKIE = "listen_session";

/** HTTPS 운영에서는 __Host- 접두사를 붙여, 다른 하위 도메인이 같은 이름의 쿠키로 가리지 못하게 한다. */
export function sessionCookieName(secure: boolean): string {
  return secure ? `__Host-${SESSION_COOKIE}` : SESSION_COOKIE;
}
export const SESSION_TTL_MS = 180 * 24 * 60 * 60_000;
export const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function tokenHash(token: string): string {
  return createHash("sha256").update(`listen-invite:${token}`).digest("hex");
}

function sign(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(`listen-session:${payload}`).digest("base64url");
}

export function makeSessionValue(secret: string, inviteId: string, epoch: number, now: Date): string {
  const payload = `${inviteId}.${epoch}.${Math.floor(now.getTime() / 1000)}`;
  return `${payload}.${sign(secret, payload)}`;
}

/** 보관 표: 이 부분을 방금 만들게 해 준 요청에만 준다. 표가 있어야 소리를 올릴 수 있어, 보관하는 양이 만든 양을 넘지 못한다. */
export type SaveTicket = { inviteId: string; workId: string; index: number; recipe: Recipe };
export const TICKET_TTL_MS = 24 * 60 * 60_000;

function signTicket(secret: string, payload: string): string {
  return createHmac("sha256", secret).update(`listen-save:${payload}`).digest("base64url");
}

export function makeTicket(secret: string, ticket: SaveTicket, now: Date): string {
  const payload = Buffer.from(JSON.stringify([ticket.inviteId, ticket.workId, ticket.index, ticket.recipe, now.getTime()])).toString("base64url");
  return `${payload}.${signTicket(secret, payload)}`;
}

export function readTicket(secret: string, value: string | undefined, now: Date): SaveTicket | null {
  if (!value || value.length > 600) return null;
  const [payload, signature, extra] = value.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  const expected = Buffer.from(signTicket(secret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [inviteId, workId, index, recipe, issued] = JSON.parse(Buffer.from(payload, "base64url").toString()) as [string, string, number, Recipe, number];
  if (now.getTime() - issued > TICKET_TTL_MS) return null;
  return { inviteId, workId, index, recipe };
}

export type SessionClaim = { inviteId: string; epoch: number };

export function readSessionValue(secret: string, value: string | undefined, now: Date): SessionClaim | null {
  if (!value || value.length > 200) return null;
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const [inviteId, epochText, issuedText, signature] = parts as [string, string, string, string];
  if (!UUID.test(inviteId) || !/^\d{1,9}$/.test(epochText) || !/^\d{1,12}$/.test(issuedText)) return null;
  const expected = Buffer.from(sign(secret, `${inviteId}.${epochText}.${issuedText}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const issuedMs = Number(issuedText) * 1000;
  if (issuedMs > now.getTime() + 60_000 || now.getTime() - issuedMs > SESSION_TTL_MS) return null;
  return { inviteId, epoch: Number(epochText) };
}
