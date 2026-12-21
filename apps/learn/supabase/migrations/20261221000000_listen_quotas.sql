-- 해온 듣기 분량 나누기: 전체 한도(하루 요청·한 달 글자)를 정하고, 링크마다 그 안에서 몫을 나눠 준다.
-- - 전체 한도는 listen_limits 한 행에만 둔다. 소리 앱(몫 정하기)과 듣기 앱(쓰기)이 같은 값을 본다.
-- - 열린 링크들의 몫 합은 전체보다 적어도 되고, 넘게 늘릴 수는 없다(트리거가 막는다).
-- - 이미 있던 함수(listen_reserve_chars, listen_take_request)는 그대로 둔다. 새 듣기 앱이 배포되기 전까지 옛 앱이 쓴다.
-- 적용 순서: 이 마이그레이션 → 두 앱 배포.

create table public.listen_limits (
  -- 행은 하나뿐이다.
  id boolean primary key default true check (id),
  -- 모든 링크 합 하루 TTS 요청 수. 같은 Gemini 키를 쓰는 소리 앱 몫을 남겨 둔다.
  daily_requests integer not null check (daily_requests between 0 and 1000),
  -- 모든 링크 합 한 달(한국 시간) 글자 수
  monthly_chars integer not null check (monthly_chars between 0 and 1000000)
);

insert into public.listen_limits (id, daily_requests, monthly_chars) values (true, 90, 100000);

alter table public.listen_limits enable row level security;
revoke all on table public.listen_limits from public, anon, authenticated;
grant select, update on table public.listen_limits to service_role;

-- 링크마다 하루에 만들 수 있는 횟수(TTS 요청 수). 0이면 잠시 멈춤.
alter table public.listen_invites
  add column daily_requests integer not null default 10 check (daily_requests between 0 and 1000);
alter table public.listen_invites alter column monthly_chars set default 10000;
-- 한 링크 한 달 몫의 옛 상한(100,000자)을 전체 한도와 같은 범위로 넓힌다. 안 그러면 listen_limits를 올려도 그 이상 줄 수 없다.
alter table public.listen_invites
  drop constraint listen_invites_monthly_chars_check,
  add constraint listen_invites_monthly_chars_check check (monthly_chars between 0 and 1000000);

-- 이미 열려 있는 링크에는 하루 몫을 똑같이 나눠 준다(갑자기 줄어 못 쓰는 일이 없게). 한 달 몫은 그대로 둔다.
update public.listen_invites
set daily_requests = 90 / greatest((select count(*)::integer from public.listen_invites as open where open.status = 'active'), 1)
where status = 'active';

-- 링크마다 하루(미국 태평양 날짜)에 쓴 요청 수
create table public.listen_invite_daily (
  invite_id uuid not null references public.listen_invites (id) on delete cascade,
  day date not null,
  requests integer not null default 0 check (requests >= 0),
  primary key (invite_id, day)
);

alter table public.listen_invite_daily enable row level security;
revoke all on table public.listen_invite_daily from public, anon, authenticated;
grant select, insert, update, delete on table public.listen_invite_daily to service_role;

-- 몫을 늘리거나 링크를 열 때, 열린 링크들의 합이 전체를 넘으면 막는다(오류 코드 LQ001).
-- 줄이는 것은 합이 아직 전체보다 많아도 된다. 잠금은 몫을 바꾸는 일끼리만 줄 세운다.
create function public.listen_check_quota()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  total public.listen_limits;
  others_daily bigint;
  others_monthly bigint;
  held_daily integer := 0;
  held_monthly integer := 0;
begin
  if new.status <> 'active' then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    held_daily := old.daily_requests;
    held_monthly := old.monthly_chars;
  end if;
  if new.daily_requests <= held_daily and new.monthly_chars <= held_monthly then
    return new;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('listen_quota'));
  select * into strict total from public.listen_limits;
  select coalesce(sum(i.daily_requests), 0), coalesce(sum(i.monthly_chars), 0)
  into others_daily, others_monthly
  from public.listen_invites as i
  where i.status = 'active' and i.id <> new.id;
  if (new.daily_requests > held_daily and others_daily + new.daily_requests > total.daily_requests)
    or (new.monthly_chars > held_monthly and others_monthly + new.monthly_chars > total.monthly_chars) then
    raise exception 'listen quota over total' using errcode = 'LQ001';
  end if;
  return new;
