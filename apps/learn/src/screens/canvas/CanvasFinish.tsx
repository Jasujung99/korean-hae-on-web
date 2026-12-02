import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import type { WordView } from "../../../server/preview/contract.ts";
import { previewApi } from "../../preview/api";
import { usePractice } from "../../preview/PracticeContext";
import { useLearner } from "../../preview/settings";
import { ScreenTitle } from "../../ui";
import { StripLink } from "./parts";
import { useCoreStages, wordsPath } from "./stages";
import { byConsonant, reportLines } from "./summary";

export function CanvasFinish() {
  const practice = usePractice();
  const learner = useLearner();
  const navigate = useNavigate();
  const [words, setWords] = useState<WordView[]>([]);
  const [more, setMore] = useState(false);
  const stages = useCoreStages();

  useEffect(() => {
    practice.ensureSession();
  }, [practice]);

  useEffect(() => {
    previewApi
      .words()
      .then(({ words: list }) => setWords(list))
      .catch(() => setWords([]));
  }, []);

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
  // 다음 단계는 ㅈ·ㅊ·ㅉ 묶음에만 있다. 2단계는 결과와 상관없이 열고, 글만 달리한다.
  const isCore = ["ㅈ", "ㅊ", "ㅉ"].every((key) => order.includes(key));
  const next = isCore ? (stages?.rows.find((stage) => stage.no === 2) ?? null) : null;
  const tense = rows.filter((row) => row.consonant === "ㅊ" || row.consonant === "ㅉ");
  const tenseTotal = tense.reduce((sum, row) => sum + row.total, 0);
  const tenseCorrect = tense.reduce((sum, row) => sum + row.correct, 0);
  // 기준(시안 예시): ㅊ·ㅉ 문항의 6분의 5 이상
  const nextMet = tenseTotal > 0 && tenseCorrect * 6 >= tenseTotal * 5;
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
          {/* 시안 B4: 결론(점수·소리별 점·한 문장)을 먼저, 자세한 글은 접어 두고, 다음 단계와 띠를 바로 아래에. */}
          <section aria-label="듣고 고르기 결과">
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
            <p className="c-label">처음 고른 답만 세요{excluded > 0 ? ` · 점수에서 뺀 문항 ${excluded}개` : ""}</p>
            <p className="c-body c-sum-line">{lines.change}</p>
            {practice.abx.done > 0 ? (
              <p className="c-label">
                두 소리 비교를 {practice.abx.done}번 했고, {practice.abx.correct}번 맞혔어요. 위 점수와 따로 세요.
              </p>
            ) : null}
          </section>
          <div className="c-fold">
            <button
              type="button"
              className="c-fold-toggle"
              aria-expanded={more}
              aria-controls="c-report-more"
              onClick={() => setMore((open) => !open)}
            >
              <span>자세히 보기</span>
              <small>
                좋았던 점 · 살펴볼 점 · 단어
                <svg className={more ? "c-chev is-up" : "c-chev"} viewBox="0 0 12 12" aria-hidden="true">
                  <path d="M2.5 4.5 6 8 9.5 4.5" />
                </svg>
              </small>
            </button>
            {more ? (
              <div id="c-report-more" className="c-fold-body">
                <section>
                  <h3>좋았던 점</h3>
                  <p className="c-body">{lines.good}</p>
                </section>
                <section>
                  <h3>다음에 살펴볼 점</h3>
                  <p className="c-body">{lines.next}</p>
                </section>
                {words.length > 0 ? (
                  <section>
                    <h3>이 묶음의 단어</h3>
                    <p className="c-chunks">
                      {words.slice(0, 6).map((word) => (
                        <Link key={word.id} to={`/dictionary?word=${encodeURIComponent(word.id)}`}>
                          {word.word}
                        </Link>
                      ))}
                    </p>
                  </section>
                ) : null}
              </div>
            ) : null}
          </div>
          {next ? (
            <section className="c-next" aria-labelledby="c-next-title">
              <p className="c-label">다음 단계</p>
              <strong id="c-next-title">
                2단계 · {next.name}
              </strong>
              <p className="c-body">
                {nextMet
                  ? "ㅊ과 ㅉ도 잘 가려 들었어요. 이제 받침 뒤에서 같은 소리를 들어 봐요."
                  : "ㅊ과 ㅉ은 아직 헷갈려도 괜찮아요. 받침 뒤에서 들으면서 함께 익혀요."}
              </p>
              {next.count > 0 ? (
                <p className="c-label">
                  {next.count}개 · {next.samples.join(", ")} …
                </p>
              ) : null}
            </section>
          ) : null}
          {next ? (
            <StripLink onClick={() => navigate(wordsPath(2))}>2단계 시작하기</StripLink>
          ) : (
            <StripLink onClick={finish}>끝내기</StripLink>
          )}
          <p className="c-foot">
            {next ? (
              <>
                <button type="button" className="c-foot-link" onClick={finish}>
                  끝내기
                </button>{" "}
                ·{" "}
              </>
            ) : null}
            <Link to="/listen">소리 조금 더 익히기</Link>
          </p>
        </>
      )}
    </div>
  );
}
