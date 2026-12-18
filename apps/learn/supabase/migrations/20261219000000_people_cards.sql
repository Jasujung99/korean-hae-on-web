-- 교사 화면 '사람' 탭(사람 카드): 한 사람을 한 번 만들고, 소리 앱·해온 듣기 가운데 쓸 앱을 고른다.
-- 어린이 앱·듣기 앱과 같은 데이터베이스이므로 phoneme_learners·listen_invites에 열 하나씩과 제약 하나만 더한다.
-- 다른 표·정책·함수는 바꾸지 않는다. 듣기 앱(apps/listen)은 새 열을 읽지 않으므로 그대로 돈다.
-- 운영 적용은 사용자 승인 뒤에 한다. 배포 순서: 이 마이그레이션 운영 적용 → 앱 PR 병합.

-- 1) 소리 앱을 쓰는 사람인지. 지금 있는 학습자는 모두 소리 앱을 쓰므로 true로 둔다.
--    false인 사람(해온 듣기만 쓰는 사람)에게는 소리 앱 초대를 만들지 않고, 학습 관찰 목록에도 넣지 않는다.
alter table public.phoneme_learners
  add column uses_sori boolean not null default true;

-- 2) 이 듣기 링크를 쓰는 사람. 한 사람에 링크 하나. 사람을 지우면 링크·쓴 양·저장한 목소리도 함께 지워진다.
--    비어 있을 수 있게 둔다(사람과 이어지지 않은 옛 링크. 아래 3에서 모두 잇는다).
alter table public.listen_invites
  add column learner_id uuid references public.phoneme_learners (id) on delete cascade;

alter table public.listen_invites
  add constraint listen_invites_learner_id_key unique (learner_id);

-- 3) 지금 있는 듣기 링크마다 '소리 앱을 쓰지 않는 사람'을 하나씩 만들어 잇는다(2026-12-19 사용자 결정:
--    운영의 두 링크 '먼지'·'테스트'는 소리 앱 학습자와 다른 사람). 링크 주소(토큰 해시)·세대·쓴 양·저장한 목소리는 건드리지 않는다.
--    사람 이름은 링크 이름, 만든 때는 링크를 만든 때. 끊은 링크의 사람은 '종료'로 만든다.
--    만든 교사가 지워진 링크(created_by가 빈 것)는 이을 교사가 없어 그대로 둔다.
do $$
declare
  invite record;
  person_id uuid;
begin
  for invite in
    select id, label, status, created_by, created_at
      from public.listen_invites
     where learner_id is null
       and created_by is not null
     order by created_at, id
  loop
    insert into public.phoneme_learners (teacher_id, nickname, uses_sori, status, created_at, updated_at)
    values (
      invite.created_by,
      invite.label,
      false,
      case when invite.status = 'active' then 'active' else 'archived' end,
      invite.created_at,
      now()
    )
    returning id into person_id;

    update public.listen_invites
       set learner_id = person_id
     where id = invite.id;
  end loop;
end $$;