end;
$$;

revoke all on function public.listen_check_quota() from public, anon, authenticated;
grant execute on function public.listen_check_quota() to service_role;

create trigger listen_invites_check_quota
before insert or update of daily_requests, monthly_chars, status on public.listen_invites
for each row execute function public.listen_check_quota();

-- 소리 하나를 만들기 전에 글자 수와 요청 수를 한꺼번에 잡는다. 하나라도 모자라면 아무것도 세지 않는다.
-- 돌려주는 값: {"ok":true|false,"reason":…,"used":이번 달 쓴 글자,"today":오늘 쓴 횟수}
-- reason: gone(끊긴 링크) · paused(몫이 0) · monthly_limit · daily_limit(내 몫) · monthly_total · daily_total(전체)
-- listen_limits 행을 잠가 여러 요청이 함께 들어와도 전체를 넘지 않는다.
-- 초대 행도 먼저 잠근다. 그 사이 끊기·멈춤이 끼어들지 않고, 학습자 삭제(초대 → 쓴 양 순서로 지움)와 잠금 순서가 같아 서로 막히지 않는다.
create function public.listen_hold(p_invite uuid, p_epoch integer, p_month text, p_day date, p_chars integer)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  total public.listen_limits;
  mine public.listen_invites;
  used integer;
  today integer;
  all_used bigint;
  all_today integer;
  why text;
begin
  if p_day is null or p_epoch is null or p_chars is null or p_chars < 1 or p_chars > 20000
    or p_month is null or p_month !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'listen_hold: bad input' using errcode = '22023';
  end if;
  select * into strict total from public.listen_limits for update;
  select * into mine
  from public.listen_invites as i
  where i.id = p_invite and i.epoch = p_epoch and i.status = 'active'
  for no key update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'gone', 'used', 0, 'today', 0);
  end if;
  select coalesce(sum(u.chars), 0), coalesce(sum(u.chars) filter (where u.invite_id = p_invite), 0)
  into all_used, used
  from public.listen_usage as u
  where u.month = p_month;
  select coalesce(max(d.requests), 0) into today
  from public.listen_invite_daily as d
  where d.invite_id = p_invite and d.day = p_day;
  select coalesce(max(d.requests), 0) into all_today
  from public.listen_daily as d
  where d.day = p_day;

  why := case
    when mine.daily_requests = 0 or mine.monthly_chars = 0 then 'paused'
    when used + p_chars > mine.monthly_chars then 'monthly_limit'
    when today >= mine.daily_requests then 'daily_limit'
    when all_used + p_chars > total.monthly_chars then 'monthly_total'
    when all_today >= total.daily_requests then 'daily_total'
  end;
  if why is not null then
    return jsonb_build_object('ok', false, 'reason', why, 'used', used, 'today', today);
  end if;

  insert into public.listen_usage as u (invite_id, month, chars)
  values (p_invite, p_month, p_chars)
  on conflict (invite_id, month) do update set chars = u.chars + excluded.chars
  returning u.chars into used;
  insert into public.listen_invite_daily as d (invite_id, day, requests)
  values (p_invite, p_day, 1)
  on conflict (invite_id, day) do update set requests = d.requests + 1
  returning d.requests into today;
  insert into public.listen_daily as d (day, requests)
  values (p_day, 1)
  on conflict (day) do update set requests = d.requests + 1;
  update public.listen_invites set last_used_at = now() where id = p_invite;
  return jsonb_build_object('ok', true, 'used', used, 'today', today);
end;
$$;

revoke all on function public.listen_hold(uuid, integer, text, date, integer) from public, anon, authenticated;
grant execute on function public.listen_hold(uuid, integer, text, date, integer) to service_role;
