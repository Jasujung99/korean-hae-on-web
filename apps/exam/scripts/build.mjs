// dist/를 만든다. private/의 문제와 음성이 없으면 멈춘다(빈 시험을 올리지 않게).
import { cpSync, existsSync, rmSync } from 'node:fs';
import { build } from 'esbuild';

process.chdir(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
for (const f of ['exam.json', 'audio/track.m4a', 'audio/check.m4a']) if (!existsSync('private/' + f)) throw new Error('private/' + f + ' 파일이 없어요. README를 보세요.');
rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true });
cpSync('private/exam.json', 'dist/exam.json');
for (const f of ['track.m4a', 'check.m4a']) cpSync('private/audio/' + f, 'dist/audio/' + f);
await build({ entryPoints: ['src/main.jsx'], outfile: 'dist/app.js', bundle: true, minify: true, format: 'esm', target: 'es2022', charset: 'utf8', jsx: 'automatic', jsxImportSource: 'preact' });
console.log('dist 완료');
