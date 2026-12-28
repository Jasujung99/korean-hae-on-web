// 시작 안내(private/clips/intro.wav)와 묶음별 음성(<묶음>-<조각>.wav, 24kHz 모노)을 시간표대로 이어 붙여 private/audio/track.m4a를 만든다.
// 조각 길이는 실제 파일 길이로 exam.json에 다시 적는다. Windows 내장 인코더를 쓴다.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEAD, TAIL, timeline } from '../src/timeline.js';

const dir = resolve(fileURLToPath(new URL('../private', import.meta.url))), RATE = 24000;
const exam = JSON.parse(readFileSync(join(dir, 'exam.json'), 'utf8'));
function pcm(file) {
  const b = readFileSync(file);
  for (let at = 12; at < b.length;) {
    const id = b.toString('latin1', at, at + 4), size = b.readUInt32LE(at + 4);
    if (id === 'fmt ' && (b.readUInt16LE(at + 10) !== 1 || b.readUInt32LE(at + 12) !== RATE || b.readUInt16LE(at + 22) !== 16)) throw new Error(file + ': 24kHz 16비트 모노가 아니에요');
    if (id === 'data') return b.subarray(at + 8, at + 8 + size);
    at += 8 + size + (size % 2);
  }
  throw new Error(file + ': 소리를 찾지 못했어요');
}
const clips = exam.sets.map((s, i) => s.clips?.map((_, k) => pcm(join(dir, 'clips', `${i + 1}-${k + 1}.wav`))));
exam.sets.forEach((s, i) => { if (s.clips) s.clips = clips[i].map((b) => b.length / 2 / RATE); });
const intro = pcm(join(dir, 'clips', 'intro.wav')), silence = (d) => Buffer.alloc(Math.round(d * RATE) * 2);
exam.intro = intro.length / 2 / RATE;
const parts = timeline(exam.sets, exam.intro).flatMap((s) => (s.kind === 'play' ? clips[s.i][s.k] : s.kind === 'intro' ? [silence(LEAD), intro, silence(TAIL)] : silence(s.d)));
const data = Buffer.concat(parts), head = Buffer.alloc(44);
head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
mkdirSync(join(dir, 'audio'), { recursive: true });
writeFileSync(join(dir, 'track.wav'), Buffer.concat([head, data]));
writeFileSync(join(dir, 'list.txt'), [['track.wav', 'track.m4a'], ['clips/check.wav', 'check.m4a']].map(([a, b]) => resolve(dir, a) + '\t' + resolve(dir, 'audio', b)).join('\n'));
const ps = fileURLToPath(new URL('../../learn/scripts/encode-m4a.ps1', import.meta.url));
const run = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps, '-List', join(dir, 'list.txt')], { stdio: 'inherit' });
if (run.status !== 0) throw new Error('m4a로 바꾸지 못했어요');
writeFileSync(join(dir, 'exam.json'), JSON.stringify(exam, null, 1) + '\n');
console.log('듣기 전체', Math.round(data.length / 2 / RATE), '초');
