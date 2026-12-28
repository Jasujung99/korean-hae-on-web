import { Fragment } from 'preact';
import { Mail } from './Mail.jsx';
import { Notice } from './Notice.jsx';

// 화면 틀. 값은 모두 Exam.jsx의 view()가 만든다.
export const View = ({ v }) => (
<div ref={v.setRoot} style={`position: relative; display: flex; flex-direction: column; width: 100%; min-height: 100vh; background: ${v.ground}; color: #262502; font-family: 'Noto Serif KR', 'Nanum Myeongjo', serif; word-break: keep-all; overflow-wrap: anywhere; text-wrap: pretty;`}>

{v.isCover && <>
<main style={`width: 100%; max-width: 1120px; margin: auto; box-sizing: border-box; padding: ${v.L.coverPad}; display: flex; flex-wrap: wrap; align-items: stretch; gap: ${v.L.coverGap};`}>
  <section aria-labelledby="exam-title" style={`position: relative; overflow: hidden; flex: 1 1 340px; max-width: ${v.L.bookMax}; min-height: ${v.L.bookH}; box-sizing: border-box; padding: ${v.L.bookPad}; display: flex; flex-direction: column; border-radius: 12px; background: #4c4f2c; color: #fefcf3;`}>
    <svg aria-hidden="true" viewBox="0 0 240 260" style={`position: absolute; top: 0; right: 0; width: ${v.L.leafW}; height: ${v.L.leafH};`}><path d="M240 0C150 34 66 128 30 250C92 150 160 84 240 40Z" fill="#a69e6e"></path></svg>
    <img src="/logo-cream.svg" alt="해온 haeon" style={`position: relative; display: block; width: ${v.L.logoW}; height: auto;`} />
    <h1 id="exam-title" style={`position: relative; margin: auto 0 0; font: 600 ${v.L.titleFont} 'Noto Serif KR', 'Nanum Myeongjo', serif;`}>ㅈ·ㅊ·ㅉ<br />듣기 시험 2</h1>
    <span aria-hidden="true" style="display: block; flex: none; width: 28px; height: 1px; margin: 20px 0; background: #fefcf3;"></span>
    <dl style="display: grid; grid-template-columns: 88px minmax(0, 1fr); gap: 4px 12px; margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">
      <dt>듣기</dt><dd style="margin: 0;">8문항(32점)</dd>
      <dt>읽기·쓰기</dt><dd style="margin: 0;">17문항(68점)</dd>
      <dt>시험 시간</dt><dd style="margin: 0;">60분</dd>
      <dt>난이도</dt><dd style="margin: 0;">중급~중상급</dd>
    </dl>
    <label style="display: flex; align-items: center; gap: 14px; margin-top: 24px; font: 500 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">이름<input type="text" value={v.who} onInput={v.typeWho} autocomplete="off" spellcheck="false" style="flex: 1 1 0; min-width: 0; height: 44px; box-sizing: border-box; padding: 0 4px; border: 0; border-bottom: 1px solid #fefcf3; border-radius: 0; background: transparent; color: #fefcf3; font: 500 18px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;" /></label>
  </section>
  <section aria-labelledby="before-title" style="flex: 1 1 440px; min-width: 0; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; gap: 28px;">
    <h2 id="before-title" style="margin: 0; font: 600 24px/34px 'Noto Serif KR', 'Nanum Myeongjo', serif;">시작 전 확인 사항</h2>
    <ol style="display: flex; flex-direction: column; gap: 22px; margin: 0; padding: 0; list-style: none;">
      <li style="display: grid; grid-template-columns: 44px minmax(0, 1fr);">
        <span aria-hidden="true" style="color: #4c4f2c; font: 700 26px/28px 'EB Garamond', serif;">01</span>
        <div style="display: flex; flex-direction: column; align-items: flex-start; gap: 4px;">
          <h3 style="margin: 0; font: 700 17px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">소리가 잘 들리는지 확인해 주세요.</h3>
          <p style="margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.soundText}</p>
          <button type="button" aria-pressed={v.sound} onClick={v.toggleSound} style={`display: inline-flex; align-items: center; gap: 10px; min-height: 44px; margin-top: 6px; padding: 0 20px; border: 1px solid #262502; border-radius: 9999px; background: ${v.soundBg}; color: #262502; font: 500 15px/20px 'Noto Sans KR', sans-serif; cursor: pointer;`}><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z"></path><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"></path></svg>{v.soundLabel}</button>
        </div>
      </li>
      <li style="display: grid; grid-template-columns: 44px minmax(0, 1fr);">
        <span aria-hidden="true" style="color: #4c4f2c; font: 700 26px/28px 'EB Garamond', serif;">02</span>
        <div style="display: flex; flex-direction: column; gap: 4px;">
          <h3 style="margin: 0; font: 700 17px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">듣기는 시작하면 자동으로 재생돼요.</h3>
          <p style="margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">문항마다 두 번씩 재생돼요. 중간에 멈추거나 되감을 수 없어요.</p>
        </div>
      </li>
      <li style="display: grid; grid-template-columns: 44px minmax(0, 1fr);">
        <span aria-hidden="true" style="color: #4c4f2c; font: 700 26px/28px 'EB Garamond', serif;">03</span>
        <div style="display: flex; flex-direction: column; gap: 4px;">
          <h3 style="margin: 0; font: 700 17px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">시험지에서 답을 고르면 답안지에도 함께 표시돼요.</h3>
          <p style="margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">답안지를 제출하기 전까지는 언제든 답을 고칠 수 있어요.</p>
        </div>
      </li>
      <li style="display: grid; grid-template-columns: 44px minmax(0, 1fr);">
        <span aria-hidden="true" style="color: #4c4f2c; font: 700 26px/28px 'EB Garamond', serif;">04</span>
        <div style="display: flex; flex-direction: column; gap: 4px;">
          <h3 style="margin: 0; font: 700 17px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">시험 시간은 60분이에요.</h3>
          <p style="margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">제한 시간이 끝나면 답안지가 자동으로 제출돼요. 중간에 화면을 닫으면 작성한 답이 모두 사라져요.</p>
        </div>
      </li>
    </ol>
    <div style={`position: ${v.L.startPos}; bottom: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; padding: ${v.L.startPad}; background: #fefcf3;`}>
      <button type="button" onClick={v.start} style={`flex: ${v.L.startFlex}; min-height: 56px; padding: 0 40px; border: 0; border-radius: 9999px; background: #4c4f2c; color: #fefcf3; font: 500 17px/24px 'Noto Sans KR', sans-serif; cursor: pointer;`} disabled={v.startOff}>{v.startLabel}</button>
      <p style="margin: 0; font: 400 15px/24px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.startNote}</p>
    </div>
    <p style="margin: 0; color: #5a5956; font: 400 13px/20px 'Noto Serif KR', 'Nanum Myeongjo', serif;">서비스 개선을 위해 답안 및 접속 정보 등을 수집합니다. 이름은 저장되지 않습니다.</p>
  </section>
</main>
</>}

{v.isReport && <>
<main style={`width: 100%; max-width: 1120px; margin: auto; box-sizing: border-box; padding: ${v.L.reportMain}; display: flex; flex-wrap: wrap; align-items: stretch; gap: ${v.L.reportCols};`}>
  <section aria-labelledby="report-exam" style={`position: relative; overflow: hidden; flex: 1 1 340px; max-width: ${v.L.bookMax}; min-height: ${v.L.reportH}; box-sizing: border-box; padding: ${v.L.reportPad}; display: flex; flex-direction: column; border-radius: 12px; background: #4c4f2c; color: #fefcf3;`}>
    <svg aria-hidden="true" viewBox="0 0 240 260" style={`position: absolute; top: 0; right: 0; width: ${v.L.reportLeafW}; height: ${v.L.reportLeafH};`}><path d="M240 0C150 34 66 128 30 250C92 150 160 84 240 40Z" fill="#a69e6e"></path></svg>
    <img src="/logo-cream.svg" alt="해온 haeon" style={`position: relative; display: block; width: ${v.L.logoW}; height: auto;`} />
    <h1 id="report-exam" style={`position: relative; margin: auto 0 0; padding-top: 24px; font: 600 ${v.L.reportTitle} 'Noto Serif KR', 'Nanum Myeongjo', serif;`}>ㅈ·ㅊ·ㅉ<br />듣기 시험 2</h1>
    {v.hasWho && <><p style="position: relative; display: flex; gap: 14px; margin: 18px 0 0; padding-bottom: 6px; border-bottom: 1px solid #fefcf3; font: 500 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;"><span>이름</span><span style="flex: 1 1 0; min-width: 0;">{v.who}</span></p></>}
  </section>
  <section aria-labelledby="report-title" style={`flex: 1 1 440px; min-width: 0; box-sizing: border-box; display: flex; flex-direction: column; justify-content: center; gap: ${v.L.reportGap};`}>
    <div style="display: flex; flex-direction: column; gap: 4px;">
      <p style="margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.reportLead}</p>
      <h2 id="report-title" style="margin: 0; font: 600 24px/34px 'Noto Serif KR', 'Nanum Myeongjo', serif;">채점 결과</h2>
    </div>
    <div style="display: flex; align-items: baseline; gap: 16px; color: #564661;">
        <p style={`position: relative; margin: 0; font: 700 ${v.L.totalFont} 'EB Garamond', serif; font-variant-numeric: lining-nums;`}>{v.score.total}<svg aria-hidden="true" viewBox="0 0 90 16" preserveAspectRatio="none" style="position: absolute; left: -4px; right: -4px; bottom: -8px; width: calc(100% + 8px); height: 14px;"><path d="M2 5C28 3 58 2 88 3M6 13C32 10 60 9 86 10" fill="none" stroke="#564661" stroke-width="2.4" stroke-linecap="round" vector-effect="non-scaling-stroke"></path></svg></p>
        <p style="margin: 0; font: 500 20px/32px 'Noto Serif KR', 'Nanum Myeongjo', serif;">/ 100점</p>
    </div>
    <dl style="margin: 8px 0 0; border-bottom: 1px solid #b6b4b2; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">
      <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 16px; padding: 9px 0; border-top: 1px solid #b6b4b2;"><dt>듣기</dt><dd style="margin: 0; font-weight: 700;">{v.score.hear}</dd></div>
      <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 16px; padding: 9px 0; border-top: 1px solid #b6b4b2;"><dt>읽기·쓰기</dt><dd style="margin: 0; font-weight: 700;">{v.score.read}</dd></div>
      <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 16px; padding: 9px 0; border-top: 1px solid #b6b4b2;"><dt>쓰기 직접 채점</dt><dd style="margin: 0; font-weight: 700;">{v.score.selfWait}</dd></div>
      <div style="display: flex; justify-content: space-between; align-items: baseline; gap: 16px; padding: 9px 0; border-top: 1px solid #b6b4b2;"><dt>다시 볼 문항</dt><dd style="margin: 0; font-weight: 700;">{v.score.wrongCount}</dd></div>
    </dl>
    {v.selfLeft && <><p style="margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.selfKindText} 해설에서 예시 답안을 보고 점수를 고르면 총점에 더해져요.</p></>}
    <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 10px 12px;">
      <button type="button" onClick={v.toReview} style={`flex: ${v.L.reportBtn}; min-height: 56px; padding: 0 32px; border: 0; border-radius: 9999px; background: #4c4f2c; color: #fefcf3; font: 500 17px/24px 'Noto Sans KR', sans-serif; cursor: pointer;`}>정답과 해설 보기</button>
      <button type="button" onClick={v.finish} style={`flex: ${v.L.reportBtn}; min-height: 48px; padding: 0 22px; border: 1px solid #262502; border-radius: 9999px; background: #fefcf3; color: #262502; font: 500 15px/22px 'Noto Sans KR', sans-serif; cursor: pointer;`}>바로 마치기</button>
    </div>
  </section>
  <Mail L={v.L} form={v.form} set={v.setForm} slip />
  <div style={`flex: 1 1 100%; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: ${v.L.tipAlign}; gap: 8px 20px;`}>
    <p style="margin: 0; color: #5a5956; font: 400 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">이 시험은 해온한국어가 만들어 무료로 공개하고 있어요.</p>
    <a href={v.kofi} onClick={v.toKofi} target="_blank" rel="noopener" style="box-sizing: border-box; display: inline-flex; align-items: center; gap: 10px; min-height: 48px; padding: 4px 18px; border-radius: 9999px; background: #eee6f0; color: #564661; text-decoration: none; cursor: pointer;"><svg aria-hidden="true" viewBox="0 0 52 44" width="26" height="22" fill="none" stroke="#564661" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" style="flex: none;"><path d="M10 17h26v11a10 10 0 0 1-10 10h-6a10 10 0 0 1-10-10ZM36 20h3.5a5.2 5.2 0 0 1 0 10.4h-3.8M7 42h32M19 12c-2.4-2.6 2.4-4.6 0-7.4M27 12c-2.4-2.6 2.4-4.6 0-7.4"></path></svg><span style="display: flex; flex-direction: column;"><span style="display: inline-flex; align-items: center; gap: 6px; font: 500 14px/20px 'Noto Sans KR', sans-serif;">Ko-fi로 해온한국어 후원하기<svg aria-hidden="true" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="flex: none;"><path d="M8 16L17 7M9.5 7H17v7.5"></path></svg></span><span lang="en" style="font: 400 13px/18px 'Noto Sans KR', sans-serif;">Support HAEON Korean on Ko-fi</span></span></a>
  </div>
</main>
</>}

{v.isEnd && <>
<main style={`width: 100%; max-width: 1120px; margin: 0 auto; box-sizing: border-box; padding: ${v.L.endMain}; display: flex; flex-wrap: wrap; align-items: stretch; gap: ${v.L.endGap};`}>
  <section aria-labelledby="end-title" style={`order: ${v.L.endOrder}; align-self: flex-start; position: relative; overflow: hidden; flex: 1 1 340px; max-width: ${v.L.bookMax}; min-height: ${v.L.endH}; box-sizing: border-box; padding: ${v.L.endPad}; display: flex; flex-direction: column; border-radius: 12px; background: #4c4f2c; color: #fefcf3;`}>
    <svg aria-hidden="true" viewBox="0 0 240 260" style={`position: absolute; top: 0; left: 0; width: ${v.L.endLeafW}; height: ${v.L.endLeafH};`}><path d="M0 0C90 34 174 128 210 250C148 150 80 84 0 40Z" fill="#a69e6e"></path></svg>
    <img src="/logo-cream.svg" alt="해온 haeon" style={`position: relative; display: block; width: ${v.L.endLogoW}; height: auto; align-self: flex-end;`} />
    <h1 id="end-title" style={`position: relative; margin: auto 0 0; padding-top: ${v.L.endTitleGap}; font: 600 ${v.L.endFont} 'Noto Serif KR', 'Nanum Myeongjo', serif;`}>{v.hasWho && <><span style="display: block;">{v.who} 님,</span></>}<span style="display: block;">수고하셨어요.</span></h1>
    {v.isPc && <><span aria-hidden="true" style="display: block; flex: none; width: 28px; height: 1px; margin: 20px 0 16px; background: #fefcf3;"></span></>}
    <div style={`display: flex; flex-direction: ${v.L.endScoreDir}; align-items: baseline; justify-content: space-between; margin-top: ${v.L.endScoreGap};`}>
      <p style="margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.totalName}</p>
      <div style="display: flex; align-items: baseline; gap: 12px;">
        <p style={`position: relative; margin: 0; font: 700 ${v.L.endScoreFont} 'EB Garamond', serif; font-variant-numeric: lining-nums;`}>{v.score.total}<svg aria-hidden="true" viewBox="0 0 90 16" preserveAspectRatio="none" style="position: absolute; left: -4px; right: -4px; bottom: -8px; width: calc(100% + 8px); height: 14px;"><path d="M2 5C28 3 58 2 88 3M6 13C32 10 60 9 86 10" fill="none" stroke="#bec79e" stroke-width="2.4" stroke-linecap="round" vector-effect="non-scaling-stroke"></path></svg></p>
        <p style="margin: 0; font: 500 18px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">/ 100점</p>
      </div>
    </div>
    <p style="margin: 12px 0 0; font: 400 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.endParts}</p>
    <section aria-labelledby="again-title" style="margin-top: 14px; padding-top: 6px; border-top: 1px solid #a69e6e; display: flex; flex-direction: column;">
      <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 12px;">
        <h2 id="again-title" style="margin: 0; font: 600 17px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.againTitle}</h2>
        <button type="button" onClick={v.again} style="min-height: 44px; padding: 0 2px; border: 0; background: none; color: #fefcf3; font: 500 14px/22px 'Noto Sans KR', sans-serif; text-decoration: underline; text-underline-offset: 4px; cursor: pointer;">처음부터 다시 풀기</button>
      </div>
      {v.score.hasWrong && <>
      <p style="margin: 0; font: 400 14px/24px 'Noto Serif KR', 'Nanum Myeongjo', serif;">번호를 누르면 그 문항의 해설로 이동해요.</p>
      <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px;">{v.score.wrong.map((w, i) => <Fragment key={i}><button type="button" onClick={w.go} aria-label={w.label} style="min-width: 44px; height: 44px; padding: 0 12px; border: 1px solid #fefcf3; border-radius: 9999px; background: transparent; color: #fefcf3; font: 700 15px/20px 'Noto Serif KR', 'Nanum Myeongjo', serif; cursor: pointer;">{w.no}</button></Fragment>)}</div>
      </>}
      {v.selfLeft && <>
      <p style="margin: 6px 0 0; font: 400 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.selfLeftText} <button type="button" onClick={v.goSelf} style="min-height: 44px; padding: 0 2px; border: 0; background: none; color: #fefcf3; font: 500 14px/22px 'Noto Sans KR', sans-serif; text-decoration: underline; text-underline-offset: 4px; cursor: pointer;">직접 채점하기</button></p>
      </>}
    </section>
  </section>
  <div style={`order: 1; align-self: flex-start; flex: 1 1 440px; min-width: 0; min-height: ${v.L.endH}; box-sizing: border-box; display: flex; flex-direction: column; gap: ${v.L.endStack};`}>
    <Mail L={v.L} form={v.form} set={v.setForm} />
    <section aria-labelledby="support-title" style={`box-sizing: border-box; display: flex; flex-direction: column; padding: ${v.L.supportPad}; border-radius: 12px; background: #eee6f0;`}>
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 12px;">
        <h2 id="support-title" style={`margin: 0; font: 600 ${v.L.supportTitle} 'Noto Serif KR', 'Nanum Myeongjo', serif;`}>다음 시험을 응원해 주세요.</h2>
        <svg aria-hidden="true" viewBox="0 0 52 44" width="46" height="39" fill="none" stroke="#564661" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="flex: none;"><path d="M10 17h26v11a10 10 0 0 1-10 10h-6a10 10 0 0 1-10-10ZM36 20h3.5a5.2 5.2 0 0 1 0 10.4h-3.8M7 42h32M19 12c-2.4-2.6 2.4-4.6 0-7.4M27 12c-2.4-2.6 2.4-4.6 0-7.4"></path></svg>
      </div>
      <p style="margin: 4px 0 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;"><span style="display: block;">이 시험은 해온한국어가 만들어 무료로 공개하고 있어요.</span><span style="display: block;">공부에 도움이 되었다면 후원으로 함께해 주세요.</span></p>
      <p lang="en" style="margin: 6px 0 0; font: 400 17px/24px 'EB Garamond', serif;">HAEON Korean created this test and shares it for free. If it helped you, feel free to support our next one.</p>
      <a href={v.kofi} onClick={v.toKofi} target="_blank" rel="noopener" style={`align-self: ${v.L.supportSelf}; box-sizing: border-box; margin-top: 14px; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; min-height: 56px; padding: 6px ${v.L.supportBtn}; border-radius: 9999px; background: #564661; color: #fefcf3; font: 500 16px/22px 'Noto Sans KR', sans-serif; text-decoration: none; cursor: pointer;`}><span style="display: inline-flex; align-items: center; gap: 8px;">Ko-fi로 해온한국어 후원하기<svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="flex: none;"><path d="M8 16L17 7M9.5 7H17v7.5"></path></svg></span><span lang="en" style="font: 400 14px/20px 'Noto Sans KR', sans-serif;">Support HAEON Korean on Ko-fi</span></a>
    </section>
  </div>
</main>
</>}

{v.isPaper && <>
<header style="position: sticky; top: 0; z-index: 10; background: #4c4f2c; color: #fefcf3;">
  <div style={`max-width: ${v.L.maxW}; margin: 0 auto; box-sizing: border-box; padding: ${v.L.barPad}; display: flex; flex-wrap: wrap; align-items: center; gap: ${v.L.barGap};`}>
    <h1 style={`order: 1; display: flex; align-items: center; gap: 10px; margin: 0; font: 600 ${v.L.nameFont} 'Noto Serif KR', 'Nanum Myeongjo', serif;`}><img src="/mark-cream.svg" alt="" style="display: block; flex: none; width: 24px; height: auto;" /><span>ㅈ·ㅊ·ㅉ 듣기 시험 2</span></h1>
    {v.cast.show && <>
    <div role="group" aria-label="듣기 안내" style={`order: ${v.L.castOrder}; flex: ${v.L.castFlex}; min-width: 0; display: flex; align-items: center; gap: 12px; min-height: ${v.L.castH};`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#fefcf3" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="flex: none;"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z"></path><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"></path></svg>
      <div style="flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; gap: 6px;">
        <p style="margin: 0; font: 500 14px/20px 'Noto Sans KR', sans-serif;">{v.cast.text}</p>
        {v.cast.line && <><span aria-hidden="true" style="display: block; height: 3px; overflow: hidden; border-radius: 9999px; background: rgba(254, 252, 243, 0.3);"><span style={`display: block; width: ${v.cast.pct}; height: 3px; background: #bec79e;`}></span></span></>}
      </div>
      {v.cast.away && <><button type="button" onClick={v.follow} style="flex: none; height: 44px; padding: 0 16px; border: 1px solid #fefcf3; border-radius: 9999px; background: transparent; color: #fefcf3; font: 500 14px/20px 'Noto Sans KR', sans-serif; cursor: pointer;">현재 듣는 문항으로</button></>}{v.cast.stopped && <><button type="button" onClick={v.cast.resume} style="flex: none; height: 44px; padding: 0 16px; border: 1px solid #fefcf3; border-radius: 9999px; background: transparent; color: #fefcf3; font: 500 14px/20px 'Noto Sans KR', sans-serif; cursor: pointer;">이어서 듣기</button></>}
    </div>
    </>}
    {v.isExam && <>
    <div style={`order: ${v.L.timeOrder}; display: flex; align-items: center; gap: 10px; margin-left: auto;`}>
      {v.isPc && <><span aria-hidden="true" style="font: 400 14px/20px 'Noto Sans KR', sans-serif;">남은 시간</span></>}
      <svg aria-hidden="true" viewBox="0 0 40 40" width={v.L.dial} height={v.L.dial} style="flex: none;"><circle cx="20" cy="20" r="18" fill="none" stroke="#fefcf3" stroke-width="1.5"></circle><path d={v.dial} fill="#bec79e"></path></svg>
      <p role="timer" aria-label={v.timeLabel} style="min-width: 64px; margin: 0; font: 700 26px/32px 'EB Garamond', serif; font-variant-numeric: lining-nums tabular-nums;">{v.time}</p>
    </div>
    </>}
    {v.returned && <><p style="order: 3; margin: 0 0 0 auto; font: 500 14px/32px 'Noto Sans KR', sans-serif;">채점 결과 및 해설</p></>}
    {v.score.away && <><button type="button" onClick={v.score.back} style="order: 3; min-height: 44px; margin: -6px 0 -6px auto; padding: 0 2px; border: 0; background: none; color: #fefcf3; font: 500 14px/20px 'Noto Sans KR', sans-serif; text-decoration: underline; text-underline-offset: 4px; cursor: pointer;">점수 보기</button></>}
    {v.graded && <><button type="button" onClick={v.finish} style="order: 4; flex: none; height: 44px; padding: 0 16px; border: 1px solid #fefcf3; border-radius: 9999px; background: transparent; color: #fefcf3; font: 500 14px/20px 'Noto Sans KR', sans-serif; cursor: pointer;">마치기</button></>}
  </div>
</header>

<main style={`flex: 1 1 auto; width: 100%; max-width: ${v.L.maxW}; margin: 0 auto; box-sizing: border-box; padding: ${v.L.deskPad}; display: flex; flex-wrap: wrap; align-items: flex-start; gap: ${v.L.deskGap};`}>

  <article aria-label="시험지" style={`position: relative; order: 2; flex: ${v.L.sheetFlex}; min-width: 0; min-height: ${v.L.sheetH}; display: flex; flex-direction: column; box-sizing: border-box; padding: ${v.L.sheetPad}; border: 1px solid #b6b4b2; background: #fefcf3; box-shadow: ${v.stack};`}>
    <header style="display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: end; gap: 12px; padding-bottom: 10px; border-bottom: 2px solid #262502;">
      <p style="margin: 0; color: #5a5956; font: 400 13px/22px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.L.sheetTag}</p>
      <h2 style="margin: 0; font: 700 22px/32px 'Noto Serif KR', 'Nanum Myeongjo', serif; letter-spacing: 0.1em;">{v.partName}</h2>
      <p style="justify-self: end; margin: 0; padding: 0 10px; border: 1px solid #262502; font: 500 13px/22px 'Noto Serif KR', 'Nanum Myeongjo', serif; white-space: nowrap;">{v.pageNo}</p>
    </header>

    <div style={`flex: 1 1 auto; display: grid; grid-template-columns: ${v.L.cols}; row-gap: 36px; margin-top: 22px;`}>
      {v.cols.map((col, i) => <Fragment key={i}>
      <div style={`min-width: 0; box-sizing: border-box; padding: ${col.pad}; border-left: ${col.rule}; display: flex; flex-direction: column; gap: 36px;`}>
        {col.blocks.map((b, i) => <Fragment key={b.label}>
        <section aria-label={b.label} style="display: flex; flex-direction: column; gap: 18px;">
          {b.head && <>
          <h3 style="margin: 0; font: 700 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{b.head}{b.live && <><span style="display: inline-flex; align-items: center; gap: 6px; margin-left: 10px; padding: 0 10px; border: 1px solid #4c4f2c; border-radius: 9999px; color: #4c4f2c; font: 500 13px/22px 'Noto Sans KR', sans-serif; vertical-align: 2px;"><span aria-hidden="true" style="display: block; width: 7px; height: 7px; border-radius: 9999px; background: #ca8d75;"></span>듣는 중</span></>}</h3>
          </>}
          {b.replay && <>
          <div style="display: flex; flex-wrap: wrap; gap: 8px;">
            <button type="button" aria-pressed={b.playing} onClick={b.play} style={`min-height: 44px; padding: 0 18px; border: 1px solid #262502; border-radius: 9999px; background: ${b.playBg}; color: #262502; font: 500 14px/20px 'Noto Sans KR', sans-serif; cursor: pointer;`}>{b.playLabel}</button>
            <button type="button" aria-expanded={b.scriptOpen} onClick={b.toggleScript} style="min-height: 44px; padding: 0 18px; border: 1px solid #262502; border-radius: 9999px; background: #fefcf3; color: #262502; font: 500 14px/20px 'Noto Sans KR', sans-serif; cursor: pointer;">{b.scriptLabel}</button>
          </div>
          </>}
          {b.scriptOpen && <>
          <div style="display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; border-radius: 4px; background: #eeefde;">
            {b.talk.map((l, i) => <Fragment key={i}>
            <div style="display: flex; flex-direction: column; gap: 4px;">
              <p style="margin: 0; font: 400 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;"><b style="margin-right: 8px; font-weight: 700;">{l.who}</b>{l.ko}</p>
              {v.en && <><p lang="en" style="margin: 0; color: #5a5956; font: 400 14px/22px 'Noto Sans KR', sans-serif; word-break: normal;">{l.en}</p></>}
            </div>
            </Fragment>)}
          </div>
          </>}

          {b.hasText && <>
          <div tabindex={b.tab} role="group" aria-label="지문" style={`position: ${b.pin}; top: 56px; z-index: 2; box-sizing: border-box; max-height: ${b.maxH}; overflow: ${b.flow}; padding: 14px 16px; border: 1px solid #9f9e99; background: #fefcf3;`}>
            {b.plain && <>
            {b.lines.map((ln, i) => <Fragment key={i}><p style={`margin: 0; min-height: 14px; text-indent: ${b.indent}; white-space: pre-wrap; font: 400 16px/29px 'Noto Serif KR', 'Nanum Myeongjo', serif;`}>{ln.parts.map((w, i) => <Fragment key={i}>{w.text && <><span>{w.text}</span></>}{w.gap && <><span role="img" aria-label="빈칸" style="display: inline-block; width: 92px; height: 20px; border-bottom: 1px solid #262502;"></span></>}</Fragment>)}</p></Fragment>)}
            </>}
            {b.notice && <Notice text={b.notice} />}
          </div>
          </>}
          {b.canGrow && <><button type="button" aria-expanded={v.tall} onClick={v.toggleTall} style="align-self: flex-end; min-height: 44px; margin-top: -14px; padding: 0 4px; border: 0; background: none; color: #4c4f2c; font: 500 14px/20px 'Noto Sans KR', sans-serif; text-decoration: underline; text-underline-offset: 4px; cursor: pointer;">{v.tallLabel}</button></>}

          {b.questions.map((q, i) => <Fragment key={q.no}>
          <div data-q={q.no} style={`display: grid; grid-template-columns: 30px minmax(0, 1fr); column-gap: 6px; margin-top: ${q.top};`}>
            <p style="position: relative; margin: 0; font: 700 17px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{q.no}{q.o && <><svg role="img" aria-label="맞음" viewBox="0 0 48 48" style={`position: absolute; top: -9px; left: ${q.markX}; width: 46px; height: 46px; pointer-events: none;`}><path d="M27 5C14 3 5 12 5 24C5 36 15 44 27 42C39 40 45 31 43 21C41 11 32 5 19 8" fill="none" stroke="#564661" stroke-width="2.4" stroke-linecap="round"></path></svg></>}{q.x && <><svg role="img" aria-label="틀림" viewBox="0 0 48 48" style={`position: absolute; top: -9px; left: ${q.markX}; width: 46px; height: 46px; pointer-events: none;`}><path d="M39 4C30 16 20 29 8 44" fill="none" stroke="#564661" stroke-width="2.8" stroke-linecap="round"></path></svg></>}{q.v && <><svg role="img" aria-label="부분 점수" viewBox="0 0 48 48" style={`position: absolute; top: -9px; left: ${q.markX}; width: 46px; height: 46px; pointer-events: none;`}><path d="M25 5C19 17 12 29 5 41C18 40 31 40 44 41C38 29 31 17 24 4" fill="none" stroke="#564661" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"></path></svg></>}</p>
            <div style="min-width: 0; display: flex; flex-direction: column; gap: 10px;">
              <p style="margin: 0; white-space: pre-wrap; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{q.head.map((w, i) => <Fragment key={i}>{w.text && <><span>{w.text}</span></>}{w.gap && <><span role="img" aria-label="빈칸" style="display: inline-block; width: 92px; height: 20px; border-bottom: 1px solid #262502;"></span></>}</Fragment>)}</p>

              {q.hasBox && <>
              <div style="padding: 10px 14px; border: 1px solid #9f9e99;">
                {q.box.map((ln, i) => <Fragment key={i}><p style={`margin: 0; min-height: 12px; white-space: pre-wrap; font: ${ln.font} 'Noto Serif KR', 'Nanum Myeongjo', serif;`}>{ln.parts.map((w, i) => <Fragment key={i}>{w.text && <><span>{w.text}</span></>}{w.input && <><input type="text" value={w.value} onInput={w.type} aria-label={w.label} autocomplete="off" spellcheck="false" style={`width: 112px; height: ${v.L.blankH}; box-sizing: border-box; margin: 0 4px; padding: 0 4px; border: 0; border-bottom: 1px solid #262502; border-radius: 0; background: transparent; color: #262502; font: 500 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif; text-align: center; text-decoration: ${w.deco};`} /></>}{w.fix && <><b style="margin-right: 4px; color: #564661; font-weight: 700;">{w.fix}</b></>}</Fragment>)}</p></Fragment>)}
              </div>
              </>}

              {q.isChoice && <>
              <div role="group" aria-label={q.groupLabel} style={`display: grid; grid-template-columns: ${q.choiceCols}; gap: 2px 8px; margin-left: -6px;`}>
                {q.choices.map((c, i) => <Fragment key={i}>
                <button type="button" aria-pressed={c.on} aria-label={c.label} onClick={c.pick} style={`position: relative; display: grid; grid-template-columns: 26px minmax(0, 1fr); align-content: center; box-sizing: border-box; min-height: ${v.L.choiceH}; padding: 3px 6px; border: 0; border-radius: 4px; background: transparent; color: #262502; font: 400 16px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif; text-align: left; cursor: ${v.cursor};`}><span style="position: relative;">{c.n}{c.on && <><svg aria-hidden="true" viewBox="0 0 32 32" style="position: absolute; top: -4px; left: -7px; width: 32px; height: 32px; pointer-events: none;"><path d="M5 15C8 18 10 21 12 26C15 17 20 9 28 3" fill="none" stroke="#262502" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"></path></svg></>}{c.key && <><svg aria-hidden="true" viewBox="0 0 32 32" style="position: absolute; top: -3px; left: -8px; width: 32px; height: 32px; pointer-events: none;"><path d="M18 3C9 2 3 8 3 16C3 24 10 29 18 28C26 27 30 21 29 14C28 7 22 3 13 5" fill="none" stroke="#564661" stroke-width="2.2" stroke-linecap="round"></path></svg></>}</span><span>{c.t}</span></button>
                </Fragment>)}
              </div>
              </>}

              {q.isMatch && <>
              <div style={`display: grid; grid-template-columns: ${v.L.matchCols}; gap: 4px 12px;`}>
                {q.pairs.map((m, i) => <Fragment key={i}>
                <div role="group" aria-label={m.label} style="display: flex; align-items: center;"><span aria-hidden="true" style="flex: none; width: 20px; font: 700 15px/24px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{m.no}</span>{m.opts.map((o, i) => <Fragment key={i}><button type="button" aria-pressed={o.on} aria-label={o.label} onClick={o.pick} style={`flex: none; display: grid; place-items: center; width: ${v.L.pairW}; height: 44px; padding: 0; border: 0; background: none; cursor: ${v.cursor};`}><span style={`display: grid; place-items: center; box-sizing: border-box; width: 22px; height: 32px; border: ${o.line}; border-radius: 50%; background: ${o.bg}; color: ${o.ink}; font: 500 14px/18px 'Noto Serif KR', 'Nanum Myeongjo', serif;`}>{o.t}</span></button></Fragment>)}</div>
                </Fragment>)}
              </div>
              </>}

              {q.isOrder && <>
              <div style="display: flex; flex-direction: column; gap: 4px; margin-left: -6px;">
                {q.lines.map((s, i) => <Fragment key={i}>
                <button type="button" aria-pressed={s.on} onClick={s.pick} style={`display: grid; grid-template-columns: 24px minmax(0, 1fr); padding: 5px 6px; border: 0; border-radius: 4px; background: ${s.bg}; color: #262502; font: 400 16px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif; text-align: left; cursor: ${v.cursor};`}><span>{s.n}</span><span>{s.t}</span></button>
                </Fragment>)}
              </div>
              <div style="display: flex; flex-wrap: wrap; align-items: center; gap: 0 16px; min-height: 44px;">
                <p style="margin: 0; font: 500 17px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif; white-space: pre;">{q.slots}</p>
                {q.canClear && <><button type="button" onClick={q.clear} style="min-height: 44px; padding: 0 4px; border: 0; background: none; color: #262502; font: 400 14px/20px 'Noto Sans KR', sans-serif; text-decoration: underline; text-underline-offset: 4px; cursor: pointer;">모두 지우기</button></>}
                {q.askOrder && <><p style="margin: 0; color: #5a5956; font: 400 14px/22px 'Noto Serif KR', 'Nanum Myeongjo', serif;">첫 문장부터 순서대로 선택하세요.</p></>}
              </div>
              </>}

              {q.isWrite && <>
              <textarea rows="4" value={q.text} onInput={q.type} aria-label={q.writeLabel} spellcheck="false" style={`display: block; width: 100%; height: ${q.writeH}; box-sizing: border-box; padding: 0 4px; border: 0; border-top: 1px solid #9f9e99; border-radius: 0; background: repeating-linear-gradient(to bottom, transparent 0, transparent 33px, #9f9e99 33px, #9f9e99 34px) local; color: #262502; font: 400 16px/34px 'Noto Serif KR', 'Nanum Myeongjo', serif; resize: none;`}></textarea>
              </>}

              {q.noteOpen && <>
              <div style="display: flex; flex-direction: column; gap: 8px; padding: 14px 16px 6px; border-radius: 4px; background: #eee6f0;">
                <p style="margin: 0; color: #564661; font: 700 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{q.key}</p>
                {q.isWrite && <>
                <p style="margin: 0; font: 400 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{q.model}</p>
                <p style="margin: 0; color: #564661; font: 700 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">내 답안에 아래 세 가지가 들어갔는지 확인해 보세요.</p>
                <ul style="display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0 0 0 18px; font: 400 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{q.rub.map((u, i) => <Fragment key={i}><li>{u.t}</li></Fragment>)}</ul>
                <div role="group" aria-label={q.selfLabel} style="display: flex; flex-wrap: wrap; gap: 8px;">{q.selfs.map((g, i) => <Fragment key={i}><button type="button" aria-pressed={g.on} onClick={g.pick} style={`min-height: 44px; padding: 0 14px; border: 1px solid #262502; border-radius: 9999px; background: ${g.bg}; color: ${g.ink}; font: 500 14px/20px 'Noto Sans KR', sans-serif; cursor: pointer;`}>{g.t}</button></Fragment>)}</div>
                </>}
                <p style="margin: 0; font: 400 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{q.ko}</p>
                {v.en && <><p lang="en" style="margin: 0; font: 400 14px/22px 'Noto Sans KR', sans-serif; word-break: normal;">{q.en}</p></>}
                <button type="button" aria-pressed={v.en} onClick={v.toggleEn} style="align-self: flex-start; min-height: 44px; padding: 0; border: 0; background: none; color: #564661; font: 500 14px/20px 'Noto Sans KR', sans-serif; text-decoration: underline; text-underline-offset: 4px; cursor: pointer;">{v.enLabel}</button>
              </div>
              </>}
              {q.noteShut && <><button type="button" onClick={q.openNote} style="align-self: flex-start; min-height: 44px; padding: 0; border: 0; background: none; color: #564661; font: 500 14px/20px 'Noto Sans KR', sans-serif; text-decoration: underline; text-underline-offset: 4px; cursor: pointer;">해설 보기</button></>}
            </div>
          </div>
          </Fragment>)}
        </section>
        </Fragment>)}
      </div>
      </Fragment>)}
    </div>

    {v.isPc && <>
    <footer style="display: flex; justify-content: space-between; align-items: center; min-height: 48px; margin-top: 26px; padding-right: 40px;">
      <button type="button" onClick={v.prev} style={`visibility: ${v.prevVis}; min-height: 44px; padding: 0 4px; border: 0; background: none; color: #262502; font: 500 15px/22px 'Noto Serif KR', 'Nanum Myeongjo', serif; cursor: pointer;`}>← 이전 쪽</button>
      <button type="button" onClick={v.next} style={`visibility: ${v.nextVis}; min-height: 44px; padding: 0 4px; border: 0; background: none; color: #262502; font: 600 15px/22px 'Noto Serif KR', 'Nanum Myeongjo', serif; cursor: pointer;`}>{v.nextLabel}</button>
    </footer>
    </>}
    {v.fold && <><svg aria-hidden="true" viewBox="0 0 44 44" style="position: absolute; right: -1px; bottom: -1px; width: 44px; height: 44px; pointer-events: none;"><path d="M44 0V44H0Z" fill="#fefcf3"></path><path d="M0.5 44L44 0.5C32 5 18 8 9 9C8 18 5 32 0.5 44Z" fill="#eeefde" stroke="#9f9e99" stroke-width="1" stroke-linejoin="round"></path></svg></>}
  </article>

  {v.aside && <>
  <aside style={`position: ${v.L.asidePos}; top: 92px; order: ${v.L.asideOrder}; flex: ${v.L.asideFlex}; min-width: 0; display: flex; flex-direction: column; gap: 20px;`}>
    {v.score.show && <>
    <section aria-label="채점 결과" style="box-sizing: border-box; display: flex; flex-direction: column; gap: 14px; padding: 20px 22px 22px; border-radius: 12px; background: #eee6f0;">
      <div style="display: flex; align-items: flex-end; gap: 12px;">
        <p style="position: relative; margin: 0; padding: 0 4px 16px; color: #564661; font: 700 68px/60px 'EB Garamond', serif; font-variant-numeric: lining-nums;">{v.score.total}<svg aria-hidden="true" viewBox="0 0 90 16" preserveAspectRatio="none" style="position: absolute; left: -4px; bottom: 0; width: calc(100% + 12px); height: 14px;"><path d="M2 5C28 3 58 2 88 3M6 13C32 10 60 9 86 10" fill="none" stroke="#564661" stroke-width="2.2" stroke-linecap="round" vector-effect="non-scaling-stroke"></path></svg></p>
        <p style="margin: 0 0 14px; font: 500 17px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">/ 100점</p>
      </div>
      <p style="margin: 0; font: 400 15px/25px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.score.text}</p>
      <dl style="display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 12px; margin: 0; padding-top: 12px; border-top: 1px solid #9f9e99; font: 400 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">
        <dt>듣기</dt><dd style="margin: 0;">{v.score.hear}</dd>
        <dt>읽기·쓰기</dt><dd style="margin: 0;">{v.score.read}</dd>
        <dt>쓰기 직접 채점</dt><dd style="margin: 0;">{v.score.self}</dd>
      </dl>
      {v.score.hasWrong && <>
      <div style="display: flex; flex-direction: column; gap: 8px;">
        <p style="margin: 0; font: 700 15px/24px 'Noto Serif KR', 'Nanum Myeongjo', serif;">다시 볼 문항</p>
        <div style="display: flex; flex-wrap: wrap; gap: 8px;">{v.score.wrong.map((w, i) => <Fragment key={i}><button type="button" onClick={w.go} aria-label={w.label} style="width: 44px; height: 44px; padding: 0; border: 1px solid #564661; border-radius: 9999px; background: #fefcf3; color: #262502; font: 700 15px/20px 'Noto Serif KR', 'Nanum Myeongjo', serif; cursor: pointer;">{w.no}</button></Fragment>)}</div>
      </div>
      </>}
      <button type="button" onClick={v.again} style="align-self: flex-start; min-height: 44px; padding: 0 18px; border: 1px solid #262502; border-radius: 9999px; background: #fefcf3; color: #262502; font: 500 14px/20px 'Noto Sans KR', sans-serif; cursor: pointer;">처음부터 다시 풀기</button>
    </section>
    </>}

    {v.card.show && <>
    <div style={`position: ${v.card.pos}; inset: ${v.card.inset}; z-index: 20; display: flex; align-items: flex-end; background: ${v.card.veil};`}>
      <section aria-label="답안지" style={`width: 100%; max-width: 560px; margin: 0 auto; box-sizing: border-box; display: flex; flex-direction: column; gap: 12px; padding: 14px 16px 16px; max-height: ${v.card.maxH}; overflow-y: ${v.card.flow}; border: 1px solid #9f9e99; border-radius: ${v.card.radius}; background: #fefcf3;`}>
        <header style={`display: flex; align-items: center; gap: 12px; min-height: ${v.card.headH};`}>
          <h2 style="margin: 0; font: 700 18px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif; letter-spacing: 0.1em;">답안지</h2>
          <p style="margin: 0 0 0 auto; color: #5a5956; font: 400 14px/20px 'Noto Sans KR', sans-serif;">{v.card.count}</p>
          {v.isPhone && <><button type="button" onClick={v.closeCard} aria-label="답안지 접기" style="display: grid; place-items: center; width: 44px; height: 44px; margin-right: -10px; padding: 0; border: 0; background: none; color: #262502; cursor: pointer;"><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"></path></svg></button></>}
        </header>
        <p style="display: flex; gap: 14px; margin: 0; border-bottom: 1px solid #262502; font: 400 14px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;"><span>이름</span><span style="font-weight: 600;">{v.who}</span></p>
        <div style="display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0 14px;">
          {v.card.cols.map((k, i) => <Fragment key={i}>
          <div style="min-width: 0; display: flex; flex-direction: column;">
            {k.rows.map((r, i) => <Fragment key={i}>
            <div style="min-width: 0;">
              {r.band && <><p style="margin: 0; padding: 0 8px; background: #bec79e; font: 600 13px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{r.band}</p></>}
              {r.pc && <>
              <div style={`display: flex; align-items: center; height: 36px; box-sizing: border-box; border-bottom: 1px solid #eeefde; background: ${r.bg};`}>
                <button type="button" onClick={r.go} aria-label={r.goLabel} style="position: relative; flex: none; width: 24px; height: 35px; padding: 0; border: 0; background: none; color: #262502; font: 700 13px/18px 'Noto Serif KR', 'Nanum Myeongjo', serif; cursor: pointer;">{r.no}{r.mark && <><svg aria-hidden="true" viewBox="0 0 48 48" style="position: absolute; top: 4px; left: -2px; width: 28px; height: 28px; pointer-events: none;"><path d={r.mark} fill="none" stroke="#564661" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"></path></svg></>}</button>
                {r.bubbles.map((o, i) => <Fragment key={i}><button type="button" aria-pressed={o.on} aria-label={o.label} onClick={o.pick} style={`flex: none; display: grid; place-items: center; width: 21px; height: 35px; padding: 0; border: 0; background: none; cursor: ${v.cursor};`}><span style={`display: grid; place-items: center; box-sizing: border-box; width: 15px; height: 25px; border: ${o.line}; border-radius: 48% 52% 50% 50%; background: ${o.bg}; color: ${o.ink}; font: 500 11px/12px 'Noto Serif KR', 'Nanum Myeongjo', serif;`}>{o.n}</span></button></Fragment>)}
                {r.isText && <><span style="flex: 1 1 0; min-width: 0; height: 22px; margin-right: 6px; overflow: hidden; border-bottom: 1px solid #9f9e99; font: 500 12px/21px 'Noto Serif KR', 'Nanum Myeongjo', serif; text-overflow: ellipsis; white-space: nowrap;">{r.text}</span></>}
                <span aria-hidden="true" style="flex: none; display: block; width: 8px; height: 4px; margin-left: auto; background: #262502;"></span>
              </div>
              </>}
              {r.phone && <>
              <button type="button" onClick={r.go} aria-label={r.goLabel} style={`display: flex; align-items: center; gap: 7px; width: 100%; height: 44px; box-sizing: border-box; padding: 0 0 0 2px; border: 0; border-bottom: 1px solid #eeefde; background: ${r.bg}; color: #262502; text-align: left; cursor: pointer;`}>
                <span style="position: relative; flex: none; width: 24px; font: 700 14px/20px 'Noto Serif KR', 'Nanum Myeongjo', serif; text-align: center;">{r.no}{r.mark && <><svg aria-hidden="true" viewBox="0 0 48 48" style="position: absolute; top: -5px; left: -3px; width: 30px; height: 30px; pointer-events: none;"><path d={r.mark} fill="none" stroke="#564661" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"></path></svg></>}</span>
                {r.bubbles.map((o, i) => <Fragment key={i}><span aria-hidden="true" style={`flex: none; display: grid; place-items: center; box-sizing: border-box; width: 18px; height: 29px; border: ${o.line}; border-radius: 48% 52% 50% 50%; background: ${o.bg}; color: ${o.ink}; font: 500 12px/14px 'Noto Serif KR', 'Nanum Myeongjo', serif;`}>{o.n}</span></Fragment>)}
                {r.isText && <><span style="flex: 1 1 0; min-width: 0; height: 24px; margin-right: 6px; overflow: hidden; border-bottom: 1px solid #9f9e99; font: 500 13px/23px 'Noto Serif KR', 'Nanum Myeongjo', serif; text-overflow: ellipsis; white-space: nowrap;">{r.text}</span></>}
                <span aria-hidden="true" style="flex: none; display: block; width: 8px; height: 4px; margin-left: auto; background: #262502;"></span>
              </button>
              </>}
            </div>
            </Fragment>)}
          </div>
          </Fragment>)}
        </div>
        {v.isExam && <><button type="button" onClick={v.ask} style="min-height: 48px; padding: 0 20px; border: 0; border-radius: 9999px; background: #4c4f2c; color: #fefcf3; font: 500 16px/22px 'Noto Sans KR', sans-serif; cursor: pointer;">답안지 제출</button></>}
      </section>
    </div>
    </>}
    {v.score.show && <><button type="button" onClick={v.finish} style="width: 100%; min-height: 52px; padding: 0 20px; border: 0; border-radius: 9999px; background: #4c4f2c; color: #fefcf3; font: 500 16px/22px 'Noto Sans KR', sans-serif; cursor: pointer;">마치기</button></>}
  </aside>
  </>}
</main>

{v.isPhone && <>
<div style="position: sticky; bottom: 0; z-index: 9; border-top: 1px solid #9f9e99; background: #fefcf3;">
  <div aria-hidden="true" style="display: flex; justify-content: center; align-items: center; gap: 12px; height: 42px; box-sizing: border-box; padding: 0 12px; overflow: hidden; border-bottom: 1px solid #eeefde;">
    {v.strip.map((r, i) => <Fragment key={i}>
    <span style={`flex: ${r.flex}; min-width: 0; display: flex; align-items: center; gap: 4px;`}><b style="flex: none; margin-right: 2px; font: 700 13px/18px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{r.no}</b>{r.bubbles.map((o, i) => <Fragment key={i}><span style={`flex: none; display: grid; place-items: center; box-sizing: border-box; width: 14px; height: 23px; border: ${o.line}; border-radius: 48% 52% 50% 50%; background: ${o.bg}; color: ${o.ink}; font: 500 11px/12px 'Noto Serif KR', 'Nanum Myeongjo', serif;`}>{o.n}</span></Fragment>)}{r.isText && <><span style="flex: 0 1 auto; min-width: 44px; max-width: 128px; height: 22px; overflow: hidden; border-bottom: 1px solid #9f9e99; font: 500 12px/21px 'Noto Serif KR', 'Nanum Myeongjo', serif; text-overflow: ellipsis; white-space: nowrap;">{r.text}</span></>}</span>
    </Fragment>)}
  </div>
  <div style="display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 8px; padding: 8px 12px 10px;">
    <button type="button" onClick={v.prev} style={`justify-self: start; visibility: ${v.prevVis}; min-height: 44px; padding: 0 8px; border: 0; background: none; color: #262502; font: 500 15px/22px 'Noto Sans KR', sans-serif; cursor: pointer;`}>← 이전 쪽</button>
    <button type="button" onClick={v.openCard} style="min-height: 44px; padding: 0 18px; border: 1px solid #262502; border-radius: 9999px; background: #fefcf3; color: #262502; font: 500 15px/22px 'Noto Sans KR', sans-serif; cursor: pointer;">답안지 {v.card.count}</button>
    <button type="button" onClick={v.next} style={`justify-self: end; visibility: ${v.nextVis}; min-height: 44px; padding: 0 8px; border: 0; background: none; color: #262502; font: 500 15px/22px 'Noto Sans KR', sans-serif; cursor: pointer;`}>{v.nextLabel}</button>
  </div>
</div>
</>}

{v.asking && <>
<div style={`position: fixed; inset: 0; z-index: 30; display: flex; align-items: ${v.L.askAlign}; justify-content: center; box-sizing: border-box; padding: ${v.L.askPad}; background: rgba(38, 37, 2, 0.5);`}>
  <section role="dialog" aria-modal="true" aria-labelledby="ask-title" style="width: 100%; max-width: 460px; box-sizing: border-box; display: flex; flex-direction: column; gap: 16px; padding: 28px 28px 24px; border-radius: 12px; background: #fefcf3;">
    <h2 id="ask-title" style="margin: 0; font: 600 22px/32px 'Noto Serif KR', 'Nanum Myeongjo', serif;">답안지를 제출할까요?</h2>
    <p style="margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">{v.askText}</p>
    {v.hasMissing && <>
    <div style="display: flex; flex-wrap: wrap; gap: 8px;">{v.missing.map((w, i) => <Fragment key={i}><button type="button" onClick={w.go} aria-label={w.label} style="min-width: 44px; height: 44px; padding: 0 12px; border: 1px solid #262502; border-radius: 9999px; background: #eeefde; color: #262502; font: 700 15px/20px 'Noto Serif KR', 'Nanum Myeongjo', serif; cursor: pointer;">{w.no}</button></Fragment>)}</div>
    </>}
    <p style="margin: 0; color: #5a5956; font: 400 15px/26px 'Noto Serif KR', 'Nanum Myeongjo', serif;">시간이 {v.timeWords} 남았어요. 제출한 뒤에는 답을 고칠 수 없어요.</p>
    <div style="display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 10px; margin-top: 4px;">
      <button type="button" onClick={v.unask} style="min-height: 48px; padding: 0 22px; border: 1px solid #262502; border-radius: 9999px; background: #fefcf3; color: #262502; font: 500 15px/22px 'Noto Sans KR', sans-serif; cursor: pointer;">계속 풀기</button>
      <button type="button" onClick={v.submit} style="min-height: 48px; padding: 0 24px; border: 0; border-radius: 9999px; background: #4c4f2c; color: #fefcf3; font: 500 15px/22px 'Noto Sans KR', sans-serif; cursor: pointer;">답안지 제출</button>
    </div>
  </section>
</div>
</>}
</>}
</div>
);
