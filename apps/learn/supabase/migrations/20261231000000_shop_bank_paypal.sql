-- 자료 판매에 계좌이체(국내)와 페이팔(국외)을 더한다. 20261230000000_shop_mails.sql 다음에 적용한다.
-- 받을 계좌번호와 환불받을 계좌는 여기에 두지 않는다. 접속 IP도 두지 않는다.

alter table public.shop_orders
  -- 계좌이체: 통장에 찍힐 이름과 입금 기한. 기한이 지나면 서버가 expired로 바꾼다. 늦게 입금하면 다시 paid가 될 수 있다.
  add column payer_name text check (octet_length(payer_name) between 1 and 60),
  add column due_at timestamptz,
  -- 페이팔: 주문 번호, 결제(capture) 번호, 구매자 나라. 이름과 페이팔 이메일은 두지 않는다.
  add column paypal_id text unique check (paypal_id ~ '^[A-Z0-9]{1,36}$'),
  add column paypal_capture_id text unique check (paypal_capture_id ~ '^[A-Z0-9]{1,36}$'),
  add column buyer_country text check (buyer_country ~ '^[A-Z]{2}$'),
  -- 파일을 처음 받은 때. 단순 변심 환불이 되는지 볼 때 쓴다.
  add column downloaded_at timestamptz,
  -- 30바이트는 카드 결제창의 제한이다. 계좌이체에는 긴 이름도 받는다.
  drop constraint shop_orders_buyer_name_check,
  add constraint shop_orders_buyer_name_check check (octet_length(buyer_name) between 1 and 60),
  drop constraint shop_orders_status_check,
  add constraint shop_orders_status_check check (status in ('waiting', 'paid', 'failed', 'cancelled', 'mismatch', 'expired')),
  drop constraint shop_orders_provider_check,
  add constraint shop_orders_provider_check check (case
    when channel_key = 'bank' then currency = 'KRW' and buyer_name is not null and buyer_email is not null and payer_name is not null and due_at is not null and paddle_id is null and paypal_id is null
    when channel_key = 'paypal' then currency = 'USD' and buyer_name is null and buyer_email is not null and payer_name is null and due_at is null and paddle_id is null and paypal_id is not null
    when currency = 'USD' then paddle_id is not null and paypal_id is null and payer_name is null and due_at is null and buyer_name is null and buyer_email is null
    else paddle_id is null and paypal_id is null and payer_name is null and due_at is null and buyer_name is not null and buyer_email is not null
  end);
create index shop_orders_due_idx on public.shop_orders (due_at) where status = 'waiting' and due_at is not null;

-- guide: 입금 안내(구매자). notice: 새 주문 알림(관리자)
alter table public.shop_mails
  drop constraint shop_mails_kind_check,
  add constraint shop_mails_kind_check check (kind in ('guide', 'notice', 'order', 'refund'));

-- 계좌이체 주문과 '보낼 메일' 두 통을 한 번에 남긴다.
create function public.shop_orders_open_guide() returns trigger language plpgsql set search_path = '' as $$
begin
  insert into public.shop_mails (order_id, kind, environment) values (new.id, 'guide', new.environment), (new.id, 'notice', new.environment);
  return null;
end;
$$;
create trigger shop_orders_open_guide after insert on public.shop_orders
  for each row when (new.channel_key = 'bank') execute function public.shop_orders_open_guide();

-- 주문을 너무 많이 넣지 못하게 셀 때 쓴다. 이메일이 주소(URL) 기록에 남지 않게 함수로 부른다.
create function public.shop_recent_orders(p_environment text, p_email text, p_since timestamptz)
returns table (mine integer, everyone integer) language sql stable set search_path = '' as $$
  select (count(*) filter (where lower(buyer_email) = lower(p_email)))::integer, count(*)::integer
  from public.shop_orders where environment = p_environment and created_at >= p_since;
$$;

-- 개인정보처리방침의 보관 기간: 결제하지 않은 주문은 30일, 돈이 오간 주문은 5년.
create function public.shop_order_is_old(o public.shop_orders) returns boolean language sql stable set search_path = '' as $$
  select case
    when o.paid_at is not null then o.paid_at < now() - interval '5 years'
    when o.status = 'mismatch' then o.status_at < now() - interval '5 years'
    else o.created_at < now() - interval '30 days'
  end;
$$;
create function public.shop_old_orders(p_environment text) returns setof text language sql stable set search_path = '' as $$
  select o.id from public.shop_orders o where o.environment = p_environment and public.shop_order_is_old(o) order by o.created_at limit 3;
$$;
-- 서버에는 지우기 권한이 없다. 이 함수로 보관 기간이 끝난 주문만 지운다. 메일 기록과 링크도 함께 지워진다.
create function public.shop_purge_order(p_environment text, p_id text) returns boolean language sql security definer set search_path = '' as $$
  with gone as (delete from public.shop_orders o where o.environment = p_environment and o.id = p_id and public.shop_order_is_old(o) returning 1)
  select exists (select 1 from gone);
$$;

revoke all on function public.shop_orders_open_guide(), public.shop_recent_orders(text, text, timestamptz), public.shop_order_is_old(public.shop_orders), public.shop_old_orders(text), public.shop_purge_order(text, text) from public, anon, authenticated;
grant execute on function public.shop_recent_orders(text, text, timestamptz), public.shop_order_is_old(public.shop_orders), public.shop_old_orders(text), public.shop_purge_order(text, text) to service_role;
