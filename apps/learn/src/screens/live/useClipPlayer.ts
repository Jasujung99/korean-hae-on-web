import { useCallback, useEffect, useRef, useState } from "react";

/** 두 문장을 이어 들려줄 때 사이에 두는 시간 */
const GAP_MS = 1200;

/** 문장 음원을 차례로 들려준다. 새로 누르거나 화면을 떠나면 앞의 소리를 멈춘다. */
export function useClipPlayer() {
  const [playing, setPlaying] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const run = useRef(0);
  const element = useRef<HTMLAudioElement | null>(null);

  const stop = useCallback(() => {
    run.current += 1;
    element.current?.pause();
    element.current = null;
    setPlaying(null);
  }, []);

  const play = useCallback(
    async (clips: { clip: string; url: string }[]) => {
      stop();
      setFailed(false);
      const ticket = run.current;
      for (const [index, { clip, url }] of clips.entries()) {
        if (index > 0) await new Promise((done) => setTimeout(done, GAP_MS));
        if (ticket !== run.current) return;
        setPlaying(clip);
        const audio = new Audio(url);
        element.current = audio;
        const ok = await new Promise<boolean>((done) => {
          audio.addEventListener("ended", () => done(true));
          audio.addEventListener("pause", () => done(true));
          audio.addEventListener("error", () => done(false));
          audio.play().catch(() => done(false));
        });
        if (ticket !== run.current) return;
        if (!ok) {
          setFailed(true);
          break;
        }
      }
      setPlaying(null);
    },
    [stop],
  );

  useEffect(() => stop, [stop]);
  return { playing, failed, play, stop };
}
