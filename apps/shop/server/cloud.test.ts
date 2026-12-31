// 운영 서버의 설정과 DB에 보내는 요청의 모양
import { expect, it } from "vitest";
import type { ShopView } from "../shared/api.ts";
import { businessNames } from "../shared/business.ts";
import { createCloudShop } from "./cloud.ts";
import { createSupabaseOrderRepo } from "./supabase-orders.ts";

const SITE = "https://shop.example";
const env = {
  SHOP_FILES: { get: async () => null },
  SHOP_ENV: "live", SHOP_SITE: SITE, SHOP_OPEN: "bank", SHOP_DB_URL: "https://db.example", SHOP_DB_SECRET_KEY: "db-secret", SHOP_MAIL_API_KEY: "mail-key",
  SHOP_ALERT_URL: "https://script.google.com/x", SHOP_KEEP_SECRET: "k".repeat(32),
  SHOP_BUSINESS: JSON.stringify(Object.fromEntries(businessNames.map((name) => [name, "값"]))),
  SHOP_ACCOUNT: JSON.stringify({ bank: "○○은행", number: "000-0000-0000", holder: "예금주님" }),
};
const paypalKeys = { SHOP_PAYPAL_CLIENT_ID: "client", SHOP_PAYPAL_SECRET: "pp-secret" };
const shopWith = async (over: Record<string, string> = {}) => (await (await createCloudShop({ ...env, ...over }).request("/api/shop")).json()) as ShopView;

it("SHOP_OPEN에 적은 방법만 열고, 페이팔 키가 없어도 계좌이체는 열린다", async () => {
  const bank = await shopWith();
  expect(bank).toMatchObject({ mode: "live", channels: [{ id: "bank", kind: "bank" }] });
  expect(bank.paypal).toBeUndefined();
  expect((await shopWith({ SHOP_OPEN: "bank,paypal" })).channels.map(({ id }) => id)).toEqual(["bank"]);
  const both = await shopWith({ SHOP_OPEN: "bank, paypal", ...paypalKeys });
  expect(both.channels.map(({ id }) => id)).toEqual(["bank", "paypal"]);
  expect(both.paypal).toEqual({ clientId: "client", sandbox: false });
  expect((await shopWith({ SHOP_ENV: "test", SHOP_OPEN: "paypal", ...paypalKeys })).paypal).toEqual({ clientId: "client", sandbox: true });
  expect(JSON.stringify(both)).not.toMatch(/db-secret|mail-key|pp-secret|kkkk|000-0000/);
});

it("SHOP_OPEN이 none이면 주문을 받지 않는다", async () => {
  const shop = createCloudShop({ ...env, SHOP_OPEN: "none", ...paypalKeys });
  expect(((await (await shop.request("/api/shop")).json()) as ShopView).channels).toEqual([]);
  for (const channel of ["bank", "paypal", undefined]) {
    const response = await shop.request("/api/orders", { method: "POST", headers: { origin: SITE, "content-type": "application/json" }, body: JSON.stringify({ productId: "hangul-workbook", channel, name: "김하늘", payer: "김하늘", email: "a@b.kr" }) });
    expect([response.status, await response.json()]).toEqual([400, { error: "no_channel" }]);
  }
});

it.each<[string, Record<string, string>]>([
  ...["SHOP_ENV", "SHOP_SITE", "SHOP_DB_URL", "SHOP_DB_SECRET_KEY", "SHOP_MAIL_API_KEY", "SHOP_ALERT_URL", "SHOP_KEEP_SECRET", "SHOP_BUSINESS", "SHOP_ACCOUNT"].map((name): [string, Record<string, string>] => [`${name}이 없으면`, { [name]: "" }]),
  ["정리 비밀값이 짧으면", { SHOP_KEEP_SECRET: "short" }],
  ["페이팔 키가 하나만 있으면", { SHOP_PAYPAL_CLIENT_ID: "client" }],
])("%s 시작하지 않는다", (_name, over) => {
  expect(() => createCloudShop({ ...env, ...over })).toThrow();
});

it("기한, 페이팔, 보관 기간을 보는 요청은 그 환경의 맞는 주문만 고르고, 이메일을 주소에 남기지 않는다", async () => {
  const calls: string[] = [];
  const repo = createSupabaseOrderRepo({ url: "https://db.test", secretKey: "s", environment: "live" }, (async (url: string, init: RequestInit) => {
    calls.push(`${init.method} ${url.replace("https://db.test/rest/v1/", "").replace(/&select=[\w,]+/, "")}${init.body ? ` ${init.body}` : ""}`);
    return Response.json([]);
  }) as typeof fetch);
  const now = new Date("2027-01-04T05:20:00Z");
  await repo.expire(now);
  await repo.unsettled(now);
  await repo.findByPayPal("5O190127TN364715T");
  await repo.recent("a@b.kr", now);
  await repo.outdated();
  await repo.purge("haeon-20270104-0123456789abcdef");
  expect(calls).toEqual([
    'PATCH shop_orders?environment=eq.live&channel_key=eq.bank&status=eq.waiting&due_at=lt.2027-01-04T05:20:00.000Z {"status":"expired","status_at":"2027-01-04T05:20:00.000Z"}',
    "GET shop_orders?environment=eq.live&channel_key=eq.paypal&status=eq.waiting&or=(created_at.gte.2027-01-04T04:20:00.000Z,paypal_capture_id.not.is.null)&order=created_at.desc&limit=2",
    "GET shop_orders?environment=eq.live&or=(paypal_id.eq.5O190127TN364715T,paypal_capture_id.eq.5O190127TN364715T)&limit=1",
    'POST rpc/shop_recent_orders {"p_environment":"live","p_email":"a@b.kr","p_since":"2027-01-04T05:20:00.000Z"}',
    'POST rpc/shop_old_orders {"p_environment":"live"}',
    'POST rpc/shop_purge_order {"p_environment":"live","p_id":"haeon-20270104-0123456789abcdef"}',
  ]);
  // 모양이 다른 번호는 DB에 묻지 않는다.
  expect(await repo.findByPayPal("x),status.eq.paid")).toBeNull();
  expect(calls).toHaveLength(6);
});
