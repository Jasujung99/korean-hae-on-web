// 학습자 설정: 듣기(연습 목소리, 예문 읽는 빠르기), 보기(사전 풀이 언어, 화면 넘기기), 이 기기(나가기), 접힌 사전 자료 출처.
// 값은 학습자 id에 저장된다. 기기를 바꿔도 같은 설정으로 이어진다.
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import type { DictLanguage } from "../../../server/preview/contract.ts";
import { accountApi } from "../../preview/api";
import { usePractice } from "../../preview/PracticeContext";
import { useLearner } from "../../preview/settings";
import { resetTelemetry, flushEvents } from "../../preview/telemetry";
import { ScreenTitle } from "../../ui";
import { LANGUAGES } from "./DictInline";

export function SettingsScreen() {
  const learner = useLearner();
  const practice = usePractice();
  const [leaving, setLeaving] = useState(false);
  const voices = learner.me?.practiceVoices ?? [];
  const location = useLocation();

  // 사전 풀이의 'CC BY-SA 2.0 KR' 링크(/settings#dict-license)로 들어오면 출처 칸으로 내려간다. 앱 안 이동은 해시로 스크롤하지 않아서 직접 부른다.
  useEffect(() => {
    if (location.hash !== "#dict-license") return;
    document.getElementById("dict-license")?.scrollIntoView?.({ block: "start" });
  }, [location.hash]);

  // 사전 1·2. 사전 1을 사전 2와 같은 언어로 바꾸면 사전 2는 없음이 된다.
  const [dict1, dict2] = learner.dictLanguages;
  const chooseDict1 = (key: DictLanguage) =>
    void learner.change({ dictLanguages: dict2 && dict2 !== key ? [key, dict2] : [key] });
  const chooseDict2 = (key: DictLanguage | null) => {
    const first = dict1 ?? "ru";
    void learner.change({ dictLanguages: key && key !== first ? [first, key] : [first] });
  };

  const chooseVoice = async (key: string) => {
    await learner.change({ practiceVoice: key });
    await practice.refreshSession();
  };

  const leave = async () => {
    if (!window.confirm("이 기기에서 나갈까요? 학습 기록은 그대로 남고, 받은 링크로 다시 들어올 수 있어요. 함께 쓰는 컴퓨터라면 브라우저 방문 기록도 지워 주세요.")) return;
    setLeaving(true);
    try {
      await flushEvents();
      await accountApi.leave();
    } finally {
      resetTelemetry();
      window.location.assign("/");
    }
  };

  const licenseLinked = location.hash === "#dict-license";

  return (
    <section className="panel stack acct-settings" aria-labelledby="settings-title">
      <ScreenTitle title="설정" />
      <p className="eyebrow">{learner.me?.learner.nickname} 님</p>
      <h2 id="settings-title">설정</h2>

      <section className="set-group" aria-labelledby="set-listen">
        <h3 id="set-listen" className="set-group-title">듣기</h3>
        <div className="set-box">
          <fieldset className="acct-choice set-row">
            <legend>연습 목소리</legend>
            <div className="practice-voice-list set-voices" role="radiogroup" aria-label="연습 목소리">
              {voices.map((row) => {
                const on = learner.practiceVoice === row.key;
                return (
                  <div key={row.key} className={on ? "practice-voice is-on" : "practice-voice"}>
                    <button type="button" role="radio" aria-checked={on} onClick={() => void chooseVoice(row.key)}>
                      <span>{row.label}</span>
                      <small>{row.note}</small>
                    </button>
                    <button
                      type="button"
                      className="text-link set-voice-play"
                      disabled={!row.sampleRef || practice.playing !== null}
                      onClick={() => void practice.playRole(row.sampleRef, "voice", row.voice)}
                    >
                      {row.sampleRef ? "들어 보기" : "음원 준비 중"}
                    </button>
                  </div>
                );
              })}
            </div>
          </fieldset>
          <fieldset className="acct-choice set-row">
            <legend>예문 읽는 빠르기</legend>
            <div className="mode-nav set-seg">
              <button type="button" aria-pressed={learner.exampleReading !== "turns"} onClick={() => void learner.change({ exampleReading: "spoken" })}>
                말하듯이
              </button>
              <button type="button" aria-pressed={learner.exampleReading === "turns"} onClick={() => void learner.change({ exampleReading: "turns" })}>
                또박또박
              </button>
            </div>
            <p className="small">또박또박은 끊어서 천천히 읽어요. 예문에만 적용돼요.</p>
          </fieldset>
        </div>
      </section>

      <section className="set-group" aria-labelledby="set-view">
        <h3 id="set-view" className="set-group-title">보기</h3>
        <div className="set-box">
          <fieldset className="acct-choice set-row">
            <legend>사전 풀이 언어 · 사전 1</legend>
            <div className="mode-nav set-seg">
              {LANGUAGES.map((row) => (
                <button key={row.key} type="button" lang={row.key} aria-pressed={dict1 === row.key} onClick={() => chooseDict1(row.key)}>
                  {row.label}
                </button>
              ))}
            </div>
          </fieldset>
          <fieldset className="acct-choice set-row">
            <legend>사전 풀이 언어 · 사전 2</legend>
            <div className="mode-nav set-seg">
              <button type="button" aria-pressed={!dict2} onClick={() => chooseDict2(null)}>
                없음
              </button>
              {LANGUAGES.filter((row) => row.key !== dict1).map((row) => (
                <button key={row.key} type="button" lang={row.key} aria-pressed={dict2 === row.key} onClick={() => chooseDict2(row.key)}>
                  {row.label}
                </button>
              ))}
            </div>
            <p className="small">사전 풀이에 사전 1, 사전 2 차례로 보여요.</p>
          </fieldset>
          <fieldset className="acct-choice set-row">
            <legend>화면 넘기기</legend>
            <div className="mode-nav set-seg">
              <button type="button" aria-pressed={learner.style === "canvas"} onClick={() => void learner.change({ style: "canvas" })}>
                한 장씩
              </button>
              <button type="button" aria-pressed={learner.style === "proto"} onClick={() => void learner.change({ style: "proto" })}>
                한눈에
              </button>
            </div>
            <p className="small">한 장씩은 공책처럼 넘기고, 한눈에는 단계를 차례로 보여 줘요.</p>
          </fieldset>
        </div>
      </section>

      <section className="set-group" aria-labelledby="set-device">
        <h3 id="set-device" className="set-group-title">이 기기</h3>
        <div className="set-box">
          <div className="set-row set-leave">
            <div>
              <p className="set-row-label">이 기기에서 나가기</p>
              <p className="small">기록은 지워지지 않아요. 받은 링크로 다시 들어올 수 있어요. 함께 쓰는 컴퓨터라면 브라우저 방문 기록도 지워 주세요.</p>
            </div>
            <button type="button" className="set-leave-btn" aria-label="이 기기에서 나가기" disabled={leaving} onClick={() => void leave()}>
              {leaving ? "나가는 중…" : "나가기"}
            </button>
          </div>
        </div>
      </section>

      <section id="dict-license" className="acct-license" aria-labelledby="dict-license-title">
        <details open={licenseLinked || undefined}>
          <summary>
            <span id="dict-license-title">사전 자료 출처</span>
            <span className="set-license-tag">· CC BY-SA 2.0 KR</span>
          </summary>
          <p className="small">사전 풀이는 국립국어원 한국어기초사전과 표준국어대사전에서 옮겼어요.</p>
          <p className="small">크리에이티브 커먼즈 저작자표시-동일조건변경허락 2.0 대한민국 라이선스(CC BY-SA 2.0 KR)를 따라요.</p>
          <div className="acct-license-links">
            <a className="tc-ul" href="https://creativecommons.org/licenses/by-sa/2.0/kr/" target="_blank" rel="noopener noreferrer">
              라이선스 전문 보기
            </a>
            <a className="tc-ul" href="https://krdict.korean.go.kr/" target="_blank" rel="noopener noreferrer">
              한국어기초사전
            </a>
            <a className="tc-ul" href="https://stdict.korean.go.kr/" target="_blank" rel="noopener noreferrer">
              표준국어대사전
            </a>
          </div>
        </details>
      </section>
    </section>
  );
}
