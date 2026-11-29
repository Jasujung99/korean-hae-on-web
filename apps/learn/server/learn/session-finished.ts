// 회기를 끝낸 것으로 볼지. 학습 화면(sessionView)과 교사 집계가 같은 식을 쓴다.
// session_end가 있거나, 넘겨 준 문항을 모두 답하거나 건너뛰었으면 참이다.
// 답안·건너뛰기는 그 문항 id에 있는 것만 센다.
import type { StoredEvent } from "../preview/store.ts";

export function isSessionFinished(
  sessionId: string | null,
  itemIds: readonly string[],
  events: readonly Pick<StoredEvent, "type" | "sessionId" | "payload">[],
): boolean {
  if (!sessionId) return false;
  if (events.some((event) => event.type === "session_end" && event.sessionId === sessionId)) return true;
  const needed = new Set(itemIds);
  const answered = new Set<string>();
  const skipped = new Set<string>();
  for (const event of events) {
    if (event.sessionId !== sessionId) continue;
    const itemId = typeof event.payload.itemId === "string" ? event.payload.itemId : "";
    if (!needed.has(itemId)) continue;
    if (event.type === "answer_submitted") answered.add(itemId);
    else if (event.type === "item_skipped") skipped.add(itemId);
  }
  let done = 0;
  for (const id of needed) {
    if (answered.has(id) || skipped.has(id)) done += 1;
  }
  return done >= needed.size;
}
