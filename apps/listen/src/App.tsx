// 해온 듣기 화면 묶음. 초대 링크 확인 → 글 넣기 → (목소리 고르기) → 이어 듣기.
// 글·만든 소리는 이 페이지 메모리에만 있다. 브라우저 저장소는 쓰지 않는다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { countChars, REQUEST_MAX_CHARS, splitParts, type Part } from "../shared/text.ts";
import { DEFAULT_RECIPE, describeRecipe, recipeKey, type Recipe, type SavedVoice } from "../shared/voices.ts";
import { api, ApiError, type Left, type MeView } from "./api.ts";
import { clearClips, silence, type ClipCache } from "./player/engine.ts";
import { SamplePlayer } from "./sample.ts";
import { HomeScreen } from "./screens/HomeScreen.tsx";
import { ListenScreen } from "./screens/ListenScreen.tsx";
import { LockedScreen } from "./screens/LockedScreen.tsx";
import { blockOf } from "./limits.ts";
import { VoicePicker } from "./screens/VoicePicker.tsx";

export type Voice = { recipe: Recipe; savedId: string | null };

export function voiceName(voice: Voice, saved: SavedVoice[]): string {
  const found = voice.savedId ? saved.find((row) => row.id === voice.savedId) : null;
  return found ? found.name : describeRecipe(voice.recipe).split(" · ")[0]!;
}

type Stage = { kind: "connecting" } | { kind: "locked"; reason: "no_link" | "link_gone" | "error" } | { kind: "ready" };

