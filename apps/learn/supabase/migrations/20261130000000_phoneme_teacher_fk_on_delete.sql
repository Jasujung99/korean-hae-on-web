-- #15 공동 Auth 계정을 지울 때 phoneme_* 외래 키가 연쇄 삭제를 막지 않도록 정리한다.
--
-- 원칙
-- - 누가 했는지 남기는 감사 열(created_by, edited_by, reviewed_by, released_by, decided_by, marked_by)은
--   교사 계정이 없어지면 null로 남긴다. 콘텐츠·음원·릴리스 기록은 지우지 않는다.
-- - 초대(phoneme_invitations.created_by)도 같은 감사 열로 본다. not null을 풀고 null로 남긴다.
-- - 담당 학습자(phoneme_learners.teacher_id)는 일부러 막는다(restrict).
--   교사 계정 삭제 하나로 학습자와 학습 기록이 함께 사라지면 안 되므로,
--   학습자를 다른 교사에게 넘기거나 먼저 지운 뒤에만 계정을 지울 수 있다.
-- - 교사 세션(phoneme_teacher_sessions)은 이미 on delete cascade라 그대로 둔다.

alter table public.phoneme_invitations alter column created_by drop not null;

alter table public.phoneme_invitations
  drop constraint phoneme_invitations_created_by_fkey,
  add constraint phoneme_invitations_created_by_fkey
    foreign key (created_by) references public.phoneme_teachers (user_id) on delete set null;

alter table public.phoneme_content_items
  drop constraint phoneme_content_items_created_by_fkey,
  add constraint phoneme_content_items_created_by_fkey
    foreign key (created_by) references public.phoneme_teachers (user_id) on delete set null;

alter table public.phoneme_content_item_versions
  drop constraint phoneme_content_item_versions_edited_by_fkey,
  add constraint phoneme_content_item_versions_edited_by_fkey
    foreign key (edited_by) references public.phoneme_teachers (user_id) on delete set null;

alter table public.phoneme_audio_assets
  drop constraint phoneme_audio_assets_reviewed_by_fkey,
  add constraint phoneme_audio_assets_reviewed_by_fkey
    foreign key (reviewed_by) references public.phoneme_teachers (user_id) on delete set null;

alter table public.phoneme_content_releases
  drop constraint phoneme_content_releases_released_by_fkey,
  add constraint phoneme_content_releases_released_by_fkey
    foreign key (released_by) references public.phoneme_teachers (user_id) on delete set null;

alter table public.phoneme_content_proposals
  drop constraint phoneme_content_proposals_decided_by_fkey,
  add constraint phoneme_content_proposals_decided_by_fkey
    foreign key (decided_by) references public.phoneme_teachers (user_id) on delete set null;

alter table public.phoneme_audio_replace_marks
  drop constraint phoneme_audio_replace_marks_marked_by_fkey,
  add constraint phoneme_audio_replace_marks_marked_by_fkey
    foreign key (marked_by) references public.phoneme_teachers (user_id) on delete set null;

alter table public.phoneme_learners
  drop constraint phoneme_learners_teacher_id_fkey,
  add constraint phoneme_learners_teacher_id_fkey
    foreign key (teacher_id) references public.phoneme_teachers (user_id) on delete restrict;
