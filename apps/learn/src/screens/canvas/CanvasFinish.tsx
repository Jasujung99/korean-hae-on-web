import { useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { usePractice } from "../../preview/PracticeContext";
import { useLearner } from "../../preview/settings";
import { ScreenTitle } from "../../ui";
import { StripLink } from "./parts";
import { STAGE_NAMES, stageOf, useCoreStages, wordsPath } from "./stages";
import { byConsonant, reportLines } from "./summary";

// 시안 R6a: 듣고 고르기 점수와 같은 꼴로 본 단어 카드(큰 수 + 단계별 눈금), 지금까지, 다음에 할 일.
export function CanvasFinish() {
  const practice = usePractice();
  const learner = useLearner();
  const navigate = useNavigate();
  const core = useCoreStages();

  useEffect(() => {
    practice.ensureSession();
  }, [practice]);

  const answers = Object.values(practice.results);
  const scored = answers.filter((answer) => answer.countsAsScore);
  const correct = scored.filter((answer) => answer.correct).length;
  const excluded = answers.length - scored.length + practice.skipped.length;
  const lines = reportLines(answers);
  const today = new Date();
  const nickname = learner.me?.learner.nickname ?? "";
  const groupLabel = practice.session?.groupLabel ?? "";
  const order = practice.session?.items[0]?.choices.map((row) => row.key) ?? [];
  const rows = byConsonant(answers, order);
  const missed = rows.filter((row) => row.correct < row.total);
  const missedCount = missed.reduce((sum, row) => sum + row.total - row.correct, 0);
  // 본 단어·단계 표시는 ㅈ·ㅊ·ㅉ 묶음에만 있다.
  const isCore = ["ㅈ", "ㅊ", "ㅉ"].every((key) => order.includes(key));
  const progress = isCore ? (core?.progress ?? null) : null;
  const nextLabel = core?.nextGroup?.label ?? "다음 묶음";
  const nowStage = progress?.stages.find((row) => row.seen < row.total) ?? null;
  const finish = () => {
    void practice.startNew().then(() => navigate("/"));
  };

  return (
    <div className="c-page c-report">
      <ScreenTitle title="학습 리포트" />
      <h2 className="c-title">학습 리포트</h2>
      <div className="c-rule" />
      <p className="c-meta">
        {nickname ? (
          <>
            <span>{nickname} 님</span>
            <i>/</i>
          </>
        ) : null}
        <span>
          {today.getMonth() + 1}월 {today.getDate()}일
        </span>
        {groupLabel ? (
          <>
            <i>/</i>
            <span>{groupLabel}</span>
          </>
        ) : null}
      </p>

      {scored.length === 0 ? (
        <>
          <p className="c-body">아직 기록이 없어요. 듣고 고르기를 먼저 풀어 보세요.</p>
          <StripLink onClick={() => navigate("/practice")}>듣고 고르기</StripLink>
        </>
      ) : (
        <>
          <section className="c-report-blk" aria-label="듣고 고르기 결과">
            <div className="c-sum">
              <p className="c-sum-big">
                <strong>{correct}</strong>
                <span>/ {scored.length}</span>
                <small className="c-label">듣고 고르기</small>
              </p>
              <ul className="c-sum-marks">
                {rows.map((row) => (
                  <li key={row.consonant}>
                    <b>{row.consonant}</b>
                    <span className="c-dots" role="img" aria-label={`${row.total}번 가운데 ${row.correct}번 맞음`}>
                      {Array.from({ length: row.total }, (_, position) => (
                        <i key={position} className={position < row.correct ? "on" : "now"} />
                      ))}
                    </span>
                    <em>
                      {row.correct} / {row.total}
                    </em>
                  </li>
                ))}
              </ul>
            </div>
            {excluded > 0 ? <p className="c-label">처음 고른 답만 세요 · 점수에서 뺀 문항 {excluded}개</p> : null}
            <p className="c-body">{lines.change}</p>
          </section>

          {progress ? (
            <section className="c-report-blk" aria-label="본 단어 카드">
              <div className="c-sum">
                <p className="c-sum-big">
                  <strong>{progress.seen}</strong>
                  <span>/ {progress.total}</span>
                  <small className="c-label">본 단어 카드</small>
                </p>
                <ul className="c-sum-marks c-ticks">
                  {progress.stages.map((row) => {
                    const no = stageOf(String(row.no));
                    const full = row.total > 0 && row.seen === row.total;
                    return (
                      <li key={row.no} className={full ? "is-full" : undefined}>
                        <Link
                          to={wordsPath(no, row.firstUnseen ?? undefined)}
                          aria-label={`${row.no}단계, ${row.total}장 가운데 ${row.seen}장 봄`}
                        >
                          <b>{row.no}단계</b>
                          <span className="c-tick-row" aria-hidden="true">
                            {Array.from({ length: row.total }, (_, position) => (
                              <i key={position} className={position < row.seen ? "on" : undefined} />
                            ))}
                          </span>
                          <em>
                            {row.seen}/{row.total}
                          </em>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <p className="c-body">{wordLine(progress)}</p>
            </section>
          ) : null}

          {progress ? (
            <section className="c-report-blk" aria-label="지금까지">
              <p className="c-label">지금까지</p>
              <div className="c-hist">
                <p>
                  <strong>
                    {progress.history.days}
                    <small>일</small>
                  </strong>
                  <span className="c-label">연습한 날</span>
                </p>
                <p>
                  <strong>
                    {progress.history.todayCards}
                    <small>장</small>
                  </strong>
                  <span className="c-label">오늘 본 카드</span>
                </p>
                <p>
                  <strong>
                    {progress.history.quizRounds}
                    <small>번</small>
                  </strong>
                  <span className="c-label">듣고 고르기</span>
                </p>
              </div>
            </section>
          ) : null}

          <section className="c-report-blk" aria-label="다음에 할 일">
            <p className="c-label">다음에 할 일</p>
            {progress ? (
              <div className="c-route">
                <ol
                  className="c-route-steps"
                  aria-label={
                    nowStage
                      ? `5단계 가운데 ${progress.stages.filter((row) => row.seen === row.total).length}단계 마침, ${nowStage.no}단계 차례`
                      : "다섯 단계 모두 마침"
                  }
                >
                  {progress.stages.map((row, index) => {
                    const full = row.total > 0 && row.seen === row.total;
                    const state = full ? "is-done" : row.no === nowStage?.no ? "is-now" : "";
                    const last = index === progress.stages.length - 1;
                    return (
                      <li key={row.no} className="c-step-wrap">
                        <span className={`c-stage-dot ${state}`}>
                          {full ? (
                            <svg viewBox="0 0 12 12" aria-hidden="true">
                              <path d="M2.5 6.2 5 8.6 9.6 3.6" />
                            </svg>
                          ) : (
                            row.no
                          )}
                        </span>
                        <span
                          className={`c-step-seg${full && (!last || progress.allSeen) ? " is-on" : last ? " is-dash" : ""}`}
                          aria-hidden="true"
                        />
                      </li>
                    );
                  })}
                  <li className={`c-step-dest${progress.allSeen ? " is-open" : ""}`}>
                    <span className="c-step-lock" aria-hidden="true">
                      <svg viewBox="0 0 12 12">
                        <rect x="2.5" y="5.5" width="7" height="5" rx="1" />
                        <path d={progress.allSeen ? "M4 5.5V4a2 2 0 0 1 3.9-.6" : "M4 5.5V4a2 2 0 0 1 4 0v1.5"} />
                      </svg>
                    </span>
                    <b>{nextLabel}</b>
                  </li>
                </ol>
                <p className="c-label">
                  {progress.allSeen ? (
                    <>
                      <b>100%</b> · 카드를 모두 봤어요.{" "}
                      {core?.nextGroup?.ready ? `${nextLabel}가 열렸어요.` : `${nextLabel}는 준비하고 있어요.`}
                    </>
                  ) : (
                    <>
                      {nextLabel}까지 <b>{Math.round((progress.seen / Math.max(progress.total, 1)) * 100)}%</b> · 카드{" "}
                      {progress.total - progress.seen}장을 더 보면 열려요
                    </>
                  )}
                </p>
              </div>
            ) : null}
            <ul className="c-todo">
              {progress ? (
                <li>
                  {nowStage ? (
                    <Link className="is-go" to={wordsPath(stageOf(String(nowStage.no)), nowStage.firstUnseen ?? undefined)}>
                      <span>
                        <strong>{nowStage.no}단계 단어 보기</strong>
                        <small>
                          {STAGE_NAMES[stageOf(String(nowStage.no))]} · {nowStage.total - nowStage.seen}장 남음
                        </small>
                      </span>
                      <span className="c-todo-arr" aria-hidden="true">
                        ›
                      </span>
                    </Link>
                  ) : (
                    <Link className="is-go" to={wordsPath(1)}>
                      <span>
                        <strong>단어 다시 보기</strong>
                        <small>1단계부터</small>
                      </span>
                      <span className="c-todo-arr" aria-hidden="true">
                        ›
                      </span>
                    </Link>
                  )}
                </li>
              ) : null}
              {missed.length > 0 ? (
                <li>
                  <Link to="/listen">
                    <span>
                      <strong>헷갈린 소리 다시 듣기</strong>
                      <small>
                        {missed.map((row) => row.consonant).join(" · ")} {missedCount}문항
                      </small>
                    </span>
                    <span className="c-todo-arr" aria-hidden="true">
                      ›
                    </span>
                  </Link>
                </li>
              ) : null}
              <li>
                <button type="button" className="is-end" onClick={finish}>
                  <span>
                    <strong>오늘은 끝내기</strong>
                    <small>첫 화면으로</small>
                  </span>
                  <span className="c-todo-arr" aria-hidden="true">
                    ›
                  </span>
                </button>
              </li>
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

/** 본 단어 덩어리 끝 한 문장: 다 본 단계를 알려 준다. */
function wordLine(progress: { stages: Array<{ no: number; seen: number; total: number }>; seen: number; allSeen: boolean }): string {
  if (progress.allSeen) return "다섯 단계 카드를 모두 봤어요.";
  const full = progress.stages.filter((row) => row.total > 0 && row.seen === row.total).map((row) => row.no);
  if (full.length > 0) return `${full.join(" · ")}단계 카드를 모두 봤어요.`;
  return progress.seen > 0 ? `카드를 ${progress.seen}장 봤어요.` : "아직 본 카드가 없어요. 1단계부터 열어 보세요.";
}
