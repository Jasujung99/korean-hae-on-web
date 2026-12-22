// 시험 하나(/teach/test/:id): 문제를 들려주고 정답을 확인하는 화면, A4 시험지와 정답·해설지. 교사만 연다.
// 학습자는 종이에 답을 쓴다. 맞음·틀림 표시는 이 화면에만 있고 저장하지 않는다.
// 빈칸 받아쓰기 시험은 이 파일이, 묶음 시험은 SetTestViews.tsx가 그린다.
import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { type ListeningTest, type TestItem, type TestSentence } from "../../../content/listening-test.ts";
import type { ListeningTestView } from "../../../server/content/listening-tests.ts";
import { PreviewApiError, teacherApi } from "../../preview/api";
import { ScreenTitle } from "../../ui";
import { PlayIcon } from "../PlayIcon";
import { hasBothParts, SET_PAPER_PARTS, SetAnswerSheet, SetPaper, SetPlayView, type PaperPart } from "./SetTestViews";
import { useClipPlayer } from "./useClipPlayer";

const BLANK_MARKS = ["①", "②", "③", "④"];

type Mark = "right" | "wrong";
const markKey = (no: number, blank: number) => `${no}-${blank}`;

/** 빈칸 바로 뒤에 붙는 조사와 문장부호. 줄이 바뀔 때 빈칸과 떨어지지 않게 한 덩어리로 묶는다. */
const attachedTo = (sentence: TestSentence, index: number): string => {
  const next = sentence.parts[index + 1];
  return next && "text" in next ? (/^\S+/.exec(next.text)?.[0] ?? "") : "";
};

function SentenceLine({ item, sentence, shown }: { item: TestItem; sentence: TestSentence; shown: boolean }) {
  return (
    <p className="lt-sentence" lang="ko">
      {sentence.speaker ? <b className="lt-speaker">{sentence.speaker}</b> : null}
      {sentence.parts.map((part, index) => {
        if ("text" in part) {
          const taken = index > 0 ? attachedTo(sentence, index - 1).length : 0;
          return <span key={index}>{part.text.slice(taken)}</span>;
        }
        return (
          <span key={index} className="lt-keep">
            {shown ? (
              <strong className="lt-answer">{item.answers[part.blank]}</strong>
            ) : (
              <span className="lt-blank">
                <span className="visually-hidden">빈칸</span>
                {item.answers.length > 1 ? <span aria-hidden="true">{BLANK_MARKS[part.blank]}</span> : null}
              </span>
            )}
            {attachedTo(sentence, index)}
          </span>
        );
      })}
    </p>
  );
}

