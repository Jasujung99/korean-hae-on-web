-- 모어를 선생님이 자유롭게 적게 하고(러시아어만 고르던 제약을 푼다), 학습자별 선생님 메모를 날짜별로 쌓는다.
-- 어린이 앱과 같은 데이터베이스이므로 phoneme_learners의 제약 하나만 바꾸고, 메모는 새 표에 둔다.
-- 운영 적용은 사용자 승인 뒤에 한다. 배포 순서: 이 마이그레이션 운영 적용 → 앱 PR 병합.

-- 1) 모어: 'ru' 하나만 받던 (home_language 한 열짜리) check 제약을 지우고, 1~40자 글자로 바꾼다.
do $$
declare
  found_name text;
begin
  for found_name in
    select con.conname
      from pg_constraint con
      join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
     where con.conrelid = 'public.phoneme_learners'::regclass
       and con.contype = 'c'
       and att.attname = 'home_language'
       and con.conkey = array[att.attnum]
  loop
    execute format('alter table public.phoneme_learners drop constraint %I', found_name);
  end loop;
end $$;

-- 이미 적힌 'ru'는 그대로 둔다(새 1~40자 제약도 통과). 새 코드는 'ru'를 '러시아어'로 읽고,
-- 마이그레이션 적용과 앱 배포 사이에도 지금 코드가 'ru'를 계속 읽을 수 있다.

alter table public.phoneme_learners
  add constraint phoneme_learners_home_language_check
  check (home_language is null or char_length(home_language) between 1 and 40);

-- 2) 선생님 메모: 학습자 한 사람에 여러 개, 날짜별. 학습자에게는 보내지 않는다.
create table if not exists public.phoneme_learner_notes (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references public.phoneme_learners (id) on delete cascade,
  teacher_id uuid references public.phoneme_teachers (user_id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists phoneme_learner_notes_learner_idx
  on public.phoneme_learner_notes (learner_id, created_at desc);

alter table public.phoneme_learner_notes enable row level security;

revoke all on table public.phoneme_learner_notes from public, anon, authenticated;

grant select, insert, update, delete on public.phoneme_learner_notes to service_role;
