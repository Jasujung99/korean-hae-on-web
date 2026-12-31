-- 자료 판매 주문에 패들(해외 결제)을 더한다. 20261226000000_shop_orders.sql 다음에 적용한다.
-- amount는 통화의 가장 작은 단위다: KRW는 원, USD는 센트. 세금 때문에 실제 결제액은 다를 수 있다.
-- 패들은 구매자 정보를 자기 결제창에서 받으므로 패들 주문에는 구매자 정보가 없다.

alter table public.shop_orders
  add column currency text not null default 'KRW' check (currency in ('KRW', 'USD')),
  -- 패들 거래 번호. 거래 하나는 주문 하나에만 쓴다.
  add column paddle_id text unique check (paddle_id ~ '^txn_[a-z0-9]{26}$'),
  alter column buyer_name drop not null,
  alter column buyer_email drop not null,
  alter column buyer_phone drop not null,
  add constraint shop_orders_provider_check check (
    (paddle_id is null and currency = 'KRW' and buyer_name is not null and buyer_email is not null and buyer_phone is not null)
    or (paddle_id is not null and currency = 'USD' and buyer_name is null and buyer_email is null and buyer_phone is null)
  );
