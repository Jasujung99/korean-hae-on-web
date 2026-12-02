import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { WordView } from "../../../server/preview/contract.ts";
import { previewApi } from "../../preview/api";
import { usePractice } from "../../preview/PracticeContext";
import { track } from "../../preview/telemetry";
import { ScreenTitle } from "../../ui";
import { DictTabs } from "./DictTabs";
import { PlayIcon } from "../PlayIcon";
import { Blade, StripLink } from "./parts";
import { OPEN_STAGES, stageOf, useCoreStages, wordsPath, type StageNo } from "./stages";

// 1단계 끝에서 먼저 들려줄 2단계 대립쌍(시안 A).
const STAGE2_PREVIEW = ["공장", "공짜"];

// 03 새 단어. 사전은 방식 A(카드 안에서 펼치기)로 둔다.
export function CanvasWords() {
  const practice = usePractice();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [words, setWords] = useState<WordView[] | null>(null);
  const [failed, setFailed] = useState(false);
  // 방금 누른 듣기 칸. 표제어는 "word", 목소리 칸은 "word:charon", 비교 낱말은 "partner:ㅊ:차다".
  const [active, setActive] = useState<string | null>(null);
  const stage = stageOf(params.get("stage"));
  const [nextWords, setNextWords] = useState<WordView[] | null>(null);
  const nextGroup = useCoreStages()?.nextGroup ?? null;

  useEffect(() => {
    setWords(null);
    setFailed(false);
    previewApi
      .words(stage)
      .then(({ words: list }) => setWords(list))
      .catch(() => setFailed(true));
  }, [stage]);

  const word = words?.find((row) => row.id === params.get("word")) ?? words?.[0] ?? null;
  // 1단계 마지막 낱말(어쩌다)을 볼 때만 2단계로 잇는다.
  const stageEnd = stage === 1 && !!words && words.length > 0 && word?.id === words[words.length - 1]?.id;

  useEffect(() => {
    if (!stageEnd) return;
    if (nextWords) return;
    previewApi
      .words(2)
      .then(({ words: list }) => setNextWords(list))
      .catch(() => setNextWords([]));
  }, [stageEnd, nextWords]);

  useEffect(() => {
    if (word) track("word_viewed", { wordId: word.id });
  }, [word]);

  if (failed || (words && words.length === 0)) {
    return (
      <div className="c-page">
        <ScreenTitle title="새 단어" />
        <h2 className="c-title">단어를 불러오지 못했어요.</h2>
        <p className="c-body">인터넷 연결을 확인하고 잠시 뒤 다시 열어 주세요.</p>
      </div>
    );
  }
  if (!words || !word) {
    return (
      <div className="c-page">
        <ScreenTitle title="새 단어" />
        <p className="c-label">단어를 불러오고 있어요…</p>
      </div>
    );
  }

  const busy = practice.playing !== null;
  const play = (key: string, ref: string | null, role: "word" | "example" | "example_more", label: string) => {
    setActive(key);
    void practice.playRole(ref, role, label).finally(() => {
      setActive((current) => (current === key ? null : current));
    });
  };
  const listening = (key: string) => busy && active === key;

  return (
    <div className="c-page">
      <ScreenTitle title={`${word.word} · 새 단어`} />
      <div className="c-top">
        <p className="c-label">
          <span className="c-num sm">03</span> 새 단어{stage > 1 ? ` · ${stage}단계` : ""}
        </p>
      </div>

      <div className="c-words" role="group" aria-label="살펴볼 단어">
        {words.map((row) => (
          <button key={row.id} type="button" aria-pressed={row.id === word.id} onClick={() => setParams(stage > 1 ? { stage: String(stage), word: row.id } : { word: row.id }, { replace: true })}>
            {row.word}
            {row.id === word.id ? <Blade /> : <span className="blade-gap" />}
          </button>
        ))}
        {/* 낱말 줄 끝에는 늘 다음 단계로 가는 길을 둔다. 아직 열지 않은 단계는 흐리게만 보인다. */}
        {stage < 5 ? (
          OPEN_STAGES.includes((stage + 1) as StageNo) ? (
            <Link to={wordsPath((stage + 1) as StageNo)} className="c-words-next">
              {stage + 1}단계 →
              <Blade tone="lavender" />
            </Link>
          ) : (
            <span className="c-words-next is-later" title="아직 열리지 않았어요">
              {stage + 1}단계 →
              <span className="blade-gap" />
            </span>
          )
        ) : nextGroup ? (
          // 5단계 끝은 다음 자음 묶음으로 잇는다. 묶음을 고르는 화면이 생기기 전까지는 흐리게만 둔다.
          <span className="c-words-next is-later" title={nextGroup.ready ? "곧 이어서 열려요" : "아직 열리지 않았어요"}>
            {nextGroup.label} →
            <span className="blade-gap" />
          </span>
        ) : null}
      </div>

      <article className="c-card">
        <div className="c-card-head">
          <div>
            <h2 className="c-word">{word.word}</h2>
            <p className="c-label">
              {word.positionLabel} {word.consonant}
            </p>
          </div>
          <button
            type="button"
            className="c-round sm"
            onClick={() => play("word", word.wordAudioRef, "word", word.word)}
            disabled={busy || !word.wordAudioRef}
          >
            {listening("word") ? "듣는 중" : word.wordAudioRef ? "듣기" : "준비 중"}
          </button>
        </div>
        <div className="c-line" />
        <div>
          <p className="c-label">뜻</p>
          <p className="c-body">{word.gloss || "뜻을 준비하고 있어요."}</p>
        </div>
        {word.partners.length > 0 ? (
          <div className="pair-row is-inline">
            <p className="pair-label">비교해 보세요.</p>
            <div className="pair-words" role="group" aria-label={`${word.word}와 비교해 들을 말`}>
              {word.partners.map((partner) => {
                const key = `partner:${partner.consonant}:${partner.word}`;
                const on = listening(key);
                return (
                  <button
                    key={`${partner.consonant}-${partner.word}`}
                    type="button"
                    disabled={busy || !partner.audioRef}
                    onClick={() => play(key, partner.audioRef, "word", partner.word)}
                  >
                    <b>{partner.consonant}</b> {partner.word}
                    {on ? " · 듣는 중" : partner.audioRef ? "" : " · 음원 준비 중"}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
        <DictTabs word={word.word} wordId={word.id} pos={word.pos} dict={word.dict} />
      </article>

      {word.example ? (
        <div className="c-example">
          <p className="c-label">예문 · {word.scene}</p>
          <p className="c-key">{word.example}</p>
        </div>
      ) : (
        <p className="c-body">예문이 아직 없는 단어예요.</p>
      )}

      <section className="c-voices" aria-labelledby="c-voices-title">
        <h3 id="c-voices-title" className="c-voices-title">서로 다른 목소리로</h3>
        <div className="c-voices-grid">
          <span />
          {word.voices.map((voice) => (
            <span key={voice.key} className="c-voices-head">
              {voice.label}
            </span>
          ))}
          {(
            [
              { kind: "word", label: "단어", text: word.word },
              ...(word.example ? [{ kind: "example", label: "예문", text: word.example }] : []),
            ] as Array<{ kind: "word" | "example"; label: string; text: string }>
          ).map((row) => (
            <div key={row.kind} className="c-voices-row" role="group" aria-label={`${row.label} 듣기`}>
              <span className="c-voices-rowlabel">{row.label}</span>
              {word.voices.map((voice) => {
                const ref = row.kind === "word" ? voice.wordRef : voice.exampleRef;
                const key = `${row.kind}:${voice.key}`;
                const on = listening(key);
                return (
                  <button
                    key={voice.key}
                    type="button"
                    className={`c-voice-btn is-${row.kind}${on ? " is-on" : ""}`}
                    aria-label={`${voice.label} ${row.label} 듣기`}
                    disabled={busy || !ref}
                    onClick={() => play(key, ref, row.kind, row.text)}
                  >
                    {on ? "듣는 중" : ref ? <PlayIcon /> : "준비 중"}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </section>
      {word.extraExamples.length + word.moreExamples.length > 0 ? (
        <details className="c-more-examples">
          <summary className="c-link">예문 더 보기 ({word.extraExamples.length + word.moreExamples.length})</summary>
          {[
            ...word.extraExamples.map((extra) => ({ key: `e${extra.index}`, label: `예문 ${extra.index}`, text: extra.text, audioRef: extra.audioRef })),
            ...word.moreExamples.map((more, index) => ({ key: `m${index}`, label: `${more.groupLabel} 연습 예문`, text: more.text, audioRef: more.audioRef })),
          ].map((row) => (
            <div key={row.key} className="c-example">
              <p className="c-label">{row.label}</p>
              <p className="c-key">{row.text}</p>
              <button
                type="button"
                className="c-link"
                onClick={() => void practice.playRole(row.audioRef, "example_more", row.text)}
                disabled={busy || !row.audioRef}
              >
                {row.audioRef ? "이 예문 듣기" : "예문 음원 준비 중"}
              </button>
            </div>
          ))}
        </details>
      ) : null}
      {word.related ? (
        <p className="c-body">
          <span className="c-label">함께 쓰는 표현 </span>
          {word.related}
        </p>
      ) : null}

      {/* '내 말에 담기'는 아직 서버에 저장되지 않아 새로고침하면 사라진다. 저장을 만들 때까지 숨긴다. */}
      {stageEnd ? (
        <section id="c-next-stage" className="c-next-stage" aria-labelledby="c-next-stage-title">
          <div className="c-rule" />
          <p className="c-label">1단계 낱말 {words.length}개를 모두 살펴봤어요</p>
          <h3 id="c-next-stage-title">다음 단계 · 받침 뒤의 ㅈ · ㅊ · ㅉ</h3>
          <p className="c-body">
            앞 글자에 받침 ㄴ · ㅁ · ㅇ · ㄹ이 있어도 세 소리를 가려 들을 수 있을까요? 두 낱말을 먼저 들어 보세요.
          </p>
          {(() => {
            const pair = STAGE2_PREVIEW.map((text) => nextWords?.find((row) => row.word === text)).filter(
              (row): row is WordView => !!row,
            );
            return pair.length > 0 ? (
              <div className="pair-row">
                <p className="pair-label">비교해 보세요.</p>
                <div className="pair-words" role="group" aria-label="2단계 낱말 비교해 듣기">
                  {pair.map((row) => {
                    const key = `next:${row.word}`;
                    return (
                      <button
                        key={row.id}
                        type="button"
                        disabled={busy || !row.wordAudioRef}
                        onClick={() => play(key, row.wordAudioRef, "word", row.word)}
                      >
                        <b>{row.consonant}</b> {row.word}
                        {listening(key) ? " · 듣는 중" : row.wordAudioRef ? "" : " · 음원 준비 중"}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null;
          })()}
          {nextWords && nextWords.length > 0 ? (
            <p className="c-label">
              2단계 낱말 {nextWords.length}개 · {nextWords.slice(0, 5).map((row) => row.word).join(", ")} …
            </p>
          ) : null}
          <StripLink onClick={() => navigate(wordsPath(2))}>2단계 시작하기</StripLink>
        </section>
      ) : (
        <StripLink onClick={() => navigate("/finish")}>학습 리포트 보기</StripLink>
      )}
      <p className="c-foot">
        {stageEnd ? (
          <>
            <Link to="/finish">학습 리포트 보기</Link> ·{" "}
          </>
        ) : null}
        <Link to="/listen">소리 익히기로 돌아가기</Link>
      </p>
    </div>
  );
}
