-- 실제 발음: 음성 모델에 글자 대신 보낼 글자(예: 신다 → 신따). 화면·사전·게시본의 글자는 바꾸지 않는다.
-- 음원 이름(목소리 뺀 것: word-1871-모자, word-pair-신다, pw-아자)마다 하나라서, 같은 음원을 쓰는 칸은 발음도 함께 쓴다.
-- 글자 그대로 읽는 소리는 줄을 두지 않는다. 표가 비어 있으면 지금까지처럼 글자를 그대로 보낸다.

create table if not exists public.phoneme_sound_readings (
  audio_base text primary key check (audio_base <> ''),
  -- 저장할 때의 글자. 표를 볼 때 참고하는 값이고 음성에는 쓰지 않는다.
  word text not null,
  reading text not null check (reading <> '' and char_length(reading) <= 80),
  updated_by uuid references public.phoneme_teachers (user_id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.phoneme_sound_readings enable row level security;

revoke all on public.phoneme_sound_readings from anon, authenticated;

grant select, insert, update, delete on public.phoneme_sound_readings to service_role;