function PlayView({ test, audio }: { test: ListeningTest; audio: Record<string, string> }) {
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  const [marks, setMarks] = useState<Readonly<Record<string, Mark>>>({});
  const player = useClipPlayer();
  const item = test.items[at]!;
  const open = shown.has(item.no);
  const clips = item.sentences.flatMap((row) => (audio[row.clip] ? [{ clip: row.clip, url: audio[row.clip]! }] : []));
  const missing = test.items.flatMap((row) => row.sentences).filter((row) => !audio[row.clip]).length;
  const values = Object.values(marks);
  const right = values.filter((mark) => mark === "right").length;

  const go = (next: number) => {
    player.stop();
    setAt(next);
  };
  const toggleAnswer = () => {
    const next = new Set(shown);
    if (!next.delete(item.no)) next.add(item.no);
    setShown(next);
  };
  const setMark = (key: string, mark: Mark) => {
    const next = { ...marks };
    if (next[key] === mark) delete next[key];
    else next[key] = mark;
    setMarks(next);
  };
  const stateOf = (row: TestItem) => {
    const own = row.answers.map((_, blank) => marks[markKey(row.no, blank)]);
    if (own.some((mark) => !mark)) return null;
    return own.every((mark) => mark === "right") ? "맞음" : "틀림";
  };

  return (
    <div className="lt-play">
      {missing > 0 ? <p className="lt-notice">아직 음원이 없는 문장이 {missing}개 있어요.</p> : null}
      <nav className="lt-numbers" aria-label="문항 고르기">
        {test.items.map((row, index) => {
          const state = stateOf(row);
          return (
            <button
              key={row.no}
              type="button"
              className={state === "맞음" ? "is-right" : state === "틀림" ? "is-wrong" : undefined}
              aria-current={index === at ? "true" : undefined}
              aria-label={`${row.no}번${state ? ` ${state}` : ""}`}
              onClick={() => go(index)}
            >
              {row.no}
            </button>
          );
        })}
      </nav>

      <section className="lt-card" aria-labelledby="lt-item-title">
        <header>
          <h3 id="lt-item-title">{item.no}번</h3>
          <p className="tc-label">
            {item.type === "shared"
              ? "두 문장에 공통으로 들어가는 말을 쓰세요."
              : item.answers.length > 1
                ? "빈칸 두 곳에 들어갈 말을 쓰세요."
                : "빈칸에 들어갈 말을 쓰세요."}
          </p>
        </header>
        <ol className="lt-lines">
          {item.sentences.map((sentence, index) => {
            const url = audio[sentence.clip];
            const on = player.playing === sentence.clip;
            return (
              <li key={sentence.clip} className={on ? "is-playing" : undefined}>
                <button
                  type="button"
                  className="lt-play-one"
                  disabled={!url}
                  aria-label={on ? `${index + 1}번째 문장 멈추기` : `${index + 1}번째 문장 듣기`}
                  onClick={() => (on ? player.stop() : url ? void player.play([{ clip: sentence.clip, url }]) : undefined)}
                >
                  {on ? <span className="lt-stop" aria-hidden="true" /> : <PlayIcon />}
                </button>
                <div>
                  <SentenceLine item={item} sentence={sentence} shown={open} />
                  {open && sentence.translation ? (
                    <p className="lt-translation" lang="en">
                      {sentence.translation}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
        {player.failed ? (
          <p className="acct-error" role="alert">
            소리를 들려주지 못했어요. 다시 눌러 주세요.
          </p>
        ) : null}
        <div className="lt-actions">
          {item.sentences.length > 1 ? (
            <button type="button" disabled={clips.length === 0} onClick={() => void player.play(clips)}>
              이어서 듣기
            </button>
          ) : null}
          <button type="button" className="primary" aria-expanded={open} onClick={toggleAnswer}>
            {open ? "정답 가리기" : "정답 보기"}
          </button>
        </div>

        {open ? (
          <div className="lt-check">
            {item.answers.map((answer, blank) => {
              const key = markKey(item.no, blank);
              return (
                <div key={key} className="lt-mark" role="group" aria-label={`${answer} 채점`}>
                  <strong>
                    {item.answers.length > 1 ? `${BLANK_MARKS[blank]} ` : ""}
                    {answer}
                  </strong>
                  {item.accept[blank]?.length ? <span className="tc-label">이것도 맞아요: {item.accept[blank]!.join(", ")}</span> : null}
                  <button type="button" aria-pressed={marks[key] === "right"} onClick={() => setMark(key, "right")}>
                    맞음
                  </button>
                  <button type="button" aria-pressed={marks[key] === "wrong"} onClick={() => setMark(key, "wrong")}>
                    틀림
                  </button>
                </div>
              );
            })}
            {item.ko ? <p className="lt-explain">{item.ko}</p> : null}
            {item.en ? (
              <p className="lt-explain" lang="en">
                {item.en}
              </p>
            ) : null}
            {item.note ? (
              <details className="lt-note">
                <summary>선생님용 설명</summary>
                <p>{item.note}</p>
              </details>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="lt-foot">
        <button type="button" disabled={at === 0} onClick={() => go(at - 1)}>
          이전
        </button>
        <p aria-live="polite">
          <strong>
            {right} / {test.answerCount}
          </strong>{" "}
          맞음 · 채점한 답 {values.length}개
        </p>
        <button type="button" disabled={at === test.items.length - 1} onClick={() => go(at + 1)}>
          다음
        </button>
      </div>
      {values.length > 0 ? (
        <button
          type="button"
          className="lt-reset"
          onClick={() => {
            setMarks({});
            setShown(new Set());
            go(0);
          }}
        >
          채점 지우고 처음부터
        </button>
      ) : null}
    </div>
  );
}

const PAPER_PARTS: { type: TestItem["type"][]; title: string }[] = [
  { type: ["single", "multi"], title: "잘 듣고 빈칸에 들어갈 말을 쓰세요." },
  { type: ["shared"], title: "두 문장을 잘 듣고, 공통으로 들어가는 말을 쓰세요." },
];

function Paper({ test }: { test: ListeningTest }) {
  return (
    <article className="lt-paper" aria-label="시험지">
      <header>
        <h2>{test.title}</h2>
        <p className="lt-paper-fields">
          <span>이름</span>
          <span>날짜</span>
          <span className="lt-paper-score">점수 &emsp;&emsp; / {test.answerCount}</span>
        </p>
      </header>
      {PAPER_PARTS.map((part) => {
        const items = test.items.filter((item) => part.type.includes(item.type));
        if (items.length === 0) return null;
        return (
          <section key={part.title} className={part.type.includes("shared") ? "lt-paper-shared" : undefined}>
            <h3>
              [{items[0]!.no}~{items.at(-1)!.no}] {part.title}
            </h3>
            <ol>
              {items.map((item) => (
                <li key={item.no}>
                  <b className="lt-paper-no">{item.no}</b>
                  <div>
                    {item.sentences.map((sentence) => (
                      <SentenceLine key={sentence.clip} item={item} sentence={sentence} shown={false} />
                    ))}
                  </div>
                  {item.type === "shared" ? <p className="lt-paper-answer">답</p> : null}
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </article>
  );
}

/** 정답 모음과 문항별 해설. 영어와 선생님용 설명은 나눠 줄 사람에 맞춰 켜고 끈다. */
function AnswerSheet({ test, english, notes }: { test: ListeningTest; english: boolean; notes: boolean }) {
  return (
    <article className="lt-paper lt-key" aria-label="정답·해설지">
      <header>
        <h2>{test.title} 정답과 해설</h2>
      </header>
      <ol className="lt-key-list" aria-label="정답 모음">
        {test.items.map((item) => (
          <li key={item.no}>
            <b>{item.no}</b>
            <span lang="ko">{item.answers.join(" / ")}</span>
          </li>
        ))}
      </ol>
      <ol className="lt-key-items" aria-label="문항별 해설">
        {test.items.map((item) => (
          <li key={item.no}>
            <b className="lt-paper-no">{item.no}</b>
            <div>
              {item.sentences.map((sentence) => (
                <div key={sentence.clip} className="lt-key-sentence">
                  <SentenceLine item={item} sentence={sentence} shown />
                  {english && sentence.translation ? (
                    <p className="lt-key-en" lang="en">
                      {sentence.translation}
                    </p>
                  ) : null}
                </div>
              ))}
              {item.accept.map((row, blank) =>
                row.length > 0 ? (
                  <p key={blank}>
                    {item.answers.length > 1 ? `${BLANK_MARKS[blank]} ${item.answers[blank]} — ` : ""}이것도 맞아요: {row.join(", ")}
                  </p>
                ) : null,
              )}
              {item.ko ? <p>{item.ko}</p> : null}
              {english && item.en ? (
                <p className="lt-key-en" lang="en">
                  {item.en}
                </p>
              ) : null}
              {notes && item.note ? (
                <p className="lt-key-note">
                  <b>선생님용</b> {item.note}
                </p>
              ) : null}
            </div>
          </li>
        ))}
      </ol>
    </article>
  );
}

const TABS = [
  { id: "play", label: "듣고 채점하기" },
  { id: "paper", label: "시험지" },
  { id: "answers", label: "정답·해설지" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function ListeningTestScreen() {
  const { id = "" } = useParams();
  return <TestScreen key={id} id={id} />;
}

function TestScreen({ id }: { id: string }) {
  const [view, setView] = useState<ListeningTestView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const [english, setEnglish] = useState(true);
  const [notes, setNotes] = useState(false);
  const [part, setPart] = useState<PaperPart>("all");
  const tab: Tab = TABS.find((row) => row.id === params.get("view"))?.id ?? "play";
  const setTab = (next: Tab) => setParams(next === "play" ? {} : { view: next }, { replace: true });

  useEffect(() => {
    let alive = true;
    teacherApi
      .listeningTest(id)
      .then((next) => alive && setView(next))
      .catch((error: unknown) => {
        if (!alive) return;
        const known = error instanceof PreviewApiError ? error : null;
        setProblem(
          known?.status === 404
            ? "아직 시험 문제를 올리지 않았어요."
            : known?.status === 422
              ? `시험 파일을 읽지 못했어요. ${known.serverMessage ?? ""}`
              : "시험을 불러오지 못했어요. 새로 고쳐 주세요.",
        );
      });
    return () => {
      alive = false;
    };
  }, [id]);

  const back = (
    <Link className="lt-back" to="/teach/test">
      ← 시험 목록
    </Link>
  );
  if (!view) {
    return (
      <div className="lt">
        {back}
        <p className="tc-label">{problem ?? "시험을 여는 중이에요…"}</p>
      </div>
    );
  }
  const { test, audio } = view;

  return (
    <div className="lt">
      <ScreenTitle title={test.title} />
      {back}
      <header className="lt-head">
        <div>
          <h2 className="tc-title">{test.title}</h2>
          <p className="tc-label">
            {test.kind === "sets"
              ? `${test.questionCount}문항${test.minutes ? ` · 약 ${test.minutes}분` : ""} · ${test.totalPoints}점 만점`
              : `${test.items.length}문항 · 적을 답 ${test.answerCount}개`}
          </p>
        </div>
        <div className="tc-toggle" role="group" aria-label="시험 화면">
          {TABS.map((row) => (
            <button key={row.id} type="button" aria-pressed={tab === row.id} onClick={() => setTab(row.id)}>
              <span>{row.label}</span>
            </button>
          ))}
        </div>
      </header>
      {tab === "play" ? (
        test.kind === "sets" ? <SetPlayView test={test} audio={audio} /> : <PlayView test={test} audio={audio} />
      ) : (
        <>
          <div className="lt-print-bar">
            <div className="lt-print-paper">
              {test.kind === "sets" && hasBothParts(test) ? (
                <div className="lt-print-options" role="radiogroup" aria-label="출력할 부분">
                  {SET_PAPER_PARTS.map((row) => (
                    <label key={row.id}>
                      <input type="radio" name="lt-paper-part" checked={part === row.id} onChange={() => setPart(row.id)} />
                      {row.label}
                    </label>
                  ))}
                </div>
              ) : null}
              {tab === "paper" ? (
                <p className="tc-label">A4 세로로 출력하세요. 정답과 해설은 나오지 않아요.</p>
              ) : (
                <div className="lt-print-options" role="group" aria-label="함께 출력할 내용">
                  <label>
                    <input type="checkbox" checked={english} onChange={(event) => setEnglish(event.target.checked)} />
                    영어 번역과 해설
                  </label>
                  <label>
                    <input type="checkbox" checked={notes} onChange={(event) => setNotes(event.target.checked)} />
                    선생님용 설명
                  </label>
                </div>
              )}
            </div>
            <button type="button" className="primary" onClick={() => window.print()}>
              출력하기
            </button>
          </div>
          {test.kind === "sets" ? (
            tab === "paper" ? (
              <SetPaper test={test} part={part} />
            ) : (
              <SetAnswerSheet test={test} english={english} notes={notes} part={part} />
            )
          ) : tab === "paper" ? (
            <Paper test={test} />
          ) : (
            <AnswerSheet test={test} english={english} notes={notes} />
          )}
        </>
      )}
    </div>
  );
}
