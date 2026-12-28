import { Component } from 'preact';
import { typed } from './answers.js';
import { arrival, log } from './log.js';
import { BLANK } from './Mail.jsx';
import { castAt, timeline } from './timeline.js';
import { Track } from './track.js';
import { View } from './View.jsx';

const LIMIT = 3600;
const KOFI = 'https://ko-fi.com/haeonkorean';
const FRESH = { t: 0, ans: {}, at: 0, self: {}, open: {}, script: {}, card: false, ask: false, tall: false, late: false };
const toTop = () => { document.scrollingElement.scrollTop = 0; };

// 문제·정답·음성은 저장소에 없다. exam.json과 audio/는 배포할 때만 들어간다(README 참고).
export class Exam extends Component {
  T = this.props.sets;
  state = { ...FRESH, form: BLANK, mode: 'cover', who: '', en: false, sound: false, heard: false, audio: 'loading', size: sizeOf(document.documentElement.clientWidth) };
  track = new Track('/audio/track.m4a', timeline(this.T, this.props.intro), () => this.forceUpdate());

  componentDidMount() {
    this.loadAudio();
    this.check = new Audio('/audio/check.m4a');
    this.check.onended = () => this.setState({ sound: false });
    this.clock = setInterval(this.tick, 250);
    document.addEventListener('visibilitychange', this.tick);
    window.addEventListener('beforeunload', this.guard);
    window.addEventListener('pagehide', this.leave);
    log('visit', arrival());
  }
  componentDidUpdate(_, was) {
    const { mode } = this.state;
    if (mode === 'exam' && !this.seen.has(this.here)) { this.seen.add(this.here); log('page', { no: this.here }); }
    if (mode !== was.mode && (mode === 'result' || mode === 'end')) log(mode === 'end' ? 'end' : 'review');
  }
  componentWillUnmount() {
    clearInterval(this.clock); this.watch?.disconnect(); this.track.stop(); this.check.pause();
    document.removeEventListener('visibilitychange', this.tick);
    window.removeEventListener('beforeunload', this.guard);
    window.removeEventListener('pagehide', this.leave);
  }
  setForm = (x) => this.setState((s) => ({ form: { ...s.form, ...x } }));
  render() { return <View v={this.view()} />; }

  loadAudio() {
    this.setState({ audio: 'loading' });
    this.track.load().then(() => this.setState({ audio: 'ready' }), () => this.setState({ audio: 'failed' }));
  }
  // 남은 시간은 실제 시각으로 잰다. 화면이 꺼져 있던 동안도 흐른다.
  tick = () => {
    if (this.state.mode !== 'exam') return;
    const t = Math.min(LIMIT, Math.floor((Date.now() - this.startedAt) / 1000));
    if (t >= LIMIT) this.finish(true);
    else if (t !== this.state.t) this.setState({ t });
  };
  guard = (e) => { if (this.state.mode === 'exam') e.preventDefault(); };
  // 답은 제출할 때만 활동 기록(log.js)에 남긴다. 표지에 적은 이름은 보내지 않는다.
  get all() { return this.T.flatMap((s) => s.q).sort((a, b) => a.no - b.no); }
  leave = () => { const { mode, t, ans } = this.state; if (mode === 'exam') log('leave', { no: this.here, t, done: this.all.filter((q) => this.isDone(q, ans[q.no])).length }); };
  record(late) {
    const { ans, t, who } = this.state, all = this.all, right = all.map((q) => this.isRight(q, ans[q.no]));
    log('submit', {
      late: late ? 1 : 0, t: late ? LIMIT : t, score: right.filter((x) => x === true).length * 4,
      picks: all.map((q) => (q.f === 'choice' ? ans[q.no] ?? 0 : this.isDone(q, ans[q.no]) ? 1 : 0)).join(''),
      right: right.map((x) => (x === null ? '-' : x ? 1 : 0)).join(''),
      wrote: typed(all, ans, who)
    });
  }
  toggleSound = () => {
    if (this.state.sound) { this.check.pause(); this.setState({ sound: false }); return; }
    this.check.currentTime = 0;
    this.check.play().then(() => this.setState({ sound: true, heard: true }), () => this.setState({ sound: false }));
  };
  start = () => {
    if (this.state.audio === 'failed') { this.loadAudio(); return; }
    this.check.pause();
    // 소리는 버튼을 누른 그 순간에 틀어야 휴대폰이 막지 않는다
    this.track.begin();
    this.startedAt = Date.now();
    this.seen = new Set();
    log('start');
    this.setState({ ...FRESH, mode: 'exam', sound: false });
    toTop();
  };
  finish(late) {
    this.track.stop();
    this.record(late);
    this.setState({ mode: 'report', at: 0, open: {}, card: false, ask: false, late, ...(late ? { t: LIMIT } : {}) });
    toTop();
  }
  // 채점 결과(report) → 정답과 해설(result) → 마치는 화면(end). 해설 듣기는 화면을 떠날 때 멈춘다.
  show = (mode, at = 0) => { this.track.stop(); this.setState({ mode, at, card: false }); toTop(); };
  again = () => { this.track.stop(); this.setState({ ...FRESH, mode: 'cover' }); toTop(); };

