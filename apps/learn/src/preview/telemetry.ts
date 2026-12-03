// 학습 이벤트 전송. 메모리 큐에 쌓았다가 묶어서 보내고, 실패하면 다음에 다시 보낸다.
// 서버는 이벤트 id로 중복을 걸러 낸다. 브라우저에 따로 저장해 두지 않는다.
import type { ClientEvent, ClientEventType } from "../../server/preview/contract.ts";
import { makeId, PreviewApiError, previewApi } from "./api";

let seq = 0;
let sessionId: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
// 지금 보내는 중인 전송. 끝나면 보냈는지(true)·못 보냈는지(false)를 알려 주고 절대 거부되지 않는다.
let sending: Promise<boolean> | null = null;
const queue: ClientEvent[] = [];

export function setTelemetrySession(id: string | null) {
  sessionId = id;
}

export function nextSeq(): number {
  seq += 1;
  return seq;
}

/** 다른 학습자로 연결되거나 이 기기에서 나가면 보내지 못한 기록을 버린다. 다른 학습자 id로 옮겨 보내지 않는다. */
export function resetTelemetry() {
  queue.length = 0;
  sessionId = null;
}

export function track(type: ClientEventType, payload?: ClientEvent["payload"]) {
  // 교사 화면의 재생은 학습 기록이 아니다.
  if (typeof window !== "undefined" && window.location.pathname.startsWith("/teach")) return;
  queue.push({ id: makeId(), sessionId, seq: nextSeq(), type, clientTime: new Date().toISOString(), payload });
  schedule();
}

function schedule(delay = 1200) {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    void flushEvents();
  }, delay);
}

/** 한 묶음을 보낸다. 실패 처리는 예전과 같다: 연결이 끊겼으면(401) 버리고, 그 밖에는 다시 쌓아 4초 뒤 재시도한다. */
async function post(batch: ClientEvent[], keepalive: boolean): Promise<boolean> {
  try {
    await previewApi.events(batch, keepalive);
    return true;
  } catch (error) {
    // 기기 연결이 끊겼으면(401) 더 보내지 않는다. 그 밖의 실패는 잠시 뒤 다시 보낸다.
    if (error instanceof PreviewApiError && error.status === 401) {
      queue.length = 0;
    } else {
      queue.unshift(...batch);
      schedule(4000);
    }
    return false;
  }
}

/** 큐 앞 묶음(최대 50개)을 보내고, 끝날 때까지 '보내는 중'으로 둔다. */
function sendBatch(): Promise<boolean> {
  const run: Promise<boolean> = post(queue.splice(0, 50), false).finally(() => {
    if (sending === run) sending = null;
  });
  sending = run;
  return run;
}

/**
 * 쌓인 기록을 지금 보내고, 다 보낼 때까지 기다린다. 예약된 전송은 취소하고 바로 보낸다.
 * 이미 보내는 중이면 그 전송이 끝나길 기다린 뒤 그사이 쌓인 기록까지 이어서 보낸다.
 * 보내지 못해도 거부하지 않는다(재시도는 post가 예약한다). 실패하면 더 밀어붙이지 않고 돌아온다.
 *
 * keepalive(화면을 숨기거나 페이지를 닫는 중)면 보내는 중인 전송을 기다리지 않고 남은 기록을 바로 보낸다.
 * 닫히는 페이지에서는 그 기다림이 끝나지 않아 마지막 기록이 사라지기 때문이다. 겹쳐 보내도 서버가 기록 id로 중복을 거른다.
 */
export async function flushEvents(keepalive = false): Promise<void> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (keepalive) {
    const sends: Promise<boolean>[] = [];
    while (queue.length > 0) sends.push(post(queue.splice(0, 50), true));
    await Promise.all(sends);
    return;
  }
  let ok = true;
  while (ok && (sending || queue.length > 0)) {
    ok = sending ? await sending : await sendBatch();
  }
}

export function pendingEvents(): number {
  return queue.length;
}

/** 화면 숨김·다시 보임을 기록하고, 숨길 때 남은 기록을 보낸다. */
export function watchVisibility(): () => void {
  const onChange = () => {
    if (document.visibilityState === "hidden") {
      track("visibility_hidden");
      void flushEvents(true);
    } else {
      track("visibility_visible");
    }
  };
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}