/** 주소 # 뒤의 k=토큰을 꺼내고 주소에서는 지운다. */
function takeToken(): string | null {
  const match = /(?:^#|&)k=([A-Za-z0-9_-]{43})(?:&|$)/.exec(window.location.hash);
  if (!window.location.hash) return null;
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return match?.[1] ?? null;
}

export function App() {
  const [stage, setStage] = useState<Stage>({ kind: "connecting" });
  const [me, setMe] = useState<MeView | null>(null);
  const [text, setText] = useState("");
  const [voice, setVoice] = useState<Voice>({ recipe: DEFAULT_RECIPE, savedId: null });
  const [view, setView] = useState<"home" | "listen">("home");
  const [picker, setPicker] = useState<null | "home" | "listen">(null);
  const [session, setSession] = useState<{ id: number; parts: Part[] } | null>(null);
  const cache = useRef<ClipCache>(new Map());
  /** 지금 캐시에 소리가 든 글. 다른 글을 들으면 캐시를 비운다(휴대폰 메모리). */
  const cachedText = useRef<string | null>(null);
  /** 이어 듣기가 쓰는 소리 요소. '듣기'를 누른 순간에 깨워야 iOS가 나중 재생을 막지 않는다. */
  const listenAudio = useMemo(() => new Audio(), []);
  /** 주소에서 지운 링크 토큰. 연결이 잠깐 실패해도 '다시 시도'에 쓴다(메모리에만). */
  const pendingToken = useRef<string | null>(null);

  const onLeft = useCallback((left: Left) => {
    setMe((current) =>
      current ? { ...current, remaining: left.month, used: Math.max(0, current.limit - left.month), remainingToday: left.today } : current,
    );
  }, []);
  const sample = useMemo(() => new SamplePlayer(onLeft), [onLeft]);

  const connect = useCallback(async () => {
    pendingToken.current = takeToken() ?? pendingToken.current;
    const token = pendingToken.current;
    try {
      const view = token ? await api.claim(token) : await api.me();
      pendingToken.current = null;
      setMe(view);
      if (view.voices[0]) setVoice({ recipe: view.voices[0].recipe, savedId: view.voices[0].id });
      setStage({ kind: "ready" });
    } catch (error) {
      if (error instanceof ApiError && error.code === "invite_unavailable") {
        pendingToken.current = null;
        setStage({ kind: "locked", reason: "link_gone" });
      }
      else if (error instanceof ApiError && error.code === "not_connected") setStage({ kind: "locked", reason: "no_link" });
      else setStage({ kind: "locked", reason: "error" });
    }
  }, []);

  // 처음 한 번만 연결한다(개발 모드에서 effect가 두 번 돌아도 링크 확인이 겹치지 않게).
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void connect();
  }, [connect]);

  // 쓰는 도중 링크가 끊기면(새 링크·끊기) 잠금 화면으로
  const lose = useCallback(() => {
    listenAudio.pause();
    setPicker(null);
    setStage({ kind: "locked", reason: "link_gone" });
  }, [listenAudio]);
  useEffect(
    () =>
      sample.subscribe(() => {
        if (sample.getSnapshot().error === "not_connected") lose();
      }),
    [sample, lose],
  );

  // 뒤로 가기: 이어 듣기 → 글 넣기
  useEffect(() => {
    const onPop = () => {
      setPicker(null);
      setView("home");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const startListening = (input: string) => {
    const parts = splitParts(input);
    if (parts.length === 0) return;
    sample.stop();
    // 사용자 동작 안에서 소리 요소를 깨운다(iOS).
    listenAudio.src = silence();
    listenAudio.play().catch(() => {});
    if (cachedText.current !== input) {
      clearClips(cache.current);
      cachedText.current = input;
    }
    setSession((current) => ({ id: (current?.id ?? 0) + 1, parts }));
    setView("listen");
    window.history.pushState({ view: "listen" }, "");
  };

  const backHome = (clear: boolean) => {
    if (clear) {
      setText("");
      clearClips(cache.current);
      cachedText.current = null;
    }
    setView("home");
    if (window.history.state?.view === "listen") window.history.back();
  };

  const chooseVoice = (next: Voice) => {
    setVoice(next);
    setPicker(null);
  };

  const saveVoice = async (name: string, recipe: Recipe) => {
    const saved = await api.saveVoice(name, recipe);
    setMe((current) => (current ? { ...current, voices: [...current.voices, saved] } : current));
    return saved;
  };

  const deleteVoice = async (id: string) => {
    await api.deleteVoice(id);
    setMe((current) => (current ? { ...current, voices: current.voices.filter((row) => row.id !== id) } : current));
    setVoice((current) => (current.savedId === id ? { recipe: current.recipe, savedId: null } : current));
  };

  if (stage.kind === "connecting") {
    return (
      <div className="ls-page ls-center" aria-busy="true">
        <p className="ls-muted">들어가는 중이에요…</p>
      </div>
    );
  }
  if (stage.kind === "locked" || !me) {
    return <LockedScreen reason={stage.kind === "locked" ? stage.reason : "error"} onRetry={() => void connect()} />;
  }

  const saved = me.voices;
  const name = voiceName(voice, saved);

  return (
    <>
      {view === "home" || !session ? (
        <HomeScreen
          me={me}
          text={text}
          onText={setText}
          voice={voice}
          voiceName={name}
          sample={sample}
          onPickSaved={(row) => setVoice({ recipe: row.recipe, savedId: row.id })}
          onOpenPicker={() => setPicker("home")}
          onListen={startListening}
        />
      ) : (
        <ListenScreen
          key={session.id}
          parts={session.parts}
          recipe={voice.recipe}
          voiceName={name}
          cache={cache.current}
          sample={sample}
          pickerOpen={picker !== null}
          audio={listenAudio}
          onLeft={onLeft}
          onLost={lose}
          onEdit={() => backHome(false)}
          onNew={() => backHome(true)}
          onOpenPicker={() => {
            setPicker("listen");
          }}
        />
      )}
      {picker ? (
        <VoicePicker
          key={`${picker}-${recipeKey(voice.recipe)}-${voice.savedId ?? ""}`}
          from={picker}
          initial={voice}
          saved={saved}
          block={blockOf(me)}
          ownText={text}
          sample={sample}
          onClose={() => {
            sample.stop();
            setPicker(null);
          }}
          onUse={(next, listen) => {
            sample.stop();
            chooseVoice(next);
            // 글 넣기에서 '이 목소리로 듣기'를 누르면, 들을 수 있는 글이 있을 때 바로 듣기로 넘어간다.
            const count = countChars(text);
            if (listen && picker === "home" && count > 0 && count <= REQUEST_MAX_CHARS && !blockOf(me)) startListening(text);
          }}
          onSave={saveVoice}
          onDelete={deleteVoice}
        />
      ) : null}
    </>
  );
}
