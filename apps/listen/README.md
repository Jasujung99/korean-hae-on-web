# 해온 듣기 (apps/listen)

글을 넣으면 적당한 길이로 나눠 오디오북처럼 이어 읽어 주는 초대 전용 사이트. 주소는 `https://listen.haeonkorean.com`.

## 구조

- 화면: React (`src/`). 같은 origin의 `/api/*`만 부른다. 키·DB 주소를 모르고, 브라우저 저장소를 쓰지 않는다.
- 서버: Hono (`server/app.ts`). Cloudflare Pages 고급 모드 `_worker.js`로 묶는다(`scripts/build-cloud.ts`).
- 나누기·글자 세기·한도 달: `shared/text.ts`. 목소리 조합: `shared/voices.ts` → 서버가 `server/voice-style.ts`에서 미리 정한 목소리·영어 지시문으로 바꾼다(화면은 숫자만 보낸다).
- DB: 소리 앱과 같은 Supabase(haeon-korean). 표 `listen_invites`, `listen_usage`, `listen_voices`와 RPC는 `apps/learn/supabase/migrations/20261217120000_listen_invites.sql`.
- 초대: 소리 앱 콘텐츠 페이지(쓰기 권한 선생님)에서 만든다. 링크 `#k=<43자>`의 해시(`sha256("listen-invite:"+token)`)만 DB에 둔다.
- 한도: 링크마다 한 달(KST) 15,000자(공백 제외). TTS 전에 RPC로 먼저 잡고, 실패하면 돌려준다. 미리 만든 맛보기 문장은 R2(`SAMPLES`)에 두고 다시 꺼내면 빼지 않는다.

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

1. 마이그레이션을 운영 DB에 적용한다(승인 뒤): `supabase db push`.
2. Cloudflare Pages 프로젝트 `haeon-listen`을 만들고 사용자 도메인 `listen.haeonkorean.com`을 붙인다(Hostinger DNS에 CNAME).
3. R2 버킷 `haeon-listen-audio`를 만든다.
4. Pages 비밀값: `LISTEN_DB_SECRET_KEY`, `LISTEN_SESSION_SECRET`(32자 이상 무작위), `GEMINI_API_KEY`.
5. 소리 앱 `wrangler.toml`의 `LISTEN_ORIGIN`이 초대 링크 주소가 된다.

main에 `apps/listen/**`가 바뀌면 `.github/workflows/listen-deploy.yml`이 시험·빌드 뒤 배포한다. 프로젝트가 아직 없으면 배포는 건너뛴다.
