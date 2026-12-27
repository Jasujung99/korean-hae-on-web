-- 뉴스레터 확인 메일을 하루에 몇 번 내보냈는지. 주소는 적지 않는다(server/subscribe.js).
CREATE TABLE mail_turns (
  day TEXT PRIMARY KEY,      -- 날짜(UTC)
  n INTEGER NOT NULL
) WITHOUT ROWID;
