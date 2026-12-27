-- 뉴스레터 확인 메일을 하루에 몇 번 내보냈는지. 주소는 적지 않는다(server/subscribe.js).
CREATE TABLE mail_turns (
  day TEXT PRIMARY KEY,      -- 날짜(UTC)
  n INTEGER NOT NULL
) WITHOUT ROWID;
-- 처음 들어온 주소의 신청 수. 날짜와 횟수뿐이라 시험 방문 기록(events)과 이어지지 않는다.
CREATE TABLE mail_signups (
  day TEXT PRIMARY KEY,      -- 날짜(한국 시각)
  n INTEGER NOT NULL
) WITHOUT ROWID;
