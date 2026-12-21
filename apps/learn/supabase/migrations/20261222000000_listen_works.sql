-- 해온 듣기 작업 내역: 만든 글과 소리를 학습자가 지울 때까지 둔다. 다시 듣고 파일로 받을 수 있다.
-- - 글은 이 표에, 소리(부분마다 MP3)는 Cloudflare R2(haeon-listen-audio, works/<초대>/<작업>/<부분>.mp3)에 둔다.
-- - 내역은 초대 링크에 묶인다. 선생님 화면은 이 표들을 읽지 않는다.
-- - 작업이 지워지면(학습자가 지움, 사람 삭제로 함께 지워짐, 끊은 지 30일) 트리거가 지울 소리 자리를 listen_audio_trash에 적고,
--   듣기 앱이 R2에서 지운 뒤 그 줄을 없앤다. R2 삭제가 한 번 실패해도 소리가 남지 않는다.
-- 이미 있는 표와 함수는 바꾸지 않는다. 적용 순서: 이 마이그레이션 → 듣기 앱 배포.

create table public.listen_works (
  id uuid primary key default gen_random_uuid(),
  invite_id uuid not null references public.listen_invites (id) on delete cascade,
  -- 글의 첫 문장
  title text not null check (char_length(title) between 1 and 200),
  text text not null check (char_length(text) between 1 and 60000),
  -- 나눈 부분들 [{"t":글,"s":장면 시작,"c":띄어쓰기 뺀 글자 수}]. 나누는 규칙이 바뀌어도 만든 소리와 어긋나지 않게 함께 둔다.
  parts jsonb not null check (jsonb_typeof(parts) = 'array'),
  part_count integer not null check (part_count between 1 and 10000),
  chars integer not null check (chars between 1 and 10000),
  -- 마지막으로 쓴 목소리 조합
  recipe jsonb not null check (jsonb_typeof(recipe) = 'object' and octet_length(recipe::text) <= 200),
  created_at timestamptz not null default now()
);

create index listen_works_invite_idx on public.listen_works (invite_id, created_at desc);

-- 보관한 부분. 줄이 있으면 R2에 그 소리가 있다.
create table public.listen_work_parts (
  work_id uuid not null references public.listen_works (id) on delete cascade,
  idx integer not null check (idx >= 0),
  recipe jsonb not null check (jsonb_typeof(recipe) = 'object' and octet_length(recipe::text) <= 200),
  chars integer not null check (chars >= 0),
  -- 64kbps 고정이라 길이(초)는 bytes / 8000 이다.
  bytes integer not null check (bytes > 0),
  made_at timestamptz not null default now(),
  primary key (work_id, idx)
);

create table public.listen_audio_trash (
  prefix text primary key,
  created_at timestamptz not null default now()
);

alter table public.listen_works enable row level security;
alter table public.listen_work_parts enable row level security;
alter table public.listen_audio_trash enable row level security;
revoke all on table public.listen_works from public, anon, authenticated;
revoke all on table public.listen_work_parts from public, anon, authenticated;
revoke all on table public.listen_audio_trash from public, anon, authenticated;
grant select, insert, update, delete on table public.listen_works to service_role;
grant select, insert, update, delete on table public.listen_work_parts to service_role;
grant select, insert, update, delete on table public.listen_audio_trash to service_role;

create function public.listen_trash_work()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  insert into public.listen_audio_trash (prefix)
  values ('works/' || old.invite_id || '/' || old.id || '/')
  on conflict (prefix) do nothing;
  return old;
end;
$$;

create trigger listen_works_trash
after delete on public.listen_works
for each row execute function public.listen_trash_work();

-- 새 작업. 링크 하나에 500개까지. 초대 행을 잠가 동시에 들어와도 넘지 않는다. 끊긴 링크거나 가득 찼으면 null.
create function public.listen_add_work(
  p_invite uuid, p_epoch integer, p_title text, p_text text, p_parts jsonb, p_chars integer, p_recipe jsonb
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  added public.listen_works;
begin
  perform 1 from public.listen_invites as i
  where i.id = p_invite and i.epoch = p_epoch and i.status = 'active'
  for no key update;
  if not found or (select count(*) from public.listen_works as w where w.invite_id = p_invite) >= 500 then
    return null;
  end if;
  insert into public.listen_works (invite_id, title, text, parts, part_count, chars, recipe)
  values (p_invite, p_title, p_text, p_parts, jsonb_array_length(p_parts), p_chars, p_recipe)
  returning * into added;
  return jsonb_build_object('id', added.id, 'created_at', added.created_at);
end;
$$;

-- 보관한 부분을 적는다. 그 사이 작업이 지워졌으면 false(앱이 올린 소리를 도로 지운다).
create function public.listen_save_part(p_invite uuid, p_work uuid, p_idx integer, p_recipe jsonb, p_bytes integer)
returns boolean
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  part_chars integer;
begin
  update public.listen_works as w
  set recipe = p_recipe
  where w.id = p_work and w.invite_id = p_invite and p_idx >= 0 and p_idx < w.part_count
  returning (w.parts -> p_idx ->> 'c')::integer into part_chars;
  if not found then
    return false;
  end if;
  insert into public.listen_work_parts as p (work_id, idx, recipe, chars, bytes)
  values (p_work, p_idx, p_recipe, coalesce(part_chars, 0), p_bytes)
  on conflict (work_id, idx) do update
  set recipe = excluded.recipe, bytes = excluded.bytes, made_at = now();
  return true;
end;
$$;

-- 작업 내역 목록(글은 빼고, 새것부터)
create function public.listen_list_works(p_invite uuid)
returns table (
  id uuid, title text, chars integer, part_count integer, recipe jsonb, created_at timestamptz,
  made_count integer, made_chars integer, bytes bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select w.id, w.title, w.chars, w.part_count, w.recipe, w.created_at,
    count(p.idx)::integer, coalesce(sum(p.chars), 0)::integer, coalesce(sum(p.bytes), 0)::bigint
  from public.listen_works as w
  left join public.listen_work_parts as p on p.work_id = w.id
  where w.invite_id = p_invite
  group by w.id
  order by w.created_at desc, w.id
  limit 500;
$$;

-- 끊은 지 30일이 지난 링크의 내역을 지운다. 그 안에 다시 열면(revoked_at이 비워짐) 그대로 남는다.
create function public.listen_purge_revoked()
returns integer
language plpgsql
volatile
security invoker
set search_path = ''
as $$
declare
  removed integer;
begin
  delete from public.listen_works as w
  using public.listen_invites as i
  where i.id = w.invite_id and i.status = 'revoked' and i.revoked_at < now() - interval '30 days';
  get diagnostics removed = row_count;
  return removed;
end;
$$;

revoke all on function public.listen_trash_work() from public, anon, authenticated;
revoke all on function public.listen_add_work(uuid, integer, text, text, jsonb, integer, jsonb) from public, anon, authenticated;
revoke all on function public.listen_save_part(uuid, uuid, integer, jsonb, integer) from public, anon, authenticated;
revoke all on function public.listen_list_works(uuid) from public, anon, authenticated;
revoke all on function public.listen_purge_revoked() from public, anon, authenticated;
grant execute on function public.listen_trash_work() to service_role;
grant execute on function public.listen_add_work(uuid, integer, text, text, jsonb, integer, jsonb) to service_role;
grant execute on function public.listen_save_part(uuid, uuid, integer, jsonb, integer) to service_role;
grant execute on function public.listen_list_works(uuid) to service_role;
grant execute on function public.listen_purge_revoked() to service_role;
