-- #14 교사 로그인·초대 시도 제한을 isolate 밖으로 세기 위한 초안.
-- 어린이 앱과 같은 데이터베이스이므로 phoneme_ 접두사 객체만 추가한다.
-- 기존 테이블·정책·역할 함수는 바꾸지 않고, 외래 키도 만들지 않는다.
-- 2026-12-04 사용자 승인 뒤 운영 데이터베이스에 적용했다(supabase db push).

create table public.phoneme_rate_limits (
  key text not null check (char_length(key) between 1 and 200),
  window_start timestamptz not null,
  count integer not null check (count >= 1),
  primary key (key, window_start)
);

-- 기본 키 (key, window_start)는 카운트 upsert의 충돌 대상이다.
-- window_start만으로 오래된 행을 지울 때는 이 키가 왼쪽 열부터라 쓰이지 않는다.
create index phoneme_rate_limits_window_start_idx
  on public.phoneme_rate_limits (window_start);

alter table public.phoneme_rate_limits enable row level security;

-- 정책은 두지 않는다. RLS가 켜져 있고 정책이 없으면 anon·authenticated는 행을 보지 못한다.
-- 표 권한은 역할이 표에 닿을 수 있는지, RLS는 어떤 행인지라 둘 다 둔다.
-- 예전 기본값처럼 anon·authenticated에 권한이 열리는 프로젝트도 막는다.
-- 2026-10-30 이후 새 표는 Data API에 자동으로 열리지 않을 수 있어, secret 키 역할에는 명시적으로 준다.
revoke all on table public.phoneme_rate_limits from public, anon, authenticated;
grant select, insert, update, delete on table public.phoneme_rate_limits to service_role;

-- 같은 (key, window_start)가 동시에 들어와도 한 행의 count만 1 증가한다.
-- excluded.count는 넣으려던 값(항상 1)이다. 그걸 쓰면 2에서 멈추거나 1로 덮인다.
-- 이미 있는 행의 count에 1을 더한다.
--
-- security invoker: 호출한 역할의 권한으로 실행한다. 기본값이기도 하다.
-- Supabase service_role(서버 secret 키)는 RLS를 우회하고, 위에서 준 insert·update로 이 쓰기가 된다.
-- security definer는 함수 소유자 권한으로 RLS를 넘긴다. 실행 권한만 새면 쓰기가 된다.
-- invoker로 두면 실행 권한이 실수로 anon에 돌아가도, 거둔 표 권한과 정책 없음이 다시 막는다.
-- search_path는 빈 문자열로 고정하고 표 이름은 public으로 적는다.
-- 호출자 search_path에 있는 다른 객체가 이 이름 자리에 끼지 않게 한다.
-- 창 시작 시각은 서버가 이미 맞춰서 넘긴다. 여기서 자르지 않는다. 시각이 조금만 달라도 다른 행이다.
create function public.phoneme_hit_rate_limit(p_key text, p_window_start timestamptz)
returns integer
language sql
volatile
security invoker
set search_path = ''
as $$
  insert into public.phoneme_rate_limits (key, window_start, count)
  values (p_key, p_window_start, 1)
  on conflict (key, window_start)
  do update set count = public.phoneme_rate_limits.count + 1
  returning count;
$$;

-- 새 함수는 public에 execute가 기본으로 열린다. public만 거두면 anon·authenticated에
-- 직접 준 권한이 남을 수 있어 둘 다 거둔다. 서버 secret 역할만 실행한다.
revoke all on function public.phoneme_hit_rate_limit(text, timestamptz) from public, anon, authenticated;
grant execute on function public.phoneme_hit_rate_limit(text, timestamptz) to service_role;

-- 오래된 행 정리. 카운트 함수 안에 넣지 않는다.
-- 같은 함수에서 delete가 실패하면 방금 올린 count까지 롤백되고,
-- 로그인·초대 요청이 여러 행을 지우는 잠금을 기다린다.
-- pg_cron 같은 확장은 켜지 않는다. 공유 데이터베이스에 확장을 더하지 않기 위해서다.
-- 서버가 secret 키로 가끔 호출한다. p_before보다 이른 window_start만 지운다.
-- now()를 넘기면 현재 창까지 사라져 제한이 풀린다. 활성 창보다 충분히 이전 시각을 넘긴다.
-- 한 번에 최대 5000행(기본 1000)만 지워 잠금을 짧게 유지한다. null 시각은 아무것도 지우지 않는다.
create function public.phoneme_purge_rate_limits(p_before timestamptz, p_limit integer default 1000)
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  deleted_count integer;
  batch_limit integer;
begin
  batch_limit := least(greatest(coalesce(p_limit, 1000), 1), 5000);
  with doomed as (
    select rate_limits.key, rate_limits.window_start
    from public.phoneme_rate_limits as rate_limits
    where rate_limits.window_start < p_before
    order by rate_limits.window_start
    limit batch_limit
  ),
  deleted as (
    delete from public.phoneme_rate_limits as rate_limits
    using doomed
    where rate_limits.key = doomed.key
      and rate_limits.window_start = doomed.window_start
    returning 1
  )
  select count(*)::integer into deleted_count from deleted;
  return coalesce(deleted_count, 0);
end;
$$;

revoke all on function public.phoneme_purge_rate_limits(timestamptz, integer) from public, anon, authenticated;
grant execute on function public.phoneme_purge_rate_limits(timestamptz, integer) to service_role;
