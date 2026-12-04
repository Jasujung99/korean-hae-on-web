-- 학습자별 사전 언어 1~2개(차례 있음). 첫 언어가 기본으로 보인다.
-- 어린이 앱과 같은 데이터베이스이므로 phoneme_learners에 열 하나와 제약 하나만 더한다.
-- 옛 dict_language 열과 그 제약은 그대로 둔다(옛 코드 호환). 새 코드는 dict_languages만 읽는다.
-- 새 코드는 첫 언어가 ru·en이면 dict_language도 같은 값으로 쓰고, es·fr이면 쓰지 않는다.
-- 운영 적용은 사용자 승인 뒤에 한다. 배포 순서: 이 마이그레이션 운영 적용 → 앱 PR 병합.

alter table public.phoneme_learners add column dict_languages text[];

-- 기존 행은 지금 사전 언어 하나로 채운다.
update public.phoneme_learners
  set dict_languages = array[dict_language]
  where dict_languages is null;

alter table public.phoneme_learners
  alter column dict_languages set default '{ru}',
  alter column dict_languages set not null;

-- 1~2개, 모두 ru·en·es·fr 가운데 하나, 2개면 서로 다름. 1차원 배열만 받는다.
alter table public.phoneme_learners
  add constraint phoneme_learners_dict_languages_check check (
    array_ndims(dict_languages) = 1
    and cardinality(dict_languages) between 1 and 2
    and dict_languages <@ array['ru', 'en', 'es', 'fr']::text[]
    and (
      cardinality(dict_languages) = 1
      or dict_languages[array_lower(dict_languages, 1)] <> dict_languages[array_upper(dict_languages, 1)]
    )
  );
