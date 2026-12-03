// ㅈ·ㅊ·ㅉ 새 단어 단계. 1-A·1-B는 학습자에게 '1단계' 하나로 보인다.
// 다섯 단계 모두 결과와 상관없이 낱말 화면을 연다(2026-12-02 결정: 기준을 못 넘어도 다음 단계를 열 수 있게).
import { useEffect, useState } from "react";
import type { CoreProgressView, CourseView } from "../../../server/preview/contract.ts";
import { previewApi } from "../../preview/api";
import { flushEvents } from "../../preview/telemetry";

export type StageNo = 1 | 2 | 3 | 4 | 5;

/** 진도를 불러오기 전에 쌓인 학습 기록 전송을 기다리는 최대 시간 */
export const FLUSH_WAIT_MS = 1500;

export type StageRow = {
  no: StageNo;
  name: string;
  count: number;
  samples: string[];
  /** 낱말 화면을 열 수 있는 단계 */
  open: boolean;
};

export const CORE_GROUP_ID = "j_ch_jj";
export const OPEN_STAGES: StageNo[] = [1, 2, 3, 4, 5];

/** 화면에 쓰는 짧은 단계 이름(로드맵 제목은 길어서 줄에 들어가지 않는다). */
export const STAGE_NAMES: Record<StageNo, string> = {
  1: "모음 사이",
  2: "받침 ㄴ·ㅁ·ㅇ·ㄹ 뒤",
  3: "첫소리 ㅣ·ㅜ·ㅡ 앞",
  4: "첫소리 ㅏ·ㅓ·ㅗ 앞",
  5: "받침과 소리 바뀜",
};

export function stageOf(value: string | null): StageNo {
  const no = Number(value);
  return no === 2 || no === 3 || no === 4 || no === 5 ? no : 1;
}

export function wordsPath(stage: StageNo, word?: string): string {
  const params = new URLSearchParams();
  if (stage > 1) params.set("stage", String(stage));
  if (word) params.set("word", word);
  const query = params.toString();
  return query ? `/dictionary?${query}` : "/dictionary";
}

/** 과정 응답에서 ㅈ·ㅊ·ㅉ 단계 다섯 줄을 만든다. */
export function coreStageRows(course: CourseView | null): StageRow[] | null {
  const group = course?.groups.find((row) => row.id === CORE_GROUP_ID);
  if (!group) return null;
  const pick = (keys: string[]) => group.stages.filter((row) => keys.includes(row.stage));
  return ([1, 2, 3, 4, 5] as StageNo[]).map((no) => {
    const rows = pick(no === 1 ? ["Stage 1-A", "Stage 1-B", "Stage 1"] : [`Stage ${no}`]);
    return {
      no,
      name: STAGE_NAMES[no],
      count: rows.reduce((sum, row) => sum + row.count, 0),
      samples: rows.flatMap((row) => row.samples).slice(0, 4),
      open: OPEN_STAGES.includes(no),
    };
  });
}

/** 과정 순서에서 ㅈ·ㅊ·ㅉ 다음 자음 묶음(5단계 끝에서 잇는다). */
export function nextGroupOf(course: CourseView | null): { label: string; ready: boolean } | null {
  const core = course?.groups.find((row) => row.id === CORE_GROUP_ID);
  const next = core ? course?.groups.find((row) => row.order === core.order + 1) : undefined;
  return next ? { label: next.label, ready: next.status === "practice" } : null;
}

/** 단계 다섯 줄과 학습자 진도(1단계 카드를 모두 봤는지, 단계별 본 카드 수 — 서버가 학습 기록 word_viewed로 센다). */
export function useCoreStages(): {
  rows: StageRow[];
  stage1Done: boolean;
  progress: CoreProgressView | null;
  nextGroup: { label: string; ready: boolean } | null;
} | null {
  const [course, setCourse] = useState<CourseView | null>(null);
  useEffect(() => {
    let alive = true;
    // 방금 본 카드가 진도에 잡히도록, 쌓인 학습 기록을 먼저 보내고 끝나길 기다린 뒤 진도를 불러온다.
    // 보내기가 실패해도 진도 불러오기는 막지 않는다(실패 처리와 재시도는 telemetry가 맡는다).
    // 네트워크가 느려도 단계 줄이 오래 비지 않게 FLUSH_WAIT_MS까지만 기다린다. 늦게 간 기록은 다음 진도 갱신 때 잡힌다.
    let waited: ReturnType<typeof setTimeout> | null = null;
    Promise.race([
      flushEvents().catch(() => {}),
      new Promise<void>((resolve) => {
        waited = setTimeout(resolve, FLUSH_WAIT_MS);
      }),
    ])
      .then(() => {
        if (waited) clearTimeout(waited);
        return previewApi.course();
      })
      .then((view) => {
        if (alive) setCourse(view);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const rows = coreStageRows(course);
  return rows
    ? {
        rows,
        stage1Done: course?.progress?.stage1Done === true,
        progress: Array.isArray(course?.progress?.stages) ? course.progress : null,
        nextGroup: nextGroupOf(course),
      }
    : null;
}
