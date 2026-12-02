-- 교체 예정 표시(phoneme_audio_replace_marks)에 단어 카드 비교 낱말(word-pair- 음원)도 담는다.
-- 비교 낱말은 단어표(phoneme_content_items)에 없으므로 item_id 대신 partner_word로 가리킨다.
-- 한 줄은 단어표 단어(item_id) 또는 비교 낱말(partner_word) 둘 중 하나만 가리킨다.

alter table public.phoneme_audio_replace_marks alter column item_id drop not null;

alter table public.phoneme_audio_replace_marks
  add column if not exists partner_word text not null default '';

alter table public.phoneme_audio_replace_marks
  add constraint phoneme_audio_replace_marks_target_check
    check ((item_id is not null and partner_word = '') or (item_id is null and partner_word <> ''));

alter table public.phoneme_audio_replace_marks
  drop constraint if exists phoneme_audio_replace_marks_item_id_kind_example_index_voice_key_key;

alter table public.phoneme_audio_replace_marks
  add constraint phoneme_audio_replace_marks_target_key
    unique nulls not distinct (item_id, partner_word, kind, example_index, voice_key);
