-- 해온 듣기(listen.haeonkorean.com) 초대 링크·달 한도·저장한 목소리.
-- 어린이 앱·소리 앱과 같은 데이터베이스이므로 listen_ 접두사 객체만 추가한다.
-- 기존 표·정책·함수는 바꾸지 않는다. phoneme_teachers는 만든 교사를 가리키는 외래 키로만 읽는다.
-- 들을 글은 저장하지 않는다. 링크 토큰도 원문 없이 SHA-256 해시만 둔다.

create table public.listen_invites (
  id uuid primary key default gen_random_uuid(),
  -- 교사가 붙인 이름(받는 사람). 학습자 화면에는 보이지 않는다.
  label text not null check (char_length(label) between 1 and 40),
  -- sha256('listen-invite:' || 토큰) 16진수. 소리 앱(만들기)과 듣기 앱(확인)이 같은 식을 쓴다.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  -- 링크를 새로 만들 때마다 1씩 오른다. 듣기 앱 기기 쿠키에 들어가, 옛 링크로 연 기기를 끊는다.
  epoch integer not null default 1 check (epoch >= 1),
  -- 한 달(한국 시간)에 소리로 만들 수 있는 글자 수(띄어쓰기 뺌).
  monthly_chars integer not null default 15000 check (monthly_chars between 0 and 100000),
  status text not null default 'active' check (status in ('active', 'revoked')),
  created_by uuid references public.phoneme_teachers (user_id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_used_at timestamptz
);

create index listen_invites_created_by_idx on public.listen_invites (created_by, created_at);

create table public.listen_usage (
  invite_id uuid not null references public.listen_invites (id) on delete cascade,
  -- 'YYYY-MM' 한국 시간 달
  month text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  chars integer not null default 0 check (chars >= 0),
  primary key (invite_id, month)
);

create table public.listen_voices (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null references public.listen_invites (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 30),
  -- {"g":0,"a":1,"s":1,"adj":[0,0,0,0]} 번호만. 서버가 모양을 확인하고 넣는다.
  recipe jsonb not null check (jsonb_typeof(recipe) = 'object' and octet_length(recipe::text) <= 200),
  created_at timestamptz not null default now()
);

create index listen_voices_invite_idx on public.listen_voices (invite_id, created_at);

alter table public.listen_invites enable row level security;
alter table public.listen_usage enable row level security;
alter table public.listen_voices enable row level security;

-- 정책은 두지 않는다. RLS가 켜져 있고 정책이 없으면 anon·authenticated는 행을 보지 못한다.
-- 2026-10-30 이후 새 표는 Data API에 자동으로 열리지 않을 수 있어, 서버 secret 키 역할에는 명시적으로 준다.
revoke all on table public.listen_invites from public, anon, authenticated;
revoke all on table public.listen_usage from public, anon, authenticated;
revoke all on table public.listen_voices from public, anon, authenticated;
grant select, insert, update, delete on table public.listen_invites to service_role;
grant select, insert, update, delete on table public.listen_usage to service_role;
grant select, insert, update, delete on table public.listen_voices to service_role;

-- 글자 수 잡기. 한도 안이면 더한 뒤 값을, 넘거나 끊긴 링크면 -1을 돌려준다.
-- update … where chars + p_chars <= 한도 는 한 행 잠금 안에서 다시 판단되므로, 동시에 들어와도 한도를 넘지 않는다.
-- security invoker·빈 search_path는 phoneme_hit_rate_limit과 같은 까닭이다(20261204000000 참고).
create function public.listen_reserve_chars(p_invite uuid, p_epoch integer, p_month text, p_chars integer)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  monthly integer;
  used integer;
begin
  if p_chars is null or p_chars < 1 or p_chars > 20000 or p_month !~ '^[0-9]{4}-[0-9]{2}$' then
    return -1;
  end if;
  select invites.monthly_chars into monthly
  from public.listen_invites as invites
  where invites.id = p_invite and invites.epoch = p_epoch and invites.status = 'active';
  if monthly is null then
    return -1;
  end if;
  insert into public.listen_usage (invite_id, month, chars)
  values (p_invite, p_month, 0)
  on conflict (invite_id, month) do nothing;
  update public.listen_usage as u
  set chars = u.chars + p_chars
  where u.invite_id = p_invite
    and u.month = p_month
    and u.chars + p_chars <= monthly
  returning u.chars into used;
  if used is null then
    return -1;
  end if;
  update public.listen_invites set last_used_at = now() where id = p_invite;
  return used;
end;
$$;

-- 소리를 만들지 못했을 때 되돌린다. 0 밑으로 내려가지 않는다.
create function public.listen_refund_chars(p_invite uuid, p_month text, p_chars integer)
returns integer
language sql
volatile
security invoker
set search_path = ''
as $$
  update public.listen_usage as u
  set chars = greatest(u.chars - greatest(coalesce(p_chars, 0), 0), 0)
  where u.invite_id = p_invite and u.month = p_month
  returning u.chars;
$$;

-- 목소리 저장. 링크 하나에 20개까지. 초대 행을 잠가 동시에 눌러도 20개를 넘지 않는다.
create function public.listen_add_voice(p_invite uuid, p_epoch integer, p_name text, p_recipe jsonb)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  saved integer;
  added public.listen_voices;
begin
  perform 1 from public.listen_invites as invites
  where invites.id = p_invite and invites.epoch = p_epoch and invites.status = 'active'
  for update;
  if not found then
    return null;
  end if;
  select count(*) into saved from public.listen_voices as voices where voices.invite_id = p_invite;
  if saved >= 20 then
    return null;
  end if;
  insert into public.listen_voices (invite_id, name, recipe)
  values (p_invite, p_name, p_recipe)
  returning * into added;
  return jsonb_build_object('id', added.id, 'name', added.name, 'recipe', added.recipe);
end;
$$;

revoke all on function public.listen_reserve_chars(uuid, integer, text, integer) from public, anon, authenticated;
revoke all on function public.listen_refund_chars(uuid, text, integer) from public, anon, authenticated;
revoke all on function public.listen_add_voice(uuid, integer, text, jsonb) from public, anon, authenticated;
grant execute on function public.listen_reserve_chars(uuid, integer, text, integer) to service_role;
grant execute on function public.listen_refund_chars(uuid, text, integer) to service_role;
grant execute on function public.listen_add_voice(uuid, integer, text, jsonb) to service_role;

-- 하루 TTS 요청 상한(모든 링크 합). Gemini 키는 소리 앱과 같아 하루 요청 수 한도를 나눠 쓴다.
-- 듣기 앱이 그중 정해진 수(서버 설정)만 쓰도록, 미국 태평양 날짜(Gemini가 하루를 끊는 기준)마다 센다.
-- isolate 메모리 제한기와 달리 여러 isolate가 함께 센다.
create table public.listen_daily (
  day date primary key,
  requests integer not null default 0 check (requests >= 0)
);

alter table public.listen_daily enable row level security;
revoke all on table public.listen_daily from public, anon, authenticated;
grant select, insert, update, delete on table public.listen_daily to service_role;

-- 한 번 쓸 수 있으면 true. 상한에 닿았으면 false.
create function public.listen_take_request(p_day date, p_max integer)
returns boolean
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  taken integer;
begin
  if p_day is null or p_max is null or p_max < 1 then
    return false;
  end if;
  insert into public.listen_daily (day, requests)
  values (p_day, 0)
  on conflict (day) do nothing;
  update public.listen_daily as d
  set requests = d.requests + 1
  where d.day = p_day and d.requests < p_max
  returning d.requests into taken;
  return taken is not null;
end;
$$;

revoke all on function public.listen_take_request(date, integer) from public, anon, authenticated;
grant execute on function public.listen_take_request(date, integer) to service_role;
