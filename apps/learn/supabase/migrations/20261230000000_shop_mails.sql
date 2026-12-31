-- 자료 판매의 주문 메일. 20261229000000_shop_orders_no_phone.sql 다음에 적용한다.
-- 메일 내용과 받는 주소는 여기에 두지 않는다. 보낼 때 주문에서 만든다.

-- 환불 7일과 다시 받기 1년은 결제한 때부터 센다.
alter table public.shop_orders add column paid_at timestamptz;
update public.shop_orders set paid_at = status_at where status = 'paid';

create table public.shop_mails (
  order_id text not null references public.shop_orders (id) on delete cascade,
  -- order: 주문 확인. refund: 환불 안내(원화만. 달러 환불은 패들이 알린다)
  kind text not null check (kind in ('order', 'refund')),
  environment text not null check (environment in ('test', 'live')),
  -- ready 보내기 전, sending 보내는 중, accepted 메일 서버가 받음(도착은 아님), failed 보내지 못함, unknown 결과 모름, skipped 보낼 필요 없음
  status text not null default 'ready' check (status in ('ready', 'sending', 'accepted', 'failed', 'unknown', 'skipped')),
  attempts integer not null default 0,
  -- 구매자가 '다시 보내기'를 누른 횟수
  resends integer not null default 0,
  created_at timestamptz not null default now(),
  -- 마지막으로 보내기 시작한 때
  tried_at timestamptz,
  -- 서버가 이 메일을 다시 볼 때. 없으면 더 할 일이 없다.
  next_at timestamptz default now(),
  -- 메일 서버의 오류 코드. 구매자 정보는 넣지 않는다.
  code text check (char_length(code) <= 80),
  -- 관리자 알림. due 알려야 함, done 알림
  alert text not null default 'none' check (alert in ('none', 'due', 'done')),
  -- 바꿀 때마다 1씩 늘린다. 읽은 값과 같을 때만 바꿔서 두 곳이 같은 메일을 보내지 않는다.
  version integer not null default 0,
  primary key (order_id, kind)
);
create index shop_mails_next_idx on public.shop_mails (next_at) where next_at is not null;
create index shop_mails_alert_idx on public.shop_mails (created_at) where alert = 'due';

-- 메일에 든 받기 링크. 원문은 메일에만 있고 여기에는 해시만 둔다. 메일을 다시 보내면 줄이 하나 늘고 앞의 링크도 그대로 쓴다.
create table public.shop_links (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  order_id text not null references public.shop_orders (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index shop_links_order_idx on public.shop_links (order_id);

-- 결제됨·환불됨과 '보낼 메일'을 한 번에 남긴다. 서버가 그 사이에 멈춰도 메일이 빠지지 않는다.
create function public.shop_orders_open_mail() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'paid' then
    insert into public.shop_mails (order_id, kind, environment) values (new.id, 'order', new.environment) on conflict do nothing;
  elsif new.status = 'cancelled' and old.status = 'paid' and new.currency = 'KRW' then
    insert into public.shop_mails (order_id, kind, environment) values (new.id, 'refund', new.environment) on conflict do nothing;
  end if;
  return null;
end;
$$;
create trigger shop_orders_open_mail after update of status on public.shop_orders
  for each row when (new.status is distinct from old.status) execute function public.shop_orders_open_mail();

alter table public.shop_mails enable row level security;
alter table public.shop_links enable row level security;
revoke all on table public.shop_mails, public.shop_links from public, anon, authenticated, service_role;
grant select, insert, update on table public.shop_mails to service_role;
grant select, insert on table public.shop_links to service_role;
revoke all on function public.shop_orders_open_mail() from public, anon, authenticated;