  // 화면 너비를 보고 PC 두 단 / 한 단 / 휴대폰 한 장으로 바꾼다
  setRoot = (el) => {
    if (!el || el === this.root) return;
    this.root = el; this.watch?.disconnect();
    this.watch = new ResizeObserver(() => { const size = sizeOf(el.offsetWidth); if (size !== this.state.size) this.setState({ size }); });
    this.watch.observe(el);
  };
  toTop() { toTop(); }
  seek(no) {
    setTimeout(() => {
      const el = this.root?.querySelector('[data-q="' + no + '"]');
      if (el) document.scrollingElement.scrollTop += el.getBoundingClientRect().top - 120;
    }, 80);
  }

  same(a, b) { const f = (x) => String(x ?? '').replace(/[\s.,"']/g, ''); return f(a) !== '' && f(a) === f(b); }
  hit(q, k, v) { return [q.a[k], ...((q.ok && q.ok[k]) || [])].some((x) => this.same(x, v)); }
  isRight(q, v) {
    if (q.f === 'write') return null;
    if (q.f === 'choice') return v === q.a;
    if (q.f === 'short') return q.a.every((_, k) => this.hit(q, k, v && v[k]));
    return q.a.every((x, k) => !!v && v[k] === x);
  }
  isDone(q, v) {
    if (q.f === 'choice') return !!v;
    if (q.f === 'write') return !!v && v.trim() !== '';
    return q.a.every((_, k) => !!v && String(v[k] ?? '').trim() !== '');
  }

  view() {
    const st = this.state, T = this.T;
    const { mode, t } = st, phone = st.size === 'phone', two = st.size === 'wide';
    const isCover = mode === 'cover', isReport = mode === 'report', isEnd = mode === 'end', isExam = mode === 'exam';
    const graded = mode === 'result' || isReport || isEnd, isPaper = isExam || mode === 'result';
    const left = Math.max(0, 3600 - t), en = !!st.en;
    const who = st.who;
    const ans = st.ans;
    const put = (no, v) => { if (!graded) this.setState((s) => ({ ans: { ...s.ans, [no]: v } })); };
    const ALL = T.flatMap((s) => s.q), Q = Object.fromEntries(ALL.map((q) => [q.no, q]));

    // 장 나누기: PC는 두 단, 휴대폰은 묶음 하나가 한 장
    const PC = [
      [[[0], [1]], [[2]]], [[[3]], [[4]]], [[[5]], [[6]]], [[[7]], [[8], [9]]], [[[10]], [[11]]],
      [[[12, 'text']], [[12, 19, 20, 21]]], [[[13, 'text', 22]], [[13, 23, 24, 25]]]
    ];
    const pages = phone ? T.map((s, i) => [[[i]]]) : PC;
    const nosOf = ([i, ...o]) => (o.length ? o.filter((x) => x !== 'text') : T[i].q.map((q) => q.no));
    const pageNos = pages.map((cols) => cols.flatMap((c) => c.flatMap(nosOf)));
    const pageOf = (no) => Math.max(0, pageNos.findIndex((a) => a.includes(no)));
    const selfMarks = st.self;
    const markOf = (q) => {
      if (!graded) return '';
      if (q.f !== 'write') return this.isRight(q, ans[q.no]) ? 'o' : 'x';
      const g = selfMarks[q.no]; return g === 4 ? 'o' : g === 2 ? 'v' : g === 0 ? 'x' : '';
    };
    const wrongNos = graded ? ALL.filter((q) => q.f !== 'write' && !this.isRight(q, ans[q.no])).map((q) => q.no) : [];

    const c = castAt(this.track.steps, this.track.time), castNo = c.i < 0 ? 0 : T[c.i].q[0].no;
    const auto = graded ? pageOf(wrongNos[0] ?? 1) : pageOf(castNo || 8);
    const at = st.at, page = at ? pageOf(at) : auto;
    const flip = (n) => { this.setState({ at: c.i >= 0 && isExam && n === auto ? 0 : pageNos[n][0] }); toTop(); };
    const go = (no) => { this.setState((s) => ({ ...(graded ? { mode: 'result' } : {}), at: no, card: false, ask: false, open: { ...s.open, [no]: true } })); this.seek(no); };
    const last = page === pages.length - 1;
    this.here = pageNos[page][0];

    const range = (s) => (s.q.length > 1 ? s.q[0].no + '~' + s.q[s.q.length - 1].no : String(s.q[0].no));
    const castName = c.i < 0 ? '' : c.k > 0 ? '8번' : range(T[c.i]) + '번';
    const warn = [600, 300, 60].find((x) => left <= x && left > x - 60);
    // 전화가 오거나 이어폰이 빠지면 기기가 소리를 멈춘다. 그때만 이어서 듣는 버튼을 보인다.
    const stopped = isExam && c.i >= 0 && this.track.stopped;
    const cast = {
      show: isExam && (c.i >= 0 || page <= pageOf(8) || !!warn), line: c.i >= 0,
      text: stopped ? '듣기가 멈췄어요.' : warn ? '종료 ' + warn / 60 + '분 전이에요. ' + (warn > 60 ? '답안지를 확인해 주세요.' : '곧 자동으로 제출돼요.') : c.i < 0 ? '듣기가 끝났어요. 다음 쪽으로 넘어가세요.' : c.kind === 'intro' ? '잠시 후 듣기 시험을 시작해요.' : c.kind === 'read' ? castName + ' 문제를 먼저 읽어 보세요.' : c.kind === 'mark' ? castName + ' 문제에 답하세요.' : castName + ' 듣기 · ' + (c.n === 1 ? '첫 번째' : '두 번째'),
      pct: c.i < 0 ? '100%' : Math.round(c.pct * 100) + '%',
      stopped, resume: () => this.track.resume(), away: !stopped && c.i >= 0 && pageOf(castNo) !== page
    };

    // 답안지에 칠한 칸
    const oval = (on, key) => ({ on, line: key ? '2px solid #564661' : on ? '1px solid #262502' : '1px solid #a69e6e', bg: on ? '#262502' : 'transparent', ink: on ? '#262502' : key ? '#564661' : '#5a5956' });
    const RING = 'M27 5C14 3 5 12 5 24C5 36 15 44 27 42C39 40 45 31 43 21C41 11 32 5 19 8', SLASH = 'M39 4C30 16 20 29 8 44', TRI = 'M25 5C19 17 12 29 5 41C18 40 31 40 44 41C38 29 31 17 24 4';
    const written = (q, v) => (!v ? '' : q.f === 'short' ? v.filter(Boolean).join(', ') : q.f === 'match' ? v.map((x) => x || '·').join(' ') : q.f === 'order' ? v.join('-') : q.f === 'write' && v.trim() ? '작성함' : '');
    const row = (no) => {
      const q = Q[no], v = ans[no], m = markOf(q);
      return {
        no, pc: !phone, phone, isText: q.f !== 'choice', flex: q.f !== 'choice' ? '0 1 auto' : 'none', text: written(q, v),
        bubbles: q.f !== 'choice' ? [] : [1, 2, 3, 4].map((n) => ({ n, ...oval(v === n, m === 'x' && q.a === n), label: no + '번 답 ' + n, pick: () => put(no, v === n ? undefined : n) })),
        mark: m === 'o' ? RING : m === 'x' ? SLASH : m === 'v' ? TRI : '',
        bg: pageNos[page].includes(no) ? '#eeefde' : 'transparent', go: () => go(no), goLabel: no + '번 문항으로 가기'
      };
    };
    const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => row(a + i));
    const done = ALL.filter((q) => this.isDone(q, ans[q.no])).length;
    const cardOpen = st.card;
    const card = {
      show: !phone || cardOpen, count: done + ' / 25',
      cols: [{ rows: [{ band: '듣기' }, ...span(1, 8), { band: '읽기·쓰기' }, ...span(9, 12)] }, { rows: [{ band: '읽기·쓰기' }, ...span(13, 25)] }],
      pos: phone ? 'fixed' : 'static', inset: phone ? '0' : 'auto', veil: phone ? 'rgba(38, 37, 2, 0.5)' : 'transparent', radius: phone ? '12px 12px 0 0' : '4px', headH: phone ? '44px' : '28px', maxH: phone ? '94vh' : 'none', flow: phone ? 'auto' : 'visible'
    };

    // 시험지 한 장
    const split = (line, make) => { const out = []; line.split('{}').forEach((x, i) => { if (i) out.push(make()); if (x) out.push({ text: x }); }); return out; };
    const NTH = ['첫째', '둘째'], CIRC = ['①', '②', '③', '④'], LET = ['가', '나', '다', '라'];
    const view = (q, i) => {
      const v = ans[q.no], m = markOf(q), bad = m === 'x', lines = q.p.split('\n');
      let k = -1;
      const blank = () => {
        if (q.f !== 'short') return { gap: true };
        const n = ++k, x = (v && v[n]) ?? '', off = graded && !this.hit(q, n, x);
        return { input: true, value: x, label: q.no + '번 ' + NTH[n] + ' 빈칸', deco: off ? 'line-through' : 'none', fix: off ? q.a[n] : '', type: (e) => { const a = [...(v ?? ['', ''])]; a[n] = e.target.value; put(q.no, a); } };
      };
      const body = lines.slice(1).filter((x, j, a) => x !== '' || (j > 0 && j < a.length - 1));
      const box = body.map((x) => ({ parts: split(x, blank), font: (x.startsWith('[') && x.endsWith(']') ? '700' : '400') + ' 16px/' + (x.includes('{}') ? (phone ? '46px' : '36px') : x ? '28px' : '12px') }));
      const seq = v ?? [], open = graded && (st.open[q.no] ?? (bad || q.f === 'write'));
      const keyText = q.f === 'choice' ? CIRC[q.a - 1] : q.f === 'match' ? q.a.map((x, j) => j + 1 + '-' + x).join(', ') : q.f === 'order' ? q.a.join(' → ') : q.f === 'write' ? '' : q.a.join(', ');
      const grades = [[4, '모두 썼어요 · 4점'], [2, '조금 빠졌어요 · 2점'], [0, '거의 못 썼어요 · 0점']];
      return {
        no: q.no, top: i ? '10px' : '0', markX: q.no > 9 ? '-13px' : '-18px', o: m === 'o', x: bad, v: m === 'v',
        head: split(lines[0], blank), hasBox: box.length > 0, box,
        isChoice: q.f === 'choice', isMatch: q.f === 'match', isOrder: q.f === 'order', isWrite: q.f === 'write',
        groupLabel: q.no + '번 보기', choiceCols: q.c && Math.max(...q.c.map((x) => x.length)) < 8 ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)',
        choices: q.f !== 'choice' ? [] : q.c.map((x, j) => ({ n: CIRC[j], t: x, on: v === j + 1, key: bad && q.a === j + 1, label: j + 1 + '번 ' + x + (bad && q.a === j + 1 ? ', 정답' : ''), pick: () => put(q.no, v === j + 1 ? undefined : j + 1) })),
        pairs: q.f !== 'match' ? [] : [0, 1, 2, 3].map((j) => ({ no: j + 1, label: j + 1 + '번 문장의 짝', opts: LET.map((x) => ({ t: x, ...oval(!!v && v[j] === x, bad && q.a[j] === x && (!v || v[j] !== x)), label: j + 1 + '번에 ' + x, pick: () => { const a = [...(v ?? ['', '', '', ''])]; a[j] = a[j] === x ? '' : x; put(q.no, a); } })) })),
        lines: q.f !== 'order' ? [] : q.c.map((x, j) => ({ n: j + 1 + '.', t: x, on: seq.includes(j + 1), bg: seq.includes(j + 1) ? '#eeefde' : 'transparent', pick: () => put(q.no, seq.includes(j + 1) ? seq.filter((n) => n !== j + 1) : [...seq, j + 1]) })),
        slots: q.f !== 'order' ? '' : [0, 1, 2, 3].map((j) => '( ' + (seq[j] ?? '  ') + ' )').join(' → '),
        canClear: q.f === 'order' && !graded && seq.length > 0, clear: () => put(q.no, []), askOrder: q.f === 'order' && !graded && seq.length === 0,
        text: q.f === 'write' ? v ?? '' : '', type: (e) => put(q.no, e.target.value), writeLabel: q.no + '번 답 쓰기', writeH: phone ? '206px' : '172px',
        key: q.f === 'write' ? '예시 답안' : '정답 ' + keyText, model: q.f === 'write' ? q.a[0] : '', ko: q.ko, en: q.en, noteOpen: open, noteShut: graded && !open,
        openNote: () => this.setState((s) => ({ open: { ...s.open, [q.no]: true } })),
        rub: (q.rub ?? []).map((x) => ({ t: x })), selfLabel: q.no + '번 직접 채점',
        selfs: grades.map(([n, x]) => ({ t: x, on: selfMarks[q.no] === n, bg: selfMarks[q.no] === n ? '#564661' : '#fefcf3', ink: selfMarks[q.no] === n ? '#fefcf3' : '#262502', pick: () => { log('self', { no: q.no, n }); this.setState((s) => ({ self: { ...s.self, [q.no]: n } })); } }))
      };
    };
    const tall = !!st.tall;
    const block = ([i, ...o]) => {
      const s = T[i], whole = o.length === 0, withText = whole || o.includes('text'), nos = nosOf([i, ...o]);
      const long = phone && (s.kind === 'notice' || s.kind === 'essay') && !graded;
      const hear = !!s.clips, scriptOpen = graded && hear && !!st.script[i], playing = graded && hear && this.track.replaying === i;
      const pick = ans[12] ?? [];
      const lines = !withText || !s.text ? [] : s.text.split('\n').map((x, j) => ({ parts: split(s.kind === 'match' && j < 4 ? x.replace(/\(\s+\)/, '( ' + (pick[j] || '   ') + ' )') : x, () => ({ gap: true })) }));
      return {
        label: range(s) + '번', head: withText ? '[' + range(s) + '] ' + s.inst : '', live: isExam && c.i === i,
        replay: graded && hear, playing, playBg: playing ? '#eee6f0' : '#fefcf3', playLabel: playing ? '듣는 중' : '다시 듣기', play: () => (playing ? this.track.stop() : this.track.replay(i)),
        scriptOpen, scriptLabel: scriptOpen ? '대본 접기' : '대본 보기', toggleScript: () => this.setState((x) => ({ script: { ...x.script, [i]: !scriptOpen } })),
        talk: scriptOpen ? s.talk.map(([w, ko, e]) => ({ who: w, ko, en: e })) : [],
        hasText: withText && !!s.kind, plain: !!s.text, notice: s.notice, lines, indent: s.kind === 'essay' ? '1em' : '0',
        pin: long && !tall ? 'sticky' : 'static', maxH: long && !tall ? '300px' : 'none', flow: long && !tall ? 'auto' : 'visible', canGrow: long, tab: long ? '0' : undefined,
        questions: nos.map((n, j) => view(Q[n], j))
      };
    };
    const cols = pages[page].map((col, i) => ({ pad: !two ? '0' : i ? '0 0 0 26px' : '0 26px 0 0', rule: two && i ? '1px solid #b6b4b2' : '0 solid transparent', blocks: col.map(block) }));

    // 채점
    const got = (f) => ALL.filter((q) => q.f !== 'write' && f(q) && this.isRight(q, ans[q.no])).length * 4;
    const hear = got((q) => q.no <= 8), read = got((q) => q.no > 8), selfs = [21, 25].filter((n) => selfMarks[n] !== undefined), self = selfs.reduce((n, x) => n + selfMarks[x], 0);
    const score = {
      show: graded && !phone, away: graded && phone, back: () => this.show('report'), total: hear + read + self, hear: hear + ' / 32', read: read + ' / 60', self: selfs.length ? self + ' / 8' : '채점 전', selfWait: selfs.length ? self + ' / 8' : '채점 전 (8점 만점)', wrongCount: wrongNos.length ? wrongNos.length + '개' : '없음',
      text: (st.late ? '제한 시간이 끝나 답안지가 자동으로 제출됐어요. ' : '') + (selfs.length < 2 ? '쓰기 21번과 25번은 예시 답안과 기준을 보고 직접 채점해 주세요. 선택한 점수가 총점에 더해져요.' : '모든 문항의 채점이 끝났어요.'),
      hasWrong: wrongNos.length > 0, wrong: wrongNos.map((no) => ({ no, label: no + '번 해설로 가기', go: () => go(no) }))
    };
    const waiting = [21, 25].filter((n) => selfMarks[n] === undefined), selfLeft = waiting.length > 0;
    const empty = ALL.filter((q) => !this.isDone(q, ans[q.no])).map((q) => q.no);
    const mm = Math.floor(left / 60), ss = left % 60, pad2 = (n) => String(n).padStart(2, '0');
    const deg = Math.min(359.9, (left / 3600) * 360), rad = (deg * Math.PI) / 180;
    const rest = pages.length - 1 - page;

    const L = phone
      ? { coverPad: '16px 16px 28px', coverGap: '28px', bookMax: 'none', bookH: '500px', bookPad: '28px', leafW: '168px', leafH: '182px', logoW: '54px', reportH: '0', reportPad: '20px 22px', reportLeafW: '112px', reportLeafH: '121px', reportTitle: '26px/36px', reportGap: '16px', reportMain: '16px 16px 28px', reportCols: '20px', reportBtn: '1 1 auto', slipPad: '20px 20px 22px', slipText: '100%', slipForm: '100%', slipTitle: '21px/31px', slipIcon: 2, slipGap: '12px', tipAlign: 'center', totalFont: '76px/76px', endOrder: 0, endMain: '12px 16px 28px', endGap: '12px', endStack: '12px', endH: '0', endPad: '16px 22px 18px', endLeafW: '80px', endLeafH: '87px', endLogoW: '46px', endTitleGap: '8px', endFont: '28px/38px', endScoreDir: 'row', endScoreGap: '6px', endScoreFont: '50px/54px', mailPad: '20px 20px 22px', mailTitle: '21px/31px', mailFormGap: '12px', mailNoteOrder: 1, mailBtn: '1 1 100%', mailBtnGap: '10px', supportPad: '20px 20px 22px', supportTitle: '19px/30px', supportSelf: 'stretch', supportBtn: '14px', titleFont: '36px/48px', startPos: 'sticky', startPad: '10px 0', startFlex: '1 1 100%',
          barPad: '8px 14px', barGap: '4px 12px', nameFont: '15px/24px', castOrder: 3, castFlex: '1 1 100%', castH: '36px', timeOrder: 2, dial: 26,
          deskPad: '14px 12px 24px', deskGap: '16px', sheetFlex: '1 1 100%', sheetPad: '14px 18px 46px', sheetTag: '', cols: 'minmax(0, 1fr)', maxW: '720px', sheetH: '0', choiceH: '44px', matchCols: 'minmax(0, 1fr)', pairW: '52px', blankH: '40px',
          asidePos: score.show ? 'static' : 'absolute', asideOrder: 1, asideFlex: '1 1 100%', askAlign: 'center', askPad: '16px' }
      : { coverPad: '48px 40px', coverGap: '64px', bookMax: '440px', bookH: '620px', bookPad: '40px', leafW: '240px', leafH: '260px', logoW: '64px', reportH: '0', reportPad: '40px', reportLeafW: '240px', reportLeafH: '260px', reportTitle: '44px/58px', reportGap: '14px', reportMain: '32px 40px 28px', reportCols: '20px 64px', reportBtn: '0 0 auto', slipPad: '24px 32px', slipText: '300px', slipForm: '500px', slipTitle: '22px/32px', slipIcon: 0, slipGap: '20px', tipAlign: 'space-between', totalFont: '88px/88px', endOrder: 2, endMain: '32px 40px 40px', endGap: '64px', endStack: '20px', endH: '668px', endPad: '40px 40px 32px', endLeafW: '180px', endLeafH: '195px', endLogoW: '64px', endTitleGap: '72px', endFont: '40px/54px', endScoreDir: 'column', endScoreGap: '0', endScoreFont: '60px/68px', mailPad: '28px 32px', mailTitle: '26px/36px', mailFormGap: '16px', mailNoteOrder: 3, mailBtn: '0 0 auto', mailBtnGap: '0', supportPad: '24px 32px', supportTitle: '20px/30px', supportSelf: 'flex-start', supportBtn: '30px', titleFont: '44px/58px', startPos: 'static', startPad: '0', startFlex: '0 0 auto',
          barPad: '10px 24px', barGap: '8px 32px', nameFont: '16px/24px', castOrder: 2, castFlex: '1 1 320px', castH: '48px', timeOrder: 3, dial: 38,
          deskPad: '24px 24px 44px', deskGap: '32px', sheetFlex: '1 1 560px', sheetPad: '24px 36px 14px', sheetTag: 'ㅈ·ㅊ·ㅉ 듣기 시험 2', cols: two ? 'repeat(2, minmax(0, 1fr))' : 'minmax(0, 1fr)', maxW: '1360px', sheetH: '820px', choiceH: '34px', matchCols: 'repeat(2, minmax(0, 1fr))', pairW: '34px', blankH: '30px',
          asidePos: graded ? 'static' : 'sticky', asideOrder: 3, asideFlex: '0 0 300px', askAlign: 'flex-start', askPad: '200px 24px 24px' };
    const edge = (n) => n + 'px ' + n + 'px 0 -1px #fefcf3, ' + n + 'px ' + n + 'px 0 0 #b6b4b2';

    return {
      L, isCover, isPaper, isExam, graded, returned: graded && !score.away, isPhone: isPaper && phone, isPc: !phone, ground: isPaper ? '#eeefde' : '#fefcf3', isReport, isEnd,
      hasWho: who.trim() !== '',
      reportLead: st.late ? '제한 시간이 끝나 답안지가 자동으로 제출됐어요.' : '답안지를 제출했어요.',
      selfLeft, selfLeftText: '쓰기 ' + (waiting.length === 2 ? '21번과 25번' : waiting[0] + '번') + ' 채점이 남아 있어요.', selfKindText: '쓰기 ' + (waiting.length === 2 ? '21번과 25번' : waiting[0] + '번') + '은 직접 채점하는 문항이에요.', goSelf: () => go(waiting[0]),
      totalName: selfLeft ? '직접 채점 전 점수' : '최종 점수', endParts: '듣기 ' + hear + ' · 읽기·쓰기 ' + read + (selfs.length ? ' · 직접 채점 ' + self : ''),
      againTitle: wrongNos.length ? '다시 볼 문항' : self === 8 ? '모든 문항을 맞혔어요.' : '쓰기 외 모든 문항을 맞혔어요.',
      toReview: () => this.show('result', wrongNos[0] ?? 1), finish: () => this.show('end'), form: st.form, setForm: this.setForm, kofi: KOFI, toKofi: () => log('kofi'),
      setRoot: this.setRoot,
      who, typeWho: (e) => this.setState({ who: e.target.value }),
      sound: st.sound, soundBg: st.sound ? '#eeefde' : '#fefcf3', soundLabel: st.sound ? '재생 멈추기' : '오디오 확인', soundText: st.heard ? '음성이 또렷하게 들리면 오디오 확인이 완료됐어요.' : '스피커나 이어폰을 준비한 후 아래 버튼을 눌러 주세요.', toggleSound: this.toggleSound,
      startLabel: { loading: '음성 준비 중', failed: '음성 다시 불러오기', ready: '시험 시작' }[st.audio], startOff: st.audio === 'loading',
      startNote: { loading: '듣기 음성을 불러오고 있어요.', failed: '듣기 음성을 불러오지 못했어요.', ready: '버튼을 누르면 시험이 바로 시작돼요.' }[st.audio],
      start: this.start, again: this.again,
      cast, follow: () => { this.setState({ at: 0 }); toTop(); },
      time: pad2(mm) + ':' + pad2(ss), timeLabel: '남은 시간 ' + mm + '분 ' + ss + '초', timeWords: mm + '분 ' + ss + '초',
      dial: left <= 0 ? 'M20 20' : 'M20 20L20 6A14 14 0 ' + (deg > 180 ? 1 : 0) + ' 1 ' + (20 + 14 * Math.sin(rad)).toFixed(2) + ' ' + (20 - 14 * Math.cos(rad)).toFixed(2) + 'Z',
      stack: rest > 1 ? edge(5) + ', ' + edge(10) : rest === 1 ? edge(5) : 'none', fold: rest > 0,
      partName: T[pages[page][0][0][0]].part, pageNo: page + 1 + ' / ' + pages.length, cols,
      prev: () => flip(page - 1), prevVis: page > 0 ? 'visible' : 'hidden', next: () => { if (!last) flip(page + 1); else if (graded) this.show('end'); else this.setState({ ask: true }); }, nextVis: 'visible', nextLabel: last ? (graded ? '마치기 →' : '답안지 제출') : '다음 쪽 →',
      cursor: graded ? 'default' : 'pointer', tall, tallLabel: tall ? '지문 접기' : '지문 전체 보기', toggleTall: () => this.setState({ tall: !tall }),
      en, enLabel: en ? '영어 해설 접기' : '영어 해설 보기', toggleEn: () => this.setState({ en: !en }),
      aside: !phone || score.show || cardOpen, score, card, openCard: () => this.setState({ card: true }), closeCard: () => this.setState({ card: false }), strip: pageNos[page].map(row),
      ask: () => this.setState({ ask: true, card: false }), unask: () => this.setState({ ask: false }), asking: isExam && st.ask,
      askText: empty.length ? '아직 풀지 않은 문항이 ' + empty.length + '개 있어요. 아래 번호를 누르면 바로 이동해요.' : '모든 문항을 다 풀었어요.', hasMissing: empty.length > 0, missing: empty.map((no) => ({ no, label: no + '번 문항으로 가기', go: () => go(no) })),
      submit: () => this.finish(false)
    };
  }
}

function sizeOf(w) { return w >= 1114 ? 'wide' : w >= 960 ? 'mid' : 'phone'; }
