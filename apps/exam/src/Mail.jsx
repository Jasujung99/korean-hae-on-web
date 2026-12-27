import { Component } from 'preact';

// 동의 문구를 고치면 버전도 올린다(server/subscribe.js의 VERSIONS, README의 '동의 문구').
const VERSION = 'v1', EXAM = 'jcj-2';
const NEAR = { 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.co': 'gmail.com', 'naver.con': 'naver.com', 'naver.co': 'naver.com', 'hanmial.net': 'hanmail.net', 'yahoo.con': 'yahoo.com', 'hotmial.com': 'hotmail.com', 'outlok.com': 'outlook.com' };
const WRONG = '이메일 주소를 확인해 주세요.';
const FAILED = { email: WRONG, request: '화면을 새로 고친 뒤 다시 신청해 주세요.' };
const BLANK = { mail: '', mail2: '', ok1: false, ok2: false, tried: false, sendErr: '', busy: false, done: false };

// 마치는 화면의 뉴스레터 신청. 주소는 /api/subscribe로만 보내고 활동 기록(log.js)에는 남기지 않는다.
export class Mail extends Component {
  state = { ...BLANK, more: false };
  focus = (el) => { if (el) el.focus({ preventScroll: true }); };
  send = async (e) => {
    e.preventDefault();
    const { mail, mail2, ok1, ok2, busy } = this.state, a = mail.trim();
    if (busy) return;
    if (!isMail(a) || a.toLowerCase() !== mail2.trim().toLowerCase() || !ok1 || !ok2) { this.setState({ tried: true, sendErr: '' }); return; }
    this.setState({ busy: true, sendErr: '' });
    let error = 'unavailable';
    try {
      const res = await fetch('/api/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: a, exam: EXAM, version: VERSION, privacy: ok1, marketing: ok2 }) });
      const body = await res.json();
      error = res.ok && body.ok ? '' : body.error;
    } catch { /* 연결이 끊긴 경우 */ }
    this.setState(error === '' ? { busy: false, done: true } : { busy: false, sendErr: FAILED[error] ?? '지금은 신청하지 못했어요. 잠시 뒤에 다시 신청해 주세요.' });
  };
  render({ L }) {
    const { mail, mail2, ok1, ok2, tried, more, sendErr, busy, done } = this.state;
    const a = mail.trim(), b = mail2.trim(), at = a.lastIndexOf('@'), better = NEAR[a.slice(at + 1).toLowerCase()];
    const mailErr = tried && !isMail(a) ? WRONG : '';
    const differ = b !== '' && a.toLowerCase() !== b.toLowerCase() && (tried || b.length >= a.length);
    const mail2Err = differ ? '두 이메일 주소가 달라요. 다시 확인해 주세요.' : tried && b === '' ? '이메일 주소를 한 번 더 입력해 주세요.' : '';
    const v = {
      L, mail, mail2, ok1, ok2, mailErr, mail2Err, sendErr, busy, mailTo: a, mailForm: !done, mailDone: done, focus: this.focus, sendMail: this.send,
      okErr: tried && !(ok1 && ok2) ? '두 가지 모두 동의해야 신청할 수 있어요.' : '',
      mailFix: at > 0 && better ? a.slice(0, at + 1) + better : '', mailBad: !!mailErr, mail2Bad: !!mail2Err, mailLine: mailErr ? '#564661' : '#9f9e99', mail2Line: mail2Err ? '#564661' : '#9f9e99',
      typeMail: (e) => this.setState({ mail: e.target.value }), typeMail2: (e) => this.setState({ mail2: e.target.value }),
      fixMail: () => this.setState({ mail: v.mailFix }), toggleOk1: () => this.setState({ ok1: !ok1 }), toggleOk2: () => this.setState({ ok2: !ok2 }),
      mailMore: more, mailMoreLabel: more ? '자세한 내용 접기' : '자세한 내용 보기', toggleMailMore: () => this.setState({ more: !more }),
      resetMail: () => this.setState(BLANK)
    };
    return (
  <section aria-labelledby="mail-title" style={`order: 3; flex: 1 1 100%; min-width: 0; box-sizing: border-box; display: flex; flex-wrap: wrap; align-items: flex-start; gap: ${v.L.mailGap}; padding: ${v.L.mailPad}; border: 1px solid #b6b4b2; border-radius: 12px;`}>
    <div style="flex: 1 1 320px; min-width: 0; display: flex; flex-direction: column; gap: 12px;">
      <h2 id="mail-title" style="margin: 0; font: 600 20px/30px 'Noto Serif KR', 'Nanum Myeongjo', serif;">새 소식을 이메일로 받아 보세요.</h2>
      <p style="margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">새 시험과 학습 자료가 나오면 알려 드려요. 해움한국어의 오프라인 활동 소식도 함께 보내요.</p>
      <p lang="en" style="margin: 0; font: 400 17px/26px 'EB Garamond', serif;">Get an email when a new test or learning material comes out. We also share news about HAEUM Korean’s in-person activities.</p>
      <p style="margin: 0; color: #5a5956; font: 400 14px/24px 'Noto Serif KR', 'Nanum Myeongjo', serif;">메일 아래 링크로 언제든지 수신을 거부할 수 있어요. <span lang="en" style="font: 400 15px/24px 'EB Garamond', serif;">Unsubscribe anytime.</span></p>
    </div>
    {v.mailForm && <>
    <form aria-labelledby="mail-title" onSubmit={v.sendMail} noValidate style="flex: 1 1 400px; min-width: 0; display: flex; flex-direction: column; gap: 14px; margin: 0;">
        <div style="display: flex; flex-direction: column; gap: 6px;">
          <label for="mail-1" style="font: 500 15px/22px 'Noto Serif KR', 'Nanum Myeongjo', serif;">이메일 주소 <span lang="en" style="color: #5a5956; font: 400 15px/22px 'EB Garamond', serif;">Email</span></label>
          <input id="mail-1" type="text" inputmode="email" maxlength="200" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="name@example.com" value={v.mail} onInput={v.typeMail} aria-invalid={v.mailBad} aria-describedby="mail-1-note" style={`box-sizing: border-box; width: 100%; height: 48px; padding: 0 14px; border: 1px solid ${v.mailLine}; border-radius: 4px; background: #fefcf3; color: #262502; font: 400 16px/24px 'Noto Sans KR', sans-serif;`} />
          <div id="mail-1-note" role="status">{v.mailFix && <><p style="margin: 0; color: #564661; font: 500 14px/22px 'Noto Sans KR', sans-serif;">혹시 {v.mailFix} 인가요? <button type="button" onClick={v.fixMail} style="min-height: 44px; padding: 0 2px; border: 0; background: none; color: #564661; font: 500 14px/22px 'Noto Sans KR', sans-serif; text-decoration: underline; text-underline-offset: 4px; cursor: pointer;">이 주소로 바꾸기</button></p></>}{v.mailErr && <><p style="margin: 0; color: #564661; font: 500 14px/22px 'Noto Sans KR', sans-serif; margin-top: 6px;">{v.mailErr}</p></>}</div>
        </div>
        <div style="display: flex; flex-direction: column; gap: 6px;">
          <label for="mail-2" style="font: 500 15px/22px 'Noto Serif KR', 'Nanum Myeongjo', serif;">이메일 주소 다시 입력 <span lang="en" style="color: #5a5956; font: 400 15px/22px 'EB Garamond', serif;">Confirm email</span></label>
          <input id="mail-2" type="text" inputmode="email" maxlength="200" autocomplete="email" autocapitalize="none" spellcheck="false" placeholder="name@example.com" value={v.mail2} onInput={v.typeMail2} aria-invalid={v.mail2Bad} aria-describedby="mail-2-note" style={`box-sizing: border-box; width: 100%; height: 48px; padding: 0 14px; border: 1px solid ${v.mail2Line}; border-radius: 4px; background: #fefcf3; color: #262502; font: 400 16px/24px 'Noto Sans KR', sans-serif;`} />
          <div id="mail-2-note" role="status">{v.mail2Err && <><p style="margin: 0; color: #564661; font: 500 14px/22px 'Noto Sans KR', sans-serif; margin-top: 6px;">{v.mail2Err}</p></>}</div>
        </div>
        <div style="display: flex; flex-direction: column; gap: 6px;">
          <label style="display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; padding: 4px 0; cursor: pointer;"><input type="checkbox" checked={v.ok1} onChange={v.toggleOk1} style="width: 22px; height: 22px; margin: 2px 0 0; accent-color: #4c4f2c;" /><span style="display: flex; flex-direction: column; gap: 2px;"><span style="font: 400 15px/24px 'Noto Serif KR', 'Nanum Myeongjo', serif;">만 14세 이상이고, 이메일 주소 수집과 이용에 동의해요. (필수)</span><span lang="en" style="color: #5a5956; font: 400 15px/21px 'EB Garamond', serif;">I am 14 or older and agree to the collection and use of my email address. (Required)</span></span></label>
          <label style="display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; padding: 4px 0; cursor: pointer;"><input type="checkbox" checked={v.ok2} onChange={v.toggleOk2} style="width: 22px; height: 22px; margin: 2px 0 0; accent-color: #4c4f2c;" /><span style="display: flex; flex-direction: column; gap: 2px;"><span style="font: 400 15px/24px 'Noto Serif KR', 'Nanum Myeongjo', serif;">뉴스레터와 홍보 소식을 받는 데 동의해요. (필수)</span><span lang="en" style="color: #5a5956; font: 400 15px/21px 'EB Garamond', serif;">I agree to receive the newsletter and promotional news. (Required)</span></span></label>
          <button type="button" aria-expanded={v.mailMore} onClick={v.toggleMailMore} style="align-self: flex-start; min-height: 44px; padding: 0 2px; border: 0; background: none; color: #564661; font: 500 14px/22px 'Noto Sans KR', sans-serif; text-decoration: underline; text-underline-offset: 4px; cursor: pointer;">{v.mailMoreLabel}</button>
          {v.mailMore && <><dl style="display: grid; grid-template-columns: 84px minmax(0, 1fr); gap: 4px 12px; margin: 0; padding: 14px 16px; border-radius: 4px; background: #eeefde; font: 400 14px/24px 'Noto Serif KR', 'Nanum Myeongjo', serif;"><dt style="color: #5a5956;">수집 항목</dt><dd style="margin: 0;">이메일 주소, 동의한 시각, 신청한 곳</dd><dt style="color: #5a5956;">이용 목적</dt><dd style="margin: 0;">뉴스레터 발송과 신청 확인</dd><dt style="color: #5a5956;">보관 기간</dt><dd style="margin: 0;">수신을 거부할 때까지</dd><dt style="color: #5a5956;">이용 서비스</dt><dd style="margin: 0;">Notion(보관), Hostinger Reach(발송)</dd></dl></>}
          {v.okErr && <><p role="status" style="margin: 0; color: #564661; font: 500 14px/22px 'Noto Sans KR', sans-serif;">{v.okErr}</p></>}
        </div>
        {v.sendErr && <p role="alert" style="margin: 0; color: #564661; font: 500 14px/22px 'Noto Sans KR', sans-serif;">{v.sendErr}</p>}
        <button type="submit" disabled={v.busy} style={`align-self: ${v.L.supportSelf}; display: inline-flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px; min-height: 64px; padding: 8px 32px; border: 0; border-radius: 9999px; background: #4c4f2c; color: #fefcf3; font: 500 16px/22px 'Noto Sans KR', sans-serif; cursor: pointer;`}><span>{v.busy ? '신청하는 중이에요' : '뉴스레터 신청하기'}</span><span lang="en" style="font: 400 14px/20px 'Noto Sans KR', sans-serif;">Subscribe</span></button>
    </form>
    </>}
    {v.mailDone && <>
    <div role="status" tabindex="-1" ref={v.focus} style="outline: none; flex: 1 1 400px; min-width: 0; box-sizing: border-box; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 22px 24px; border-radius: 12px; background: #eeefde;">
      <p style="margin: 0; font: 600 18px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">해온한국어 소식 받기에 동의하셨어요.</p>
      <p style="margin: 0; font: 500 16px/24px 'Noto Sans KR', sans-serif; overflow-wrap: anywhere;">{v.mailTo}</p>
      <p style="margin: 0; font: 400 16px/28px 'Noto Serif KR', 'Nanum Myeongjo', serif;">곧 소식 전달할게요.</p>
      <p lang="en" style="margin: 0; font: 400 17px/26px 'EB Garamond', serif;">You’ve agreed to receive news from HAEON Korean. We’ll be in touch soon.</p>
      <button type="button" onClick={v.resetMail} style="min-height: 44px; padding: 0 2px; border: 0; background: none; color: #564661; font: 500 14px/22px 'Noto Sans KR', sans-serif; text-decoration: underline; text-underline-offset: 4px; cursor: pointer;">다른 주소로 다시 신청하기</button>
    </div>
    </>}
  </section>
    );
  }
}
const isMail = (x) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x);
