-- 소리 앱 초대를 해온 듣기처럼: 끊을 때까지 여러 기기에서 여러 번 열 수 있게 한다(2026-12-23 사용자 결정).
-- 어린이 앱·듣기 앱과 같은 데이터베이스이므로 phoneme_invitations의 제약 하나와 phoneme_claim_invitation 함수만 바꾸고,
-- 새 링크(phoneme_issue_invitation)와 끊기(phoneme_cut_sori) 함수를 더한다.
-- 다른 표·정책·함수는 바꾸지 않고, 이미 있는 행도 고치지 않는다. listen_*는 건드리지 않는다.
-- 운영 적용은 사용자 승인 뒤에 한다. 배포 순서: 이 마이그레이션 운영 적용 → 앱 PR 병합.
-- (인자와 돌려주는 값이 그대로라 예전 서버도 이 함수로 계속 돈다. 순서가 바뀌면 새 서버가 링크를 만들지 못한다.)

-- 1) expires_at이 비어 있으면 끊을 때까지 쓰는 초대.
--    만료가 있는 초대는 예전처럼 기간 안에 한 번만 연다(아래 2). 그래서 이미 쓴 옛 링크가 이 변경으로 되살아나지 않는다.
alter table public.phoneme_invitations alter column expires_at drop not null;

-- 2) 연결: 확인·기기 세션 발급을 한 트랜잭션에서 한다. 부를 때마다 새 기기 세션을 만든다.
--    초대 행을 잠그므로, 아래 3·4가 '초대 폐기 → 기기 끊기' 순서로 끊으면 그사이 들어온 연결도 함께 끊긴다.
--    기기 세션 해시는 초대와 claim 키에서 나온다. 같은 누름을 다시 보내면(응답 유실 뒤 재시도) 같은 세션을 돌려준다.
--    consumed_at·claim_key_hash·device_session_id는 처음 연 때의 것만 남긴다.
create or replace function public.phoneme_claim_invitation(
  p_token_hash text,
  p_claim_key_hash text,
  p_session_hash text,
  p_session_expires timestamptz,
  p_device_label text
) returns table (status text, learner_id uuid, device_session_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.phoneme_invitations%rowtype;
  ses public.phoneme_device_sessions%rowtype;
  new_session uuid;
begin
  select * into inv from public.phoneme_invitations i where i.token_hash = p_token_hash for update;
  if not found then
    return query select 'invalid'::text, null::uuid, null::uuid;
    return;
  end if;
  if inv.revoked_at is not null then
    return query select 'revoked'::text, null::uuid, null::uuid;
    return;
  end if;
  if inv.expires_at is not null and inv.expires_at <= now() then
    return query select 'expired'::text, null::uuid, null::uuid;
    return;
  end if;
  select * into ses from public.phoneme_device_sessions d where d.token_hash = p_session_hash;
  if found then
    if ses.learner_id = inv.learner_id and ses.revoked_at is null and ses.expires_at > now() then
      return query select 'replayed'::text, inv.learner_id, ses.id;
    else
      return query select 'revoked'::text, null::uuid, null::uuid;
    end if;
    return;
  end if;
  -- 만료가 있는 초대는 예전 규칙대로 한 번만 쓴다. 같은 누름의 재시도는 위에서 이미 돌려줬다.
  if inv.expires_at is not null and inv.consumed_at is not null then
    return query select 'expired'::text, null::uuid, null::uuid;
    return;
  end if;
  insert into public.phoneme_device_sessions (learner_id, token_hash, expires_at, device_label)
    values (inv.learner_id, p_session_hash, p_session_expires, left(p_device_label, 80))
    returning id into new_session;
  update public.phoneme_invitations i
    set consumed_at = now(), claim_key_hash = p_claim_key_hash, device_session_id = new_session
    where i.id = inv.id and i.consumed_at is null;
  return query select 'claimed'::text, inv.learner_id, new_session;
end;
$$;

revoke all on function public.phoneme_claim_invitation(text, text, text, timestamptz, text) from public, anon, authenticated;
grant execute on function public.phoneme_claim_invitation(text, text, text, timestamptz, text) to service_role;

-- 3) 새 링크: 이전 초대 폐기 → 기기 끊기 → 새 초대 저장을 한 트랜잭션에서 한다. 중간에 실패하면 쓰던 링크와 기기가 그대로 남는다.
--    학습자 행을 잠가 거의 동시에 온 요청을 차례로 처리한다. 마지막에 처리한 링크 하나만 남는다.
--    잠금은 for no key update로 한다. for update는 연결(2)이 기기 세션을 넣을 때 잡는 외래 키 잠금과 부딪혀 교착이 날 수 있다.
create or replace function public.phoneme_issue_invitation(
  p_learner_id uuid,
  p_teacher_id uuid,
  p_token_hash text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform 1 from public.phoneme_learners l where l.id = p_learner_id and l.status = 'active' for no key update;
  if not found then
    raise exception 'learner_not_active';
  end if;
  update public.phoneme_invitations i set revoked_at = now()
    where i.learner_id = p_learner_id and i.revoked_at is null;
  update public.phoneme_device_sessions d set revoked_at = now()
    where d.learner_id = p_learner_id and d.revoked_at is null;
  -- now()는 트랜잭션을 시작한 때라, 잠금을 기다린 요청의 순서가 뒤집힐 수 있다. 화면은 가장 늦게 만든 초대를 보여 준다.
  insert into public.phoneme_invitations (learner_id, created_by, token_hash, created_at, expires_at)
    values (p_learner_id, p_teacher_id, p_token_hash, clock_timestamp(), null);
end;
$$;

revoke all on function public.phoneme_issue_invitation(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.phoneme_issue_invitation(uuid, uuid, text) to service_role;

-- 4) 소리 앱 끊기: 초대와 기기를 한 트랜잭션에서 함께 끊는다. 학습 기록은 건드리지 않는다.
create or replace function public.phoneme_cut_sori(p_learner_id uuid)
returns table (revoked_invitations integer, revoked_devices integer)
language plpgsql
security definer
set search_path = public
as $$
begin
  perform 1 from public.phoneme_learners l where l.id = p_learner_id for no key update;
  update public.phoneme_invitations i set revoked_at = now()
    where i.learner_id = p_learner_id and i.revoked_at is null;
  get diagnostics revoked_invitations = row_count;
  update public.phoneme_device_sessions d set revoked_at = now()
    where d.learner_id = p_learner_id and d.revoked_at is null;
  get diagnostics revoked_devices = row_count;
  return next;
end;
$$;

revoke all on function public.phoneme_cut_sori(uuid) from public, anon, authenticated;
grant execute on function public.phoneme_cut_sori(uuid) to service_role;
