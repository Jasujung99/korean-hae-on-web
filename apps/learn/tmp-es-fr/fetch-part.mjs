// 기초사전 es·fr 원본만 받는 작은 스크립트 (scripts/dict-fetch.ts의 --translations-only 검색과 같은 주소·같은 파일 이름).
// 사용: KRDICT_API_KEY 환경 변수만 설정한 뒤  node fetch-part.mjs <목록파일> <저장폴더>
// 키 값은 화면·로그·파일에 쓰지 않는다.
import fs from "node:fs";
import path from "node:path";

const key = (process.env.KRDICT_API_KEY || "").trim();
if (!/^[0-9A-Fa-f]{32}$/.test(key)) {
  console.error("KRDICT_API_KEY 환경 변수가 필요해요(16진수 32자리). 키 값은 출력하지 않아요.");
  process.exit(1);
}
const [list, out] = process.argv.slice(2);
if (!list || !out) {
  console.error("사용: node fetch-part.mjs <목록파일> <저장폴더>");
  process.exit(1);
}
const hide = (s) => String(s).split(key).join("***");
const words = fs.readFileSync(list, "utf8").replace(/^\uFEFF/, "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
const safeName = (w) => w.replace(/[^가-힣0-9A-Za-z_-]/g, "_");
const DELAY = Math.max(3000, Number(process.env.DELAY_MS || 3000) || 3000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(out, { recursive: true });

let got = 0;
let skip = 0;
for (const w of words) {
  const file = path.join(out, `${safeName(w)}.xml`);
  if (fs.existsSync(file)) { skip += 1; continue; }
  await sleep(DELAY);
  const url = `https://krdict.korean.go.kr/api/search?key=${key}&q=${encodeURIComponent(w)}&num=100&translated=y&trans_lang=1,3,4,10`;
  let body;
  try {
    const r = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000), headers: { accept: "*/*" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    body = await r.text();
  } catch (e) {
    console.log(`멈춤: "${w}"에서 연결 실패(${hide(e && e.message ? e.message : e)}). 새로 받은 ${got}개 · 이미 있던 ${skip}개. 몇 분 쉬고 다시 돌리면 이어서 받아요.`);
    process.exit(2);
  }
  body = hide(body);
  if (/<error[\s>]/.test(body) || !/<channel>/.test(body)) {
    console.log(`멈춤: "${w}" 응답이 오류라 저장하지 않았어요.`);
    console.log(body.slice(0, 300));
    process.exit(3);
  }
  fs.writeFileSync(file, body);
  got += 1;
  console.log(`받음 ${w} (${got + skip}/${words.length})`);
}
console.log(`끝: 새로 받은 ${got}개 · 이미 있던 ${skip}개 · 목록 ${words.length}개`);
