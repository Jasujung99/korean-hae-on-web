// 묶음 시험(듣기 대화·안내문과 고르기·쓰기 문항): 듣고 채점하기, A4 시험지, 정답·해설지.
import { useState, type ReactNode } from "react";
import { scoredParts, type SetQuestion, type SetTest, type TestSet } from "../../../content/test-sets.ts";
import { PlayIcon } from "../PlayIcon";
import { useClipPlayer } from "./useClipPlayer";

const CIRCLED = ["①", "②", "③", "④", "⑤"];
const PLAYS = ["", "한", "두", "세"];

const rangeOf = (set: TestSet, end: TestSet = set) => {
  const first = set.questions[0]!.no;
  const last = end.questions.at(-1)!.no;
  return first === last ? `${first}` : `${first}~${last}`;
};

const pickedChoice = (question: SetQuestion) => question.choices[Number(question.answers[0]) - 1] ?? "";

function answerText(question: SetQuestion): string {
  if (question.format === "choice") return `${CIRCLED[Number(question.answers[0]) - 1]} ${pickedChoice(question)}`;
  if (question.format === "order") return question.answers.join(" → ");
  if (question.format === "match") return question.answers.join(", ");
  return question.answers.join(" / ");
}

const fillsOf = (question: SetQuestion): string[] => (question.format === "choice" ? [pickedChoice(question)] : question.answers);

/** 빈칸({})이 든 글. fills가 있으면 빈칸에 정답을 넣는다. 빈칸 뒤 조사와 문장부호는 줄이 바뀌어도 붙어 있게 한다. */
function Filled({ text, fills, wide = false }: { text: string; fills: string[] | null; wide?: boolean }) {
  const [head, ...rest] = text.split("{}");
  return (
    <>
      {head}
      {rest.map((piece, index) => {
        const attached = /^\S+/.exec(piece)?.[0] ?? "";
        return (
          <span key={index}>
            <span className={wide ? undefined : "lt-keep"}>
              {fills ? (
                <strong className="lt-answer">{fills[index]}</strong>
              ) : (
                <span className={wide ? "lt-blank is-wide" : "lt-blank"}>
                  <span className="visually-hidden">빈칸</span>
                </span>
              )}
              {attached}
            </span>
            {piece.slice(attached.length)}
          </span>
        );
      })}
    </>
  );
}

