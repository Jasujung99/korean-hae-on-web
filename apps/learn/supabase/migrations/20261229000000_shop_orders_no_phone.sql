-- 자료 판매 주문에서 휴대폰 번호를 없앤다. 20261226010000_shop_orders_paddle.sql 다음에 적용한다.
-- 나이스페이 포스타트 결제창에는 번호가 필요하지 않아 받지 않는다. 이미 받은 번호가 있으면 함께 지워진다.

alter table public.shop_orders
  drop constraint shop_orders_provider_check,
  drop column buyer_phone,
  add constraint shop_orders_provider_check check (
    (paddle_id is null and currency = 'KRW' and buyer_name is not null and buyer_email is not null)
    or (paddle_id is not null and currency = 'USD' and buyer_name is null and buyer_email is null)
  );
