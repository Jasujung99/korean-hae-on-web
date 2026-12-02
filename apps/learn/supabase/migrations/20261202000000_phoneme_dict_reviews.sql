-- 사전 검수 화면(교사)에서 승인한 사전 풀이. 낱말(phoneme_content_items) 하나에 하나.
-- 정적 자료(content/dict/entries.json)에서 승인 전이라 학습자에게 안 보이던 낱말을, 선생님이 두 사전의 뜻을 확인하고 승인한다.
-- card에는 승인할 때 고른 한국어기초사전·표준국어대사전 뜻(뜻풀이·예문·대역어)을 그대로 담고,
-- 다음 '학습자에게 내보내기' 때 게시본(phoneme_content_releases.snapshot.dict)에 들어간다.
-- 승인 취소는 행을 지운다. word가 지금 낱말과 다르면(낱말을 고친 경우) 게시본에 넣지 않는다.

create table if not exists public.phoneme_dict_reviews (
  item_id uuid primary key references public.phoneme_content_items (id) on delete cascade,
  word text not null,
  krdict_code integer check (krdict_code > 0),
  krdict_sense integer check (krdict_sense > 0),
  stdict_code integer check (stdict_code > 0),
  stdict_sense integer check (stdict_sense > 0),
  card jsonb not null,
  decided_by uuid references public.phoneme_teachers (user_id) on delete set null,
  decided_at timestamptz not null default now(),
  check (krdict_code is not null or stdict_code is not null)
);

alter table public.phoneme_dict_reviews enable row level security;

revoke all on public.phoneme_dict_reviews from anon, authenticated;

grant select, insert, update, delete on public.phoneme_dict_reviews to service_role;
