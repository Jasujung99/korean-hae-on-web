# 해온 듣기 (apps/listen)

글을 넣으면 적당한 길이로 나눠 오디오북처럼 이어 읽어 주는 초대 전용 사이트. 주소는 `https://listen.haeonkorean.com`.

## 구조

- 화면: React (`src/`). 같은 origin의 `/api/*`만 부른다. 키·DB 주소를 모르고, 브라우저 저장소를 쓰지 않는다.
- 서버: Hono (`server/app.ts`). Cloudflare Pages 고급 모드 `_worker.js`로 묶는다(`scripts/build-cloud.ts`).
- 나누기·글자 세기·한도 달: `shared/text.ts`. 목소리 조합: `shared/voices.ts` → 서버가 `server/voice-style.ts`에서 미리 정한 목소리·영어 지시문으로 바꾼다(화면은 숫자만 보낸다).
- DB: 소리 앱과 같은 Supabase(haeon-korean). 표 `listen_invites`, `listen_usage`, `listen_voices`와 RPC는 `apps/learn/supabase/migrations/20261217120000_listen_invites.sql`.
- 초대: 소리 앱 콘텐츠 페이지(쓰기 권한 선생님)에서 만든다. 링크 `#k=<43자>`의 해시(`sha256("listen-invite:"+token)`)만 DB에 둔다.
- 한도: 링크마다 하루 횟수·한 달(KST) 글자 몫(공백 제외)이 있고, 모든 링크 합 전체 한도도 있다. TTS 전에 RPC `listen_hold`로 함께 확인해 세고, 실패하면 글자만 돌려준다. 미리 만든 맛보기 문장은 R2(`SAMPLES`)에 두고 다시 꺼내면 빼지 않는다.

## 로컬

```sh
npm ci
npm run dev        # http://127.0.0.1:4176, 메모리 DB + 가짜 TTS(신호음). 시험 링크는 .preview-data/dev-link.txt
npm run typecheck
npm test
npm run build:cloud
```

진짜 TTS로 들어 보려면 `LISTEN_REAL_TTS=1`과 `GEMINI_API_KEY`를 함께 준다. 이 키는 소리 앱과 같은 하루 한도를 나눠 쓴다.

## 처음 올리기 전에 (운영자)

이 순서대로 한다(병합 전에).

1. 마이그레이션을 운영 DB에 적용한다(승인 뒤): `supabase db push`.
2. R2 버킷 `haeon-listen-audio`를 만든다: `wrangler r2 bucket create haeon-listen-audio`.
3. Pages 프로젝트를 만든다: `wrangler pages project create haeon-listen --production-branch main`. 운영 브랜치가 main이 아니면 배포 워크플로가 배포를 건너뛴다.
4. Pages 비밀값: `LISTEN_DB_SECRET_KEY`, `LISTEN_SESSION_SECRET`(32자 이상 무작위), `GEMINI_API_KEY`.
5. 사용자 도메인 `listen.haeonkorean.com`을 붙인다(Hostinger DNS에 CNAME).
6. 소리 앱 `wrangler.toml`의 `LISTEN_ORIGIN`이 초대 링크 주소가 된다.

main에 `apps/listen/**`(또는 공통 `src/design-system/**`)이 바뀌면 `.github/workflows/listen-deploy.yml`이 시험·빌드 뒤 배포한다.
프로젝트·버킷이 아직 없거나 운영 브랜치가 main이 아니면 배포는 건너뛴다. PR에서는 시험·빌드만 한다.

## 비용 지키기

- 링크마다 몫: 하루 횟수(`listen_invites.daily_requests`)와 한 달 글자(`monthly_chars`, 띄어쓰기 뺌, 한국 시간 달). 교사가 학습자 카드의 [분량 정하기]에서 정한다. 하나라도 0이면 잠시 멈춤.
- 모든 링크 합 전체 한도: DB `listen_limits` 한 행(하루 90회·한 달 100,000자). 배포 없이 이 행만 바꾸면 된다. 나눠 준 몫의 합은 이보다 적어도 되고 넘을 수 없다. Gemini 키를 소리 앱과 함께 쓰므로 소리 앱 몫을 남긴다. 하루는 미국 태평양 날짜(한국 시간 오후 4~5시에 바뀜).
- 배포한 뒤 두 앱을 분량 나누기 이전 판으로 되돌려야 하면, DB의 `listen_invites_check_quota` 트리거도 함께 지운다. 옛 소리 앱은 늘 60,000자로 링크를 열어 트리거에 막힌다. 옛 듣기 앱은 하루 몫을 보지 않으므로, 멈춰 둔 링크는 하루 몫 0만으로는 막히지 않는다(한 달 글자를 0으로 두거나 링크를 끊는다).
- 상류가 확실히 실패했을 때(오류 응답, 도중에 끊김, 오디오 없는 응답)만 글자를 되돌린다. 듣는 사람이 요청을 거둔 경우는 되돌리지 않는다.
- 한 부분은 띄어쓰기 포함 800자 안팎(약 2분). 실제 모델로 느린 낭독 조합의 응답 시간을 재 보고 `shared/text.ts`의 `PART_MAX`를 조정한다.
