import { timeline } from './timeline.js';

// 듣기 전체를 이어 붙인 음성 하나를 튼다. 응시 중에는 멈춤·되감기가 없고, 채점 뒤에는 묶음별로 다시 듣는다.
export class Track {
  replaying = -1;
  running = false;
  constructor(url, sets, changed) {
    this.url = url; this.steps = timeline(sets); this.changed = changed;
    const el = (this.el = new Audio());
    el.onplay = el.onpause = changed;
    el.onended = () => { this.running = false; this.done = true; changed(); };
    el.ontimeupdate = () => { if (this.replaying >= 0 && el.currentTime >= this.until) this.stop(); };
  }
  // 통째로 받아 둔다. 시험 중에 인터넷이 끊겨도 듣기가 이어진다.
  async load() {
    if (this.el.src) return;
    for (let left = 2; ; left--) {
      try {
        const res = await fetch(this.url);
        if (!res.ok) throw new Error('audio ' + res.status);
        this.el.src = URL.createObjectURL(await res.blob());
        return;
      } catch (e) {
        if (!left) throw e;
        await new Promise((r) => setTimeout(r, 1500));
      }
    }
  }
  get time() { return this.done ? Infinity : this.el.currentTime; }
  get stopped() { return this.running && this.el.paused; }
  begin() { this.done = false; this.running = true; this.replaying = -1; this.el.currentTime = 0; this.resume(); }
  resume() { this.el.play().catch(this.changed); }
  replay(i) {
    const s = this.steps.find((x) => x.i === i && x.kind === 'play');
    this.replaying = i; this.until = s.from + s.d + 0.2; this.el.currentTime = s.from;
    this.resume();
  }
  stop() { this.running = false; this.replaying = -1; this.el.pause(); this.changed(); }
}
