# 해온 공개 시험 (apps/exam)

로그인 없이 화면에서 바로 응시하는 시험이다. 표지 → 듣기 → 읽기·쓰기 → 답안지 제출 → 채점·해설까지 한 화면에서 이어진다. 답은 저장하지 않는다. 풀이 활동만 이름 없이 기록한다(아래 '활동 기록').

- 공개 주소: https://exam.haeonkorean.com (Cloudflare Pages 프로젝트 `haeon-exam`, 원래 주소 https://haeon-exam.pages.dev 도 함께 열림)
- `/`와 `/jcj-2`가 같은 시험을 연다.

## 문제와 음성은 저장소에 없다

`private/`는 커밋하지 않는다. 원본은 해온 드라이브의 `학습자료/ㅈ,ㅊ,ㅉ/공개 시험 2`에 있다.

- `exam.json` 문제, 정답, 해설, 대본
- `clips/<묶음>-<조각>.wav` 묶음별 음성(24kHz 모노), `clips/check.wav` 소리 확인용
- `audio/` 위 음성으로 만든 m4a

배포한 사이트에서는 누구나 이 내용을 볼 수 있다.

## 고치고 올리기

1. 드라이브의 `공개 시험 2` 안 파일을 `private/`에 복사한다.
2. 음성을 바꿨으면 `npm run track`(Windows 전용)으로 듣기 파일을 다시 만든다.
3. `npm test`, `npm run dev`로 확인한다.
4. `npm run deploy:cloud`로 올린다. main에 합쳐도 저절로 배포되지 않는다.
5. `exam.json`이나 음성을 고쳤으면 드라이브에도 다시 복사해 둔다.

## 듣기

쉬는 시간까지 이어 붙인 음성 하나(`track.m4a`)를 끝까지 튼다. 순서와 길이는 `src/timeline.js` 한 곳에 있고, 음성을 만들 때와 화면 안내가 같은 표를 쓴다. 남은 시간은 실제 시각으로 잰다.

## 활동 기록

화면(`src/log.js`)이 `/api/log`(`functions/api/log.js`)로 보내고 Cloudflare D1 `haeon-exam`의 `events` 표에 쌓인다.

- 남기는 것: 방문(나라, 기기 종류, 바로 앞 사이트의 주소 이름), 시작, 펼친 쪽, 중간에 나간 때, 제출(시간, 점수, 객관식 번호, 문항별 맞음·틀림), 직접 채점 점수, 해설·마치는 화면, 후원 버튼
- 남기지 않는 것: 입력한 이름, 직접 쓴 답, IP 주소, 브라우저 정보. 쿠키나 기기 저장소도 쓰지 않는다. 그래서 같은 사람이 다시 오면 새 방문으로 센다.
- 받는 값은 `server/event.js`에서 정한다. 항목을 바꾸면 표지 아래 안내 문구도 함께 고친다.
- 기록이 실패해도 시험은 그대로 이어진다.
- 표를 바꿀 때는 `migrations/`에 파일을 더하고, 내 PC는 `npx wrangler d1 migrations apply haeon-exam --local`, 운영은 `--remote`로 적용한 뒤 배포한다.
