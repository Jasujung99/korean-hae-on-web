// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { flushEvents, resetTelemetry, track } from "../../preview/telemetry";
import { FLUSH_WAIT_MS, useCoreStages } from "./stages";

function Probe() {
  const stages = useCoreStages();
  return <p>{stages ? `stage1Done=${String(stages.stage1Done)}` : "loading"}</p>;
}

const course = {
  note: "",
  sourceCommit: "",
  roadmapPriority: [],
  groups: [{ id: "j_ch_jj", label: "ㅈ·ㅊ·ㅉ", order: 1, status: "practice", stages: [{ stage: "Stage 1", count: 26, samples: [] }] }],
  progress: { stage1Done: true, stages: [] },
};

function stubFetch(options: { events?: () => Promise<Response> } = {}) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(typeof input === "string" ? input : input.toString(), "http://127.0.0.1:4174").pathname;
      calls.push(`${(init?.method ?? "GET").toUpperCase()} ${path}`);
      if (path === "/api/learn/events") {
        return options.events ? options.events() : new Response(JSON.stringify({ accepted: 1, duplicates: 0 }), { status: 200 });
      }
      if (path === "/api/learn/course") {
        return new Response(JSON.stringify(course), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404 });
    }),
  );
  return calls;
}

afterEach(async () => {
  cleanup();
  await flushEvents();
  resetTelemetry();
  vi.unstubAllGlobals();
});

describe("useCoreStages", () => {
  it("방금 본 카드 기록을 먼저 보낸 뒤에 진도(/api/learn/course)를 불러온다", async () => {
    const calls = stubFetch();
    track("word_viewed", { wordId: "w-1" }); // 1.2초 예약 전송이 아직 나가지 않은 상태
    render(<Probe />);
    await waitFor(() => expect(screen.getByText("stage1Done=true")).toBeInTheDocument());
    expect(calls).toEqual(["POST /api/learn/events", "GET /api/learn/course"]);
  });

  it("이미 기록을 보내는 중이어도 그 전송이 끝난 뒤에 진도를 불러온다", async () => {
    let finish: (() => void) | null = null;
    const calls = stubFetch({
      events: () =>
        new Promise<Response>((resolve) => {
          finish = () => resolve(new Response(JSON.stringify({ accepted: 1, duplicates: 0 }), { status: 200 }));
        }),
    });
    track("word_viewed", { wordId: "w-1" });
    void flushEvents(); // 보내는 중
    render(<Probe />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls).toEqual(["POST /api/learn/events"]); // 전송이 끝나기 전에는 진도를 묻지 않는다
    finish!();
    await waitFor(() => expect(screen.getByText("stage1Done=true")).toBeInTheDocument());
    expect(calls).toEqual(["POST /api/learn/events", "GET /api/learn/course"]);
  });

  it("기록을 보내지 못해도 진도 불러오기는 막지 않는다", async () => {
    const calls = stubFetch({ events: async () => new Response(JSON.stringify({ error: "not_connected" }), { status: 401 }) });
    track("word_viewed", { wordId: "w-1" });
    render(<Probe />);
    await waitFor(() => expect(screen.getByText("stage1Done=true")).toBeInTheDocument());
    expect(calls).toEqual(["POST /api/learn/events", "GET /api/learn/course"]);
  });

  it("기록 전송이 오래 걸리면 기다림을 끊고 진도를 먼저 불러온다", async () => {
    let finish: (() => void) | null = null;
    const calls = stubFetch({
      events: () =>
        new Promise<Response>((resolve) => {
          finish = () => resolve(new Response(JSON.stringify({ accepted: 1, duplicates: 0 }), { status: 200 }));
        }),
    });
    track("word_viewed", { wordId: "w-1" });
    render(<Probe />);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(calls).toEqual(["POST /api/learn/events"]);
    await waitFor(() => expect(screen.getByText("stage1Done=true")).toBeInTheDocument(), { timeout: FLUSH_WAIT_MS + 1000 });
    expect(calls).toEqual(["POST /api/learn/events", "GET /api/learn/course"]);
    finish!();
  });

  it("보낼 기록이 없으면 바로 진도를 불러온다", async () => {
    const calls = stubFetch();
    render(<Probe />);
    await waitFor(() => expect(screen.getByText("stage1Done=true")).toBeInTheDocument());
    expect(calls).toEqual(["GET /api/learn/course"]);
  });
});
