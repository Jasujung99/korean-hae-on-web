-- 해온 자료 판매(shop.haeonkorean.com 예정)의 주문.
-- 소리 앱·듣기 앱과 같은 데이터베이스이므로 shop_ 접두사 객체만 추가한다. 기존 표·정책·함수는 바꾸지 않는다.
-- 카드 정보는 이 앱에 오지 않으므로 여기에도 없다. 구매자 정보는 결제창과 문의 응대에 쓴다.

create table public.shop_orders (
  -- 포트원 paymentId와 같다. 주문 하나에 결제 하나.
  id text primary key check (id ~ '^haeon-[0-9]{8}-[0-9a-f]{16}$'),
  environment text not null check (environment in ('test', 'live')),
  product_id text not null check (char_length(product_id) between 1 and 60),
  -- 주문할 때의 상품 이름과 가격(원). 나중에 상품이 바뀌어도 주문은 그대로 남는다.
  name text not null check (char_length(name) between 1 and 60),
  amount integer not null check (amount > 0),
  -- 결제창을 연 포트원 채널. 다른 채널로 결제된 것은 받지 않는다.
  channel_key text not null,
  buyer_name text not null check (octet_length(buyer_name) between 1 and 30),
  buyer_email text not null check (char_length(buyer_email) between 3 and 254),
  buyer_phone text not null check (buyer_phone ~ '^0[0-9]{8,10}$'),
  -- 주문한 브라우저 쿠키의 해시. 쿠키 원문은 두지 않는다.
  owner_hash text not null check (owner_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'waiting' check (status in ('waiting', 'paid', 'failed', 'cancelled', 'mismatch')),
  created_at timestamptz not null default now(),
  -- 상태가 마지막으로 바뀐 때
  status_at timestamptz not null default now()
);

create index shop_orders_created_idx on public.shop_orders (created_at);

-- 정책은 두지 않는다. RLS가 켜져 있고 정책이 없으면 anon·authenticated는 행을 보지 못한다. 서버의 secret 키만 쓴다.
-- 거래 기록이므로 서버에도 지우기 권한은 주지 않는다.
alter table public.shop_orders enable row level security;
revoke all on table public.shop_orders from public, anon, authenticated, service_role;
grant select, insert, update on table public.shop_orders to service_role;
