// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import type { WordView } from "../../server/preview/contract.ts";

const fixtures = vi.hoisted(() => {
  let playing: string | null = null;
  let release: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const emit = () => {
    for (const listener of listeners) listener();
  };
  const word: WordView = {
    id: "w-jada",
    word: "자다",
    pos: "동",
    consonant: "ㅈ",
    substage: "1-A",
    positionLabel: "모음 사이",
    gloss: "잠을 자다.",
    scene: "밤에",
    example: "아이가 일찍 자요.",
    related: "",
    wordAudioRef: "ref-word",
    exampleAudioRef: "ref-example",
    voices: [
      { key: "charon", label: "남성", wordRef: "ref-word-c", exampleRef: "ref-example-c" },
      { key: "erinome", label: "여성(1)", wordRef: "ref-word-e", exampleRef: "ref-example-e" },
      { key: "sulafat", label: "여성(2)", wordRef: "ref-word-s", exampleRef: "ref-example-s" },
    ],
    wordVoice: "여성(1)",
    exampleVoice: "여성(1)",
    step: 1,
    stepLabel: "기준점 잡기",
    pairGroupId: "jada",
    contrastTier: 1,
    partners: [{ consonant: "ㅊ", word: "차다", audioRef: "ref-partner" }],
    dict: null,
    extraExamples: [],
  };
  return {
    word,
    get: () => playing,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    play: vi.fn((_ref: string | null, role: string) => {
      playing = role;
      emit();
      return new Promise<void>((resolve) => {
        release = () => {
          playing = null;
          emit();
          resolve();
        };
      });
    }),
    finish: () => release?.(),
    reset: () => {
      playing = null;
      release = null;
      emit();
    },
  };
});

vi.mock("../preview/telemetry", () => ({ track: () => {}, flushEvents: async () => {} }));
vi.mock("../preview/api", () => ({
  previewApi: {
    words: async (stage?: number) =>
      stage === 2
        ? { words: [{ ...fixtures.word, id: "w-gongjang", word: "공장", wordAudioRef: "ref-gongjang", partners: [] }] }
        : { words: [fixtures.word] },
    course: async () => ({ note: "", sourceCommit: "", roadmapPriority: [], groups: [] }),
  },
}));
vi.mock("../preview/PracticeContext", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    usePractice: () => {
      const playing = useSyncExternalStore(fixtures.subscribe, fixtures.get, fixtures.get);
      return {
        playing,
        saved: [] as string[],
        toggleWord: () => {},
        playRole: fixtures.play,
      };
    },
  };
});
vi.mock("./canvas/DictTabs", () => ({ DictTabs: () => null }));
vi.mock("./live/DictInline", () => ({ DictInline: () => null }));

const { CanvasWords } = await import("./canvas/CanvasWords");
const { WordsLive } = await import("./live/WordsLive");

afterEach(() => {
  cleanup();
  fixtures.reset();
  fixtures.play.mockClear();
});

function renderAt(screenName: "canvas" | "live") {
  render(
    <MemoryRouter initialEntries={["/dictionary?word=w-jada"]}>
      {screenName === "canvas" ? <CanvasWords /> : <WordsLive />}
    </MemoryRouter>,
  );
}

describe("word card playback", () => {
  it("tags word-card plays with the open card's word id", async () => {
    for (const screenName of ["canvas", "live"] as const) {
      renderAt(screenName);
      const partner = await screen.findByRole("button", { name: /차다/ });
      fireEvent.click(partner);
      expect(fixtures.play).toHaveBeenLastCalledWith("ref-partner", "partner", "차다", "w-jada");
      fixtures.finish();
      cleanup();
      fixtures.reset();
    }
  });

  it("tags the stage-2 preview with that word's own id, not the open card's", async () => {
    renderAt("canvas");
    const preview = await screen.findByRole("button", { name: /공장/ });
    fireEvent.click(preview);
    expect(fixtures.play).toHaveBeenLastCalledWith("ref-gongjang", "word", "공장", "w-gongjang");
  });

  it("tags the head word and its example with the open card's id", async () => {
    for (const screenName of ["canvas", "live"] as const) {
      renderAt(screenName);
      fireEvent.click(await screen.findByRole("button", { name: "여성(1) 단어 듣기" }));
      expect(fixtures.play).toHaveBeenLastCalledWith("ref-word-e", "word", "자다", "w-jada");
      fixtures.finish();
      await waitFor(() => expect(fixtures.get()).toBeNull());
      fireEvent.click(screen.getByRole("button", { name: "여성(1) 예문 듣기" }));
      expect(fixtures.play).toHaveBeenLastCalledWith("ref-example-e", "example", "아이가 일찍 자요.", "w-jada");
      fixtures.finish();
      cleanup();
      fixtures.reset();
    }
  });

  it("shows 듣는 중 only on the partner button in the canvas card", async () => {
    renderAt("canvas");
    const partner = await screen.findByRole("button", { name: /차다/ });
    const head = screen.getByRole("button", { name: "듣기" });
    const voice = screen.getByRole("button", { name: "여성(1) 단어 듣기" });

    fireEvent.click(voice);
    expect(voice).toHaveTextContent("듣는 중");
    expect(head).toHaveTextContent("듣기");
    expect(partner).not.toHaveTextContent("듣는 중");

    fixtures.finish();
    await waitFor(() => expect(voice).not.toHaveTextContent("듣는 중"));

    fireEvent.click(partner);
    expect(partner).toHaveTextContent("듣는 중");
    expect(head).toHaveTextContent("듣기");
    expect(voice).not.toHaveTextContent("듣는 중");
    expect(voice).not.toHaveClass("is-on");
  });

  it("shows the listening dots only on the partner button in the live card", async () => {
    renderAt("live");
    const partner = await screen.findByRole("button", { name: /차다/ });
    const voice = screen.getByRole("button", { name: "여성(1) 단어 듣기" });

    fireEvent.click(voice);
    expect(voice).toHaveAccessibleName(/듣는 중/);
    expect(voice.querySelector(".voice-dots")).not.toBeNull();

    fixtures.finish();
    await waitFor(() => expect(voice).not.toHaveAccessibleName(/듣는 중/));

    fireEvent.click(partner);
    expect(partner).toHaveAccessibleName(/듣는 중/);
    expect(partner.querySelector(".voice-dots")).not.toBeNull();
    expect(voice).not.toHaveAccessibleName(/듣는 중/);
    expect(voice.querySelector(".voice-dots")).toBeNull();
  });

  it("hides the unsaved 내 단어에 담기 button on the live word card and still plays audio", async () => {
    renderAt("live");
    const heading = await screen.findByRole("heading", { name: "자다" });
    expect(heading).toBeInTheDocument();
    expect(screen.getByText("잠을 자다.")).toBeInTheDocument();
    expect(screen.getByText("아이가 일찍 자요.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /내 단어에 담기/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/내 단어에 담/)).not.toBeInTheDocument();

    const voice = screen.getByRole("button", { name: "여성(1) 단어 듣기" });
    fireEvent.click(voice);
    expect(voice).toHaveAccessibleName(/듣는 중/);
    expect(fixtures.play).toHaveBeenCalled();
    fixtures.finish();
    await waitFor(() => expect(voice).not.toHaveAccessibleName(/듣는 중/));
  });
});
