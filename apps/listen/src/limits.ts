// 몫을 다 썼을 때의 안내 글. 글 넣기·이어 듣기·목소리 고르기가 같은 말을 쓴다.
import { monthKey, pacificDay } from "../shared/text.ts";
import type { ApiErrorCode, Left, MeView } from "./api.ts";

export type LimitCode = Extract<ApiErrorCode, "paused" | "monthly_limit" | "daily_limit" | "monthly_total" | "daily_total">;

const KEEP = "이미 만든 소리는 계속 들을 수 있어요.";

const TEXT: Record<LimitCode, { title: string; detail: string }> = {
  paused: { title: "지금은 새로 만들 수 없어요.", detail: "선생님이 잠시 멈춰 두었어요. 필요하면 선생님에게 말씀해 주세요." },
  monthly_limit: { title: "이번 달 몫을 다 썼어요.", detail: `다음 달 1일에 다시 채워져요. ${KEEP}` },
  daily_limit: { title: "오늘 몫을 다 썼어요.", detail: `오후 5시쯤(한국 시간) 다시 채워져요. ${KEEP}` },
  // 내 몫은 남았지만 모두가 함께 쓰는 전체 한도가 찬 드문 경우
  monthly_total: { title: "이번 달에 만들 수 있는 양이 모두 찼어요.", detail: `다음 달 1일에 다시 채워져요. ${KEEP}` },
  daily_total: { title: "오늘 만들 수 있는 양이 모두 찼어요.", detail: `오후 5시쯤(한국 시간) 다시 채워져요. ${KEEP}` },
};

export function limitText(code: ApiErrorCode | null | undefined): { title: string; detail: string } | null {
  return code && code in TEXT ? TEXT[code as LimitCode] : null;
}

/** 만들지 못한 까닭과 할 일 */
export function failText(code: ApiErrorCode): string {
  const limit = limitText(code);
  if (limit) return `${limit.title} ${limit.detail}`;
  if (code === "busy") return "요청이 몰렸어요. 잠시 뒤 다시 시도해 주세요.";
  if (code === "work_gone") return "작업 내역에서 지운 글이에요. 글 넣기에서 다시 들어 주세요.";
  if (code === "too_many_works") return "작업 내역이 가득 찼어요. 쓰지 않는 것을 지운 뒤 다시 시도해 주세요.";
  return "나머지를 다 만들지 못했어요. 만든 데까지는 보관했으니 다시 시도해 주세요.";
}

/** 서버가 알려 준 남은 양을 반영한다. 멈춤이 아닌 답이 왔으면 선생님이 멈춤을 푼 것이다. */
export function applyLeft(me: MeView, left: Left, code?: ApiErrorCode): MeView {
  return {
    ...me,
    remaining: left.month,
    used: Math.max(0, me.limit - left.month),
    remainingToday: left.today,
    paused: code === "paused",
  };
}

/** 몫이 새로 채워지는 때(하루·달)가 바뀌었는지 견주는 값 */
export function periodKey(now: Date): string {
  return `${pacificDay(now)} ${monthKey(now)}`;
}

/** 지금 새 소리를 만들 수 없는 까닭. 만들 수 있으면 null */
export function blockOf(me: Pick<MeView, "paused" | "remaining" | "remainingToday">): LimitCode | null {
  if (me.paused) return "paused";
  if (me.remaining <= 0) return "monthly_limit";
  if (me.remainingToday <= 0) return "daily_limit";
  return null;
}