/** 읽기 글. |로 시작하는 줄은 표로 보여 준다. */
function Passage({ text, fills = null, lang = "ko" }: { text: string; fills?: string[] | null; lang?: "ko" | "en" }) {
  const blocks: { table: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const table = line.startsWith("|");
    const last = blocks.at(-1);
    if (last?.table === table) last.lines.push(line);
    else blocks.push({ table, lines: [line] });
  }
  return (
    <div className="ts-passage" lang={lang}>
      {blocks.map((block, index) => {
        if (!block.table) {
          const body = block.lines.join("\n").replace(/^\n+|\n+$/g, "");
          return body ? (
            <p key={index} className="ts-text">
              <Filled text={body} fills={fills} />
            </p>
          ) : null;
        }
        const [head = [], ...rows] = block.lines
          .filter((line) => !/^\|[-\s|:]+$/.test(line))
          .map((line) => line.split("|").slice(1, -1).map((cell) => cell.trim()));
        return (
          <div key={index} className="ts-table">
            <table>
              <thead>
                <tr>
                  {head.map((cell) => (
                    <th key={cell} scope="col">
                      {cell}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row[0]}>
                    {row.map((cell, at) =>
                      at === 0 ? (
                        <th key={at} scope="row">
                          {cell}
                        </th>
                      ) : (
                        <td key={at}>{cell}</td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

function Choices({ question, shown }: { question: SetQuestion; shown: boolean }) {
  if (question.choices.length === 0) return null;
  const short = question.choices.every((choice) => choice.length <= 8);
  return (
    <div className={short ? "ts-choices is-short" : "ts-choices"} role="list" lang="ko">
      {question.choices.map((choice, index) => {
        const right = shown && question.format === "choice" && question.answers[0] === String(index + 1);
        return (
          <p key={index} role="listitem" className={right ? "is-answer" : undefined}>
            <span>{question.format === "order" ? `${index + 1}.` : CIRCLED[index]}</span>
            <span>
              {choice}
              {right ? <span className="visually-hidden"> 정답</span> : null}
            </span>
          </p>
        );
      })}
    </div>
  );
}

function Script({ set, english }: { set: TestSet; english: boolean }) {
  if (!set.audio) return null;
  const talk = new Set(set.audio.lines.map((line) => line.speaker)).size > 1;
  return (
    <div className="ts-script">
      {set.audio.lines.map((line, index) => (
        <div key={index}>
          <p lang="ko">
            {talk ? <b>{line.speaker}</b> : null}
            <span>{line.text}</span>
          </p>
          {english && line.en ? (
            <p className="ts-en" lang="en">
              {line.en}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** 지문에 빈칸이 있으면 그 묶음 첫 문항의 정답이 들어간다. */
const passageQuestion = (set: TestSet) => (set.passage?.text.includes("{}") ? set.questions[0]! : null);

export function SetPlayView({ test, audio }: { test: SetTest; audio: Record<string, string> }) {
  const [no, setNo] = useState(1);
  const [shown, setShown] = useState<ReadonlySet<number>>(new Set());
  const [scripts, setScripts] = useState<ReadonlySet<TestSet>>(new Set());
  const [points, setPoints] = useState<Readonly<Record<string, number>>>({});
  const player = useClipPlayer();
  const set = test.sets.find((row) => row.questions.some((question) => question.no === no))!;
  const question = set.questions.find((row) => row.no === no)!;
  const open = shown.has(no);
  const scriptOpen = scripts.has(set);
  const parts = scoredParts(question);
  const each = question.points / parts.length;
  const score = Object.values(points).reduce((sum, value) => sum + value, 0);
  const needed = test.sets.flatMap((row) => [
    ...(row.audio ? [row.audio.clip] : []),
    ...row.questions.flatMap((item) => (item.excerpt ? [item.excerpt.clip] : [])),
  ]);
  const missing = needed.filter((clip) => !audio[clip]).length;
  const inPassage = passageQuestion(set);

  /** 칸을 모두 채점한 문항의 점수. 덜 했으면 null */
  const scoreOf = (row: SetQuestion): number | null => {
    let sum = 0;
    for (let part = 0; part < scoredParts(row).length; part += 1) {
      const value = points[`${row.no}-${part}`];
      if (value === undefined) return null;
      sum += value;
    }
    return sum;
  };
  const scoredCount = test.sets.flatMap((row) => row.questions).filter((row) => scoreOf(row) !== null).length;

  const go = (next: number) => {
    if (!set.questions.some((row) => row.no === next)) player.stop();
    setNo(next);
  };
  const flip = <T,>(from: ReadonlySet<T>, value: T): ReadonlySet<T> => {
    const next = new Set(from);
    if (!next.delete(value)) next.add(value);
    return next;
  };
  const give = (part: number, value: number) => {
    const key = `${no}-${part}`;
    const next = { ...points };
    if (next[key] === value) delete next[key];
    else next[key] = value;
    setPoints(next);
  };
  const playButton = (clip: string, label: string): ReactNode => {
    const on = player.playing === clip;
    const url = audio[clip];
    return (
      <button
        type="button"
        className="primary"
        disabled={!url}
        onClick={() => (on ? player.stop() : url ? void player.play([{ clip, url }]) : undefined)}
      >
        {on ? <span className="lt-stop" aria-hidden="true" /> : <PlayIcon />}
        {on ? "멈추기" : label}
      </button>
    );
  };

  return (
    <div className="lt-play">
      {missing > 0 ? <p className="lt-notice">아직 음원이 없는 부분이 {missing}개 있어요.</p> : null}
      <nav className="ts-numbers" aria-label="문항 고르기">
        {[true, false].map((listening) => {
          const rows = test.sets.filter((row) => row.listening === listening).flatMap((row) => row.questions);
          if (rows.length === 0) return null;
          return (
            <div key={String(listening)}>
              <span className="tc-label">{listening ? "듣기" : "지필"}</span>
              <div className="lt-numbers">
                {rows.map((row) => {
                  const got = scoreOf(row);
                  return (
                    <button
                      key={row.no}
                      type="button"
                      className={got === null ? undefined : got === row.points ? "is-right" : "is-wrong"}
                      aria-current={row.no === no ? "true" : undefined}
                      aria-label={`${row.no}번${got === null ? "" : ` ${got}점`}`}
                      onClick={() => go(row.no)}
                    >
                      {row.no}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <section className="lt-card" aria-labelledby="lt-item-title">
        <p className="tc-label">
          [{rangeOf(set)}] {set.instruction}
        </p>
        {set.audio ? (
          <div className="ts-audio">
            <div className="lt-actions">
              {playButton(set.audio.clip, "듣기")}
              <button type="button" aria-expanded={scriptOpen} onClick={() => setScripts(flip(scripts, set))}>
                {scriptOpen ? "대본 가리기" : "대본 보기"}
              </button>
              <span className="tc-label">{PLAYS[set.audio.plays] ?? set.audio.plays} 번 들려주세요.</span>
            </div>
            {scriptOpen ? <Script set={set} english /> : null}
          </div>
        ) : null}
        {set.passage ? <Passage text={set.passage.text} fills={inPassage && shown.has(inPassage.no) ? fillsOf(inPassage) : null} /> : null}
        <div className="ts-question">
          <h3 id="lt-item-title">
            {no}번{question.points === test.pointsEach ? null : <span className="tc-label"> {question.points}점</span>}
          </h3>
          <p className="ts-text" lang="ko">
            <Filled text={question.prompt} fills={open ? fillsOf(question) : null} wide={question.dictation} />
          </p>
          <Choices question={question} shown={open} />
        </div>
        {player.failed ? (
          <p className="acct-error" role="alert">
            소리를 들려주지 못했어요. 다시 눌러 주세요.
          </p>
        ) : null}
        <div className="lt-actions">
          {question.excerpt ? playButton(question.excerpt.clip, "이 부분만 듣기") : null}
          <button type="button" aria-expanded={open} onClick={() => setShown(flip(shown, no))}>
            {open ? "정답 가리기" : "정답 보기"}
          </button>
        </div>

        {open ? (
          <div className="lt-check">
            {question.format === "write" ? (
              <>
                <div className="ts-samples">
                  <strong>예시 답안</strong>
                  {question.answers.map((answer) => (
                    <p key={answer} lang="ko">
                      {answer}
                    </p>
                  ))}
                </div>
                {question.rubric ? <p className="lt-explain">채점 기준: {question.rubric}</p> : null}
                <div className="lt-mark" role="group" aria-label={`${no}번 점수`}>
                  {Array.from({ length: question.points + 1 }, (_, value) => (
                    <button key={value} type="button" aria-pressed={points[`${no}-0`] === value} onClick={() => give(0, value)}>
                      {value}점
                    </button>
                  ))}
                </div>
              </>
            ) : (
              parts.map((own, part) => {
                const answer = parts.length > 1 ? own : answerText(question);
                const given = points[`${no}-${part}`];
                return (
                  <div key={part} className="lt-mark" role="group" aria-label={`${answer} 채점`}>
                    <strong>{answer}</strong>
                    {!question.dictation && question.accept[part]?.length ? <span className="tc-label">이것도 맞아요: {question.accept[part]!.join(", ")}</span> : null}
                    <button type="button" aria-pressed={given === each} onClick={() => give(part, each)}>
                      맞음
                    </button>
                    <button type="button" aria-pressed={given === 0} onClick={() => give(part, 0)}>
                      틀림
                    </button>
                  </div>
                );
              })
            )}
            {question.ko ? <p className="lt-explain">{question.ko}</p> : null}
            {question.en ? (
              <p className="lt-explain" lang="en">
                {question.en}
              </p>
            ) : null}
            {question.note ? (
              <details className="lt-note">
                <summary>선생님용 설명</summary>
                <p>{question.note}</p>
              </details>
            ) : null}
          </div>
        ) : null}
      </section>

      <div className="lt-foot">
        <button type="button" disabled={no === 1} onClick={() => go(no - 1)}>
          이전
        </button>
        <p aria-live="polite">
          <strong>
            {score} / {test.totalPoints}점
          </strong>{" "}
          · 채점한 문항 {scoredCount}개
        </p>
        <button type="button" disabled={no === test.questionCount} onClick={() => go(no + 1)}>
          다음
        </button>
      </div>
      {Object.keys(points).length > 0 ? (
        <button
          type="button"
          className="lt-reset"
          onClick={() => {
            setPoints({});
            setShown(new Set());
            setScripts(new Set());
            go(1);
          }}
        >
          채점 지우고 처음부터
        </button>
      ) : null}
    </div>
  );
}

/** 종이에 답을 적을 자리. 고르기는 번호에, 받아쓰기는 빈칸에 바로 쓴다. */
function AnswerSpace({ question }: { question: SetQuestion }) {
  if (question.format === "match") {
    return <p className="ts-space">{question.answers.map((answer) => `${answer.split("-")[0]} — (        )`).join("      ")}</p>;
  }
  if (question.format === "order") return <p className="ts-space">{question.answers.map(() => "(        )").join(" → ")}</p>;
  if (question.format === "write") {
    return (
      <div className="ts-lines" aria-hidden="true">
        {[1, 2, 3, 4].map((line) => (
          <span key={line} />
        ))}
      </div>
    );
  }
  return null;
}

/** 시험지에 넣을 부분. 듣기와 읽기·쓰기를 따로 나눠 출력할 수 있다. */
export type PaperPart = "all" | "listening" | "paper";
export const SET_PAPER_PARTS: { id: PaperPart; label: string }[] = [
  { id: "all", label: "모두" },
  { id: "listening", label: "듣기만" },
  { id: "paper", label: "읽기·쓰기만" },
];
/** 듣기와 읽기·쓰기가 함께 있는 시험만 나눠 출력할 수 있다. */
export const hasBothParts = (test: SetTest) => test.sets.some((set) => set.listening) && test.sets.some((set) => !set.listening);
const partShows = (part: PaperPart, set: TestSet | undefined) => Boolean(set) && (part === "all" || set!.listening === (part === "listening"));
const partName = (part: PaperPart) => (part === "listening" ? "듣기" : part === "paper" ? "읽기·쓰기" : "");

export function SetPaper({ test, part = "all" }: { test: SetTest; part?: PaperPart }) {
  const shows = (set: TestSet | undefined) => partShows(part, set);
  const shown = test.sets.flatMap((set, index) => (shows(set) ? [{ set, index }] : []));
  const questions = shown.flatMap(({ set }) => set.questions);
  const total = questions.reduce((sum, question) => sum + question.points, 0);
  const special = questions.filter((question) => question.points !== test.pointsEach);
  /** 앞 묶음이 이 시험지에 없으면 지시문을 다시 적는다. */
  const continued = (index: number) => test.sets[index]!.continued && shows(test.sets[index - 1]);
  /** 이 지시문이 이어지는 마지막 묶음 */
  const endOf = (index: number) => {
    let end = index;
    while (test.sets[end + 1]?.continued && shows(test.sets[end + 1])) end += 1;
    return test.sets[end]!;
  };
  const name = partName(part);
  const first = questions[0]?.no;
  const last = questions.at(-1)?.no;
  return (
    <article className="lt-paper ts-paper" aria-label="시험지">
      <header>
        <h2>
          {test.title}
          {name ? ` · ${name}` : ""}
        </h2>
        <p className="lt-paper-fields">
          <span>이름</span>
          <span>날짜</span>
          <span className="lt-paper-score">점수 &emsp;&emsp; / {total}</span>
        </p>
        <p className="ts-guide">
          {name
            ? `${name} ${questions.length}문항(${first}~${last}번)이고 한 문항에 ${test.pointsEach}점이에요.`
            : `모두 ${test.questionCount}문항이고 한 문항에 ${test.pointsEach}점이에요.`}
          {special.length > 0 ? ` 다만 ${special.map((question) => `${question.no}번은 ${question.points}점`).join(", ")}이에요.` : ""}
          {test.minutes && !name ? ` 시험 시간은 ${test.minutes}분이에요.` : ""}
        </p>
      </header>
      {shown.map(({ set, index }) => (
        <section key={index}>
          {set.listening !== test.sets[index - 1]?.listening || !shows(test.sets[index - 1]) ? (
            <h3 className="ts-part">{set.listening ? "듣기" : "읽기·쓰기"}</h3>
          ) : null}
          {continued(index) && !set.passage ? null : (
            <div className="ts-first">
              {continued(index) ? null : (
                <h3>
                  [{rangeOf(set, endOf(index))}] {set.instruction}
                  {set.audio ? ` (${PLAYS[set.audio.plays] ?? set.audio.plays} 번 들려줍니다.)` : ""}
                </h3>
              )}
              {set.passage ? <Passage text={set.passage.text} /> : null}
            </div>
          )}
          {set.questions.map((question) => (
            <div key={question.no} className="ts-item">
              <b className="lt-paper-no">{question.no}</b>
              <div>
                <p className="ts-text" lang="ko">
                  <Filled text={question.prompt} fills={null} wide={question.dictation} />
                </p>
                <Choices question={question} shown={false} />
                <AnswerSpace question={question} />
              </div>
            </div>
          ))}
        </section>
      ))}
    </article>
  );
}

export function SetAnswerSheet({ test, english, notes, part = "all" }: { test: SetTest; english: boolean; notes: boolean; part?: PaperPart }) {
  const sets = test.sets.flatMap((set, index) => (partShows(part, set) ? [{ set, index }] : []));
  const name = partName(part);
  const short = (question: SetQuestion) => {
    if (question.format === "write") return "예시 답안";
    return question.format === "choice" ? CIRCLED[Number(question.answers[0]) - 1] : answerText(question);
  };
  return (
    <article className="lt-paper lt-key ts-paper" aria-label="정답·해설지">
      <header>
        <h2>
          {test.title}
          {name ? ` · ${name}` : ""} 정답과 해설
        </h2>
      </header>
      <ol className="lt-key-list" aria-label="정답 모음">
        {sets
          .flatMap(({ set }) => set.questions)
          .map((question) => (
            <li key={question.no}>
              <b>{question.no}</b>
              <span lang="ko">{short(question)}</span>
            </li>
          ))}
      </ol>
      {sets.map(({ set, index }) => (
        <section key={index}>
          {set.audio ? (
            <div className="ts-first">
              <h3>[{rangeOf(set)}] 듣기 대본</h3>
              <Script set={set} english={english} />
            </div>
          ) : null}
          {english && set.passage?.en ? (
            <div className="ts-first">
              <h3>[{rangeOf(set)}] 지문 번역</h3>
              <Passage text={set.passage.en} lang="en" />
            </div>
          ) : null}
          {set.questions.map((question) => (
            <div key={question.no} className="ts-item">
              <b className="lt-paper-no">{question.no}</b>
              <div>
                <p className="ts-text" lang="ko">
                  <Filled text={question.prompt} fills={fillsOf(question)} wide={question.dictation} />
                </p>
                {question.format === "write" ? (
                  <>
                    {question.answers.map((answer, at) => (
                      <p key={answer} className="ts-key-answer" lang="ko">
                        예시 {at + 1}. {answer}
                      </p>
                    ))}
                    {question.rubric ? <p>채점 기준: {question.rubric}</p> : null}
                  </>
                ) : (
                  <p className="ts-key-answer" lang="ko">
                    정답: {answerText(question)}
                  </p>
                )}
                {question.accept.map((row, part) =>
                  row.length > 0 ? (
                    <p key={part}>
                      {question.answers.length > 1 ? `${question.answers[part]} — ` : ""}이것도 맞아요: {row.join(", ")}
                    </p>
                  ) : null,
                )}
                {question.ko ? <p>{question.ko}</p> : null}
                {english && question.en ? (
                  <p className="lt-key-en" lang="en">
                    {question.en}
                  </p>
                ) : null}
                {notes && question.note ? (
                  <p className="lt-key-note">
                    <b>선생님용</b> {question.note}
                  </p>
                ) : null}
              </div>
            </div>
          ))}
        </section>
      ))}
    </article>
  );
}
