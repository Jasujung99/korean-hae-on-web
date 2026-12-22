// 해온 듣기 화면 묶음. 초대 링크 확인 → 글 넣기 → (목소리 고르기) → 이어 듣기, 그리고 작업 내역.
// 들은 글과 만든 소리는 서버의 작업 내역에 남는다(지울 때까지). 브라우저 저장소는 쓰지 않는다.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { countChars, REQUEST_MAX_CHARS } from "../shared/text.ts";
import { DEFAULT_RECIPE, describeRecipe, recipeKey, sameRecipe, type Recipe, type SavedVoice } from "../shared/voices.ts";
import { api, ApiError, type ApiErrorCode, type Left, type MeView } from "./api.ts";
import { clearClips, silence, type ClipCache } from "./player/engine.ts";
import { SamplePlayer } from "./sample.ts";
import { draftWork } from "../shared/works.ts";
import { HistoryScreen } from "./screens/HistoryScreen.tsx";
import { HomeScreen } from "./screens/HomeScreen.tsx";
import { ListenScreen } from "./screens/ListenScreen.tsx";
import { LockedScreen } from "./screens/LockedScreen.tsx";
import { applyLeft, blockOf, periodKey } from "./limits.ts";
import { Work } from "./work.ts";
import { VoicePicker } from "./screens/VoicePicker.tsx";

export type Voice = { recipe: Recipe; savedId: string | null };

export function voiceName(voice: Voice, saved: SavedVoice[]): string {
  const found = voice.savedId ? saved.find((row) => row.id === voice.savedId) : null;
  return found ? found.name : describeRecipe(voice.recipe).split(" · ")[0]!;
}

