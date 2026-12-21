// 받기(시안 '받기와 작업 내역'). 이어 듣기의 받기 칸과, 덜 만든 소리를 받으려 할 때 묻는 창.
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { soundUrl, textUrl, type MeView } from "../api.ts";
import { lengthText, makingMinutes, number, roughText, sizeText, workSeconds } from "../format.ts";
import { blockOf, failText } from "../limits.ts";
import type { Work } from "../work.ts";
import { DownloadIcon, Spinner } from "./icons.tsx";

/** 브라우저의 받기 창으로 넘긴다. 파일은 서버가 바로 보내므로 긴 소리도 이 페이지 메모리를 쓰지 않는다. */
function download(url: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = "";
  document.body.append(link);
  link.click();
  link.remove();
}

/** 받기 단추. 누르면 잠깐 '받고 있어요'로 바뀐다. before가 false를 돌려주면 받지 않는다(묻는 창을 열 때). */
export function GetButton(props: {
  url: string | null;
  label: string;
  className: string;
  /** 어느 글인지 알려 주는 이름(작업 내역) */
  name?: string;
  before?: () => Promise<boolean> | boolean;
  onDone?: () => void;
}) {
  const [state, setState] = useState<"idle" | "checking" | "started">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const press = async () => {
    if (!props.url || state === "checking") return;
    setState("checking");
    const go = props.before ? await props.before() : true;
    if (!go) {
      setState("idle");
      return;
    }
    download(props.url);
    setState("started");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 3000);
    props.onDone?.();
  };
  return (
    <button type="button" className={`${props.className} ls-get`} disabled={!props.url} aria-label={props.name && state !== "started" ? `${props.name} ${props.label}` : undefined} onClick={() => void press()}>
      {state === "started" ? null : <DownloadIcon />}
      <span aria-live="polite">{state === "started" ? "받고 있어요" : props.label}</span>
    </button>
  );
}

/** 가운데 창(PC)·아래 시트(휴대폰). 열릴 때 초점을 옮기고, 닫히면 누른 단추로 돌려준다. */
export function Dialog({ title, onClose, closeLabel = "닫기", children }: { title: string; onClose: () => void; closeLabel?: string | null; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    box.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close.current();
      if (event.key !== "Tab" || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>("button:not(:disabled)")];
      const [first, last] = [items[0], items.at(-1)];
      if (event.shiftKey ? document.activeElement === first || document.activeElement === box.current : document.activeElement === last) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, []);
  return (
    <div className="ls-backdrop is-ask" onClick={onClose}>
      <div className="ls-ask" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={box} onClick={(event) => event.stopPropagation()}>
        <span className="ls-grip ls-mo" aria-hidden="true" />
        <div className="ls-ask-head">
          <h2 id={id} className="ls-ask-title">
            {title}
          </h2>
          {closeLabel ? (
            <button type="button" className="ls-text-btn" onClick={onClose}>
              {closeLabel}
            </button>
          ) : null}
        </div>
        {children}
      </div>
    </div>
  );
}

export type Shortage = { id: string; bytes: number; chars: number; madeChars: number; /** 더 만들어야 하는 부분 수·글자 수 */ parts: number; needChars: number };

/** 덜 만든 소리를 받으려 할 때. 몫이 모자라면 만든 것만 받게 한다. */
export function AskMore({ me, lack, onFill, onClose }: { me: MeView; lack: Shortage; onFill: () => void; onClose: () => void }) {
  const { made, total } = workSeconds(lack);
  const some = lack.bytes > 0;
  const daily = lack.parts > me.remainingToday;
  const monthly = lack.needChars > me.remaining;
  const paused = blockOf(me) === "paused";
  const enough = !paused && !daily && !monthly;
  const title = enough ? "아직 다 만들지 않았어요" : paused ? "지금은 새로 만들 수 없어요" : monthly ? "이번 달에는 다 만들 수 없어요" : "오늘은 다 만들 수 없어요";
  const state = (
    <>
      {some ? `지금까지 ${lengthText(made)}를 만들었어요.` : "아직 만든 소리가 없어요."}
      <br />
      전체는 {roughText(total)}이에요.
    </>
  );
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="ls-ask-part">
        <p className="ls-ask-text">
          {enough ? (
            state
          ) : paused ? (
            <>선생님이 잠시 멈춰 두었어요. 필요하면 선생님에게 말씀해 주세요.</>
          ) : monthly ? (
            <>
              나머지를 만들려면 {number(lack.needChars)}자가 필요해요.
              <br />
              이번 달은 {number(me.remaining)}자 남았고, 다음 달 1일에 다시 채워져요.
            </>
          ) : (
            <>
              나머지를 만들려면 {number(lack.parts)}번이 필요해요.
              <br />
              오늘은 {number(me.remainingToday)}번 남았고, 오후 5시쯤(한국 시간) 다시 채워져요.
            </>
          )}
        </p>
        <Bar ratio={total > 0 ? made / total : 0} />
      </div>
      {enough ? (
        <div className="ls-ask-part">
          <button type="button" className="ls-btn is-wide" onClick={onFill}>
            {some ? "나머지도 마저 만들기" : "소리 만들기"}
          </button>
          <p className="ls-hint ls-center-text">
            오늘 {number(lack.parts)}번, 이번 달 {number(lack.needChars)}자를 더 써요. 약 {makingMinutes(lack.parts)}분 걸려요.
          </p>
        </div>
      ) : null}
      {some ? (
        <div className="ls-ask-part">
          <GetButton url={soundUrl(lack.id)} label="지금까지 만든 것만 받기" className={enough ? "ls-btn is-outline is-wide" : "ls-btn is-wide"} />
          <p className="ls-hint ls-center-text">
            {enough ? "" : `${lengthText(made)} · `}MP3 · {sizeText(lack.bytes)}. 남은 양은 줄지 않아요.
          </p>
        </div>
      ) : null}
    </Dialog>
  );
}

