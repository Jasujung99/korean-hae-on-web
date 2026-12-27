-- 시험 화면의 활동 기록. visit은 화면을 열 때마다 새로 만드는 무작위 값이라 사람을 가리키지 않는다.
CREATE TABLE events (
  visit TEXT NOT NULL,
  n INTEGER NOT NULL,        -- 그 방문에서 몇 번째 기록인지
  at INTEGER NOT NULL,       -- 받은 시각(ms, UTC)
  exam TEXT NOT NULL,
  kind TEXT NOT NULL,        -- visit start page leave submit review self end kofi
  data TEXT NOT NULL,        -- JSON. 모양은 server/event.js
  PRIMARY KEY (visit, n)
) WITHOUT ROWID;
CREATE INDEX events_kind_at ON events (exam, kind, at);