type View = "home" | "listen" | "history";
/** 지금 듣는 글. input은 글 넣기에서 시작했을 때 넣은 그대로의 글(작업 내역에서 열었으면 null) */
type Session = { id: number; work: Work; input: string | null; play: boolean; fill: boolean };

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
  const [view, setView] = useState<View>("home");
  const [picker, setPicker] = useState<null | "home" | "listen">(null);
  const [session, setSession] = useState<Session | null>(null);
  const cache = useRef<ClipCache>(new Map());
  /** 이어 듣기가 쓰는 소리 요소. '듣기'를 누른 순간에 깨워야 iOS가 나중 재생을 막지 않는다. */
  const listenAudio = useMemo(() => new Audio(), []);
  /** 주소에서 지운 링크 토큰. 연결이 잠깐 실패해도 '다시 시도'에 쓴다(메모리에만). */
  const pendingToken = useRef<string | null>(null);

  /** 남은 양을 새로 받은 횟수. 다시 읽는 동안 더 새 값이 왔으면 읽은 값을 버린다. */
  const leftCount = useRef(0);
  const onLeft = useCallback((left: Left, code?: ApiErrorCode) => {
    leftCount.current += 1;
    setMe((current) => (current ? applyLeft(current, left, code) : current));
  }, []);
  /** 남은 양과 멈춤만 다시 읽는다. 실패하면 그대로 둔다(다음 요청 때 서버가 다시 판단한다). */
  const refresh = useCallback(async (): Promise<boolean> => {
    const before = leftCount.current;
    try {
      const view = await api.me();
      if (before === leftCount.current) setMe((current) => (current ? { ...view, voices: current.voices } : current));
      return true;
    } catch {
      return false;
    }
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

  // 화면을 열어 둔 채 몫이 다시 채워지거나(오후 5시쯤·다음 달) 선생님이 몫을 바꿀 수 있다.
  // 화면으로 돌아올 때, 그리고 보고 있는 동안 날이 바뀌면 다시 읽는다.
  const ready = stage.kind === "ready";
  useEffect(() => {
    if (!ready) return;
    let period = periodKey(new Date());
    const reread = async () => {
      const next = periodKey(new Date());
      if (await refresh()) period = next;
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") void reread();
    };
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && periodKey(new Date()) !== period) void reread();
    }, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ready, refresh]);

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

  // 뒤로 가기: 바로 앞 화면으로. 듣던 글로 돌아오면 멈춘 채 연다(단추를 눌러야 소리가 난다).
  const hasSession = session !== null;
  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      setPicker(null);
      const next = (event.state as { view?: View } | null)?.view ?? "home";
      if (next === "listen") setSession((current) => (current ? { ...current, play: false, fill: false } : current));
      setView(next === "listen" && !hasSession ? "home" : next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [hasSession]);

  const go = (next: View) => {
    if (next !== view) window.history.pushState({ view: next, from: view }, "");
    setView(next);
  };

  /** 사용자 동작 안에서 소리 요소를 깨운다(iOS). */
  const wake = () => {
    sample.stop();
    listenAudio.src = silence();
    listenAudio.play().catch(() => {});
  };

  const show = (work: Work, options: { input: string | null; play: boolean; fill: boolean }) => {
    // 다른 글의 소리는 메모리에서 비운다(휴대폰).
    if (session?.work !== work) clearClips(cache.current);
    setSession((current) => ({ id: (current?.id ?? 0) + 1, work, ...options }));
    go("listen");
  };

  const workDeps = useMemo(() => ({ onLeft, onLost: lose }), [onLeft, lose]);

  const startListening = (input: string) => {
    wake();
    // 같은 글을 같은 목소리로 다시 들으면 하던 작업을 잇는다. 목소리를 바꿨으면 새 작업으로 남긴다(먼저 만든 소리를 덮지 않게).
    if (session?.input === input && sameRecipe(session.work.recipe, voice.recipe)) {
      show(session.work, { input, play: true, fill: false });
      return;
    }
    const draft = draftWork(input);
    if (!draft) return;
    show(new Work(draft.text, draft.parts, voice.recipe, workDeps), { input, play: true, fill: false });
  };

  const openWork = async (id: string, options: { play: boolean; fill: boolean }) => {
    wake();
    const current = session?.work.getSnapshot().id === id ? session : null;
    const work = current?.work ?? Work.from(await api.work(id), workDeps);
    const saved = me?.voices.find((row) => sameRecipe(row.recipe, work.recipe));
    setVoice({ recipe: work.recipe, savedId: saved?.id ?? null });
    show(work, { input: current?.input ?? null, ...options });
  };

  const settle = useCallback(async () => {
    await session?.work.settle();
  }, [session]);

  const backHome = (action: "keep" | "edit" | "new") => {
    // 작업 내역에서 연 글을 고치면 그 글을 글 칸으로 가져온다.
    if (action === "edit" && session && session.input === null) {
      setText(session.work.text);
      setSession({ ...session, input: session.work.text });
    }
    if (action === "new") {
      setText("");
      setSession(null);
      clearClips(cache.current);
    }
    setView("home");
    const state = window.history.state as { view?: View; from?: View } | null;
    if (state?.from === "home") window.history.back();
    else if ((state?.view ?? "home") !== "home") window.history.pushState({ view: "home" }, "");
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
      {view === "history" ? (
        <HistoryScreen
          me={me}
          onOpen={openWork}
          onDeleted={(id) => {
            if (session?.work.getSnapshot().id !== id) return;
            setSession(null);
            clearClips(cache.current);
          }}
          settle={settle}
          onHome={() => backHome("keep")}
          onNew={() => backHome("new")}
          onLost={lose}
        />
      ) : view === "home" || !session ? (
        <HomeScreen
          me={me}
          text={text}
          onText={setText}
          voice={voice}
          voiceName={name}
          sample={sample}
          onPickSaved={(row) => setVoice({ recipe: row.recipe, savedId: row.id })}
          onOpenPicker={() => {
            setPicker("home");
            // 막혀 있다고 알던 것이 그사이 풀렸을 수 있다.
            if (blockOf(me)) void refresh();
          }}
          onListen={startListening}
          onHistory={() => {
            sample.stop();
            go("history");
          }}
        />
      ) : (
        <ListenScreen
          key={session.id}
          work={session.work}
          me={me}
          play={session.play}
          fill={session.fill}
          recipe={voice.recipe}
          voiceName={name}
          cache={cache.current}
          sample={sample}
          pickerOpen={picker !== null}
          audio={listenAudio}
          onLost={lose}
          onEdit={() => backHome("edit")}
          onNew={() => backHome("new")}
          onHistory={() => go("history")}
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
          leftToday={me.remainingToday}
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