function Bar({ ratio, plain = false }: { ratio: number; plain?: boolean }) {
  return (
    <div className={plain ? "ls-made is-plain" : "ls-made"} aria-hidden="true">
      <i style={{ width: `${Math.round(Math.min(1, ratio) * 100)}%` }} />
    </div>
  );
}

/** 지금 작업에서 보관한 양과 모자란 양 */
export function useReceive(work: Work) {
  const snap = useSyncExternalStore(work.subscribe, work.getSnapshot);
  const made = snap.made.filter((part) => part !== null);
  const row = {
    bytes: made.reduce((sum, part) => sum + part.bytes, 0),
    chars: work.parts.reduce((sum, part) => sum + part.chars, 0),
    madeChars: made.reduce((sum, part) => sum + work.parts[part.index]!.chars, 0),
  };
  return { snap, row, ...workSeconds(row), complete: made.length === work.parts.length };
}

/** 이어 듣기의 받기 칸. PC는 재생기 아래 상자, 휴대폰은 재생기 위의 띠. */
export function ReceiveBox({ work, me, layout, onHistory }: { work: Work; me: MeView; layout: "pc" | "mo"; onHistory: () => void }) {
  const { snap, row, made, total, complete } = useReceive(work);
  const [asking, setAsking] = useState(false);
  const some = row.bytes > 0;
  const pc = layout === "pc";

  // 막 만든 소리는 올리는 데 1~2초 걸린다. 그동안 눌러도 덜 만든 것으로 묻지 않게 기다린다.
  const beforeSound = async () => {
    await work.settle();
    const now = work.getSnapshot();
    if (now.made.every((part) => part !== null)) return true;
    setAsking(true);
    return false;
  };
  const missing = asking ? work.missing() : [];

  const buttons = (
    <>
      <span className="ls-get-cell">
        <GetButton url={snap.id && (some || snap.unsaved) ? soundUrl(snap.id) : null} label="소리 받기" className="ls-btn" before={beforeSound} />
        {pc ? <span className="ls-get-note">{some ? `MP3 · ${sizeText(row.bytes)}` : "MP3"}</span> : null}
      </span>
      <span className="ls-get-cell">
        <GetButton url={snap.id ? textUrl(snap.id) : null} label="글 받기" className="ls-btn is-outline" />
        {pc ? <span className="ls-get-note">TXT</span> : null}
      </span>
    </>
  );
  const title = complete ? (pc ? "소리를 다 만들었어요." : "다 만들었어요") : some ? `${lengthText(made)} ${pc ? "만들었어요." : "만듦"}` : pc ? "소리를 만들고 있어요." : "만들고 있어요";
  const detail = complete ? (pc ? `${lengthText(made)}를 파일 하나로 받아요.` : `MP3 · ${sizeText(row.bytes)}`) : `전체는 ${roughText(total)}${pc ? "이에요. 뒷부분은 듣는 동안 준비해요." : ""}`;
  const problem = snap.fillError ? failText(snap.fillError) : snap.unsaved ? "만든 소리를 보관하지 못했어요. 소리 받기를 누르면 다시 해 볼게요." : null;

  return (
    <section className={pc ? "ls-receive" : "ls-receive is-strip"} aria-label="받기">
      {snap.filling ? (
        <div className="ls-filling" role="status">
          <div className="ls-filling-row">
            <Spinner size={22} />
            <span className="ls-receive-text">
              <span className="ls-filling-title">나머지를 만들고 있어요</span>
              <span className="ls-get-note">
                {roughText(total).slice(2)} 중 {lengthText(made)}까지 · 약 {makingMinutes(snap.made.filter((part) => part === null).length)}분 남음
              </span>
            </span>
            <button type="button" className="ls-pill" onClick={() => work.stopFill()}>
              그만두기
            </button>
          </div>
          <Bar ratio={total > 0 ? made / total : 0} plain />
        </div>
      ) : (
        <div className="ls-receive-main">
          <span className="ls-receive-text">
            <span className="ls-receive-title">{title}</span>
            <span className={pc ? "ls-hint" : "ls-get-note"}>{detail}</span>
          </span>
          <span className="ls-get-row">{buttons}</span>
        </div>
      )}
      {problem && !snap.filling ? (
        <p className="ls-hint ls-error" role="alert">
          {problem}
        </p>
      ) : null}
      {pc ? (
        <p className="ls-receive-foot">
          {snap.filling ? (
            "화면을 닫으면 그때까지 만든 소리만 작업 내역에 남아요."
          ) : (
            <>
              나중에 받아도 돼요.{" "}
              <button type="button" className="ls-inline-link" onClick={onHistory}>
                작업 내역
              </button>
              에 계속 있어요.
            </>
          )}
        </p>
      ) : null}
      {asking && snap.id ? (
        <AskMore
          me={me}
          lack={{ id: snap.id, ...row, parts: missing.length, needChars: missing.reduce((sum, part) => sum + part.chars, 0) }}
          onFill={() => {
            setAsking(false);
            void work.fill();
          }}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </section>
  );
}
