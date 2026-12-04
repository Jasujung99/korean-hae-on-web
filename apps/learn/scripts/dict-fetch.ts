// 사전 자료 받기: 앱에 들어간 낱말(의사단어 제외)의 국립국어원 한국어기초사전·표준국어대사전 항목을 받아
// content/dict/entries.json(앱이 읽는 정적 자료)과 content/dict/review.md(검수표)로 정리한다.
//
//   KRDICT_API_KEY, STDICT_API_KEY 환경 변수로만 키를 받는다. 키는 출력하지 않고, 로그·오류의 key= 값은 가린다.
//   이미 받은 원본(content/dict/raw)은 다시 받지 않는다. 몇 번을 다시 돌려도 안전하다.
//   --offline: 네트워크 없이 받아 둔 원본만으로 다시 정리한다.
//   낱말·품사·뜻은 운영 DB(phoneme_content_items, 숨김 제외)에서 읽는다(scripts/dict-db-targets.ts, 읽기만).
//     항목 키는 legacy_id. legacy_id가 없는 DB 낱말은 넣지 않고 목록만 알린다. DB를 못 읽으면 멈춘다.
//   --source json: 옛 방식대로 content/reference/*.json 단어표(dictTargets())에서 읽는다.
//   승인 전(approved가 아닌) 낱말은 두 사전의 동형어·뜻 전부를 content/dict/candidates.json에 모은다(사전 검수 화면이 고를 후보).
//   --candidates-only: DB를 읽지 않고 지금 entries.json의 승인 전 낱말로 candidates.json만 다시 만든다.
//   --translations-only: 기초사전 대역어 중 스페인어(es)·프랑스어(fr) 칸만 entries.json·candidates.json에 채운다(KRDICT_API_KEY만 필요).
//     뜻풀이·상태·검수 메모·고른 뜻과 기존 ru·en 값은 바꾸지 않는다. 같은 기초사전 번호(target_code)와 뜻 번호(sense_order)의 칸만 비어 있을 때 채운다.
//     영·프·스·러 대역어를 받은 원본은 raw/krdict-es-fr/에 따로 둔다(예전 원본 raw/krdict/는 ru·en뿐이라 그대로 못 쓴다). DB·표준국어대사전은 부르지 않는다.
//
// 뜻이나 예문을 새로 만들지 않는다. 사전에 없으면 비워 두고 needs_review로 둔다.
// status를 approved로 바꾸지 않는다. 이미 approved인 항목(검수자가 바꾼 것)은 그대로 둔다.
// 사전 발음 파일(MP3)은 받지 않는다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DictCandidateKr, DictCandidateSt, DictCandidatesFile, DictCandidateWord } from "../content/dict-candidates.ts";
import { DICT_ATTRIBUTION, dictTargets, type DictEntry, type DictFile, type DictTarget } from "../content/dict.ts";
import { fillTranslations, mergeKrTranslations } from "../content/dict/translations-merge.ts";
import { DictDbError, dictTargetsFromDb, type DbSkippedWord } from "./dict-db-targets.ts";
import {
  parseKrdictSearch,
  parseKrdictView,
  parseStdictSearch,
  parseStdictView,
  pickKrdict,
  pickStdict,
  redact,
  stdictViewTargets,
  type ApiError,
  type KrItem,
  type KrPick,
  type KrView,
  type StCandidate,
  type StPick,
} from "../content/dict/fetch-lib.ts";

const appRoot = fileURLToPath(new URL("..", import.meta.url));
const dictDir = join(appRoot, "content", "dict");
const rawDir = join(dictDir, "raw");
const entriesPath = join(dictDir, "entries.json");
const reviewPath = join(dictDir, "review.md");
const picksPath = join(dictDir, "picks.json");
const candidatesPath = join(dictDir, "candidates.json");

const offline = process.argv.includes("--offline");
const candidatesOnly = process.argv.includes("--candidates-only");
const translationsOnly = process.argv.includes("--translations-only");
/** 후보에 넣는 뜻 수(동형어 하나에). 넘치면 senseCount로 전체 수만 알린다. */
const CANDIDATE_SENSES = 30;
type TargetSource = "db" | "json";
function readSource(argv: string[]): TargetSource {
  const at = argv.findIndex((arg) => arg === "--source" || arg.startsWith("--source="));
  if (at < 0) return "db";
  const value = argv[at].includes("=") ? argv[at].slice("--source=".length) : (argv[at + 1] ?? "");
  if (value === "db" || value === "json") return value;
  console.error(`--source는 db 또는 json이어야 해요(받은 값: ${value || "(없음)"}).`);
  process.exit(1);
}
const source = readSource(process.argv.slice(2));
const krKey = process.env.KRDICT_API_KEY?.trim() ?? "";
const stKey = process.env.STDICT_API_KEY?.trim() ?? "";
const secrets = [krKey, stKey];
const DELAY_MS = Math.max(200, Number(process.env.DICT_FETCH_DELAY_MS ?? 400) || 400);
/** 한 번 돌릴 때 부르는 최대 횟수. 기초사전 하루 한도(5만 건)보다 훨씬 작게 둔다. */
const MAX_CALLS = 6000;

const KRDICT_API = "https://krdict.korean.go.kr/api";
const STDICT_API = "https://kdict.korean.go.kr/standard/api";

const log = (line: string) => console.log(redact(line, secrets));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

if (translationsOnly && candidatesOnly) {
  console.error("--translations-only와 --candidates-only는 함께 쓸 수 없어요.");
  process.exit(1);
}
if (!offline && translationsOnly && !/^[0-9A-Fa-f]{32}$/.test(krKey)) {
  console.error("KRDICT_API_KEY 환경 변수가 필요해요(16진수 32자리). 키 값은 출력하지 않아요.");
  process.exit(1);
}
if (!offline && !translationsOnly && (!/^[0-9A-Fa-f]{32}$/.test(krKey) || !/^[0-9A-Fa-f]{32}$/.test(stKey))) {
  console.error("KRDICT_API_KEY와 STDICT_API_KEY 환경 변수가 필요해요(16진수 32자리). 키 값은 출력하지 않아요.");
  process.exit(1);
}

class FatalApiError extends Error {}

let calls = 0;
let fetched = 0;

async function call(label: string, url: string): Promise<string> {
  if (calls >= MAX_CALLS) throw new FatalApiError(`이번 실행의 호출 한도(${MAX_CALLS})에 닿았어요. 다시 돌리면 받은 것은 건너뛰어요.`);
  let lastError = "";
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await sleep(DELAY_MS);
    calls += 1;
    try {
      // 다른 주소로 넘기는 응답은 따라가지 않는다(키가 붙은 주소가 다른 곳으로 가지 않게).
      const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20000), headers: { accept: "*/*" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.text();
      return redact(body, secrets);
    } catch (error) {
      lastError = redact(error instanceof Error ? `${error.name}: ${error.message}` : String(error), secrets);
      await sleep(1500 * attempt);
    }
  }
  throw new Error(`${label} 받기 실패: ${lastError}`);
}

function rawPath(...parts: string[]): string {
  return join(rawDir, ...parts);
}

function safeName(word: string): string {
  return word.replace(/[^가-힣0-9A-Za-z_-]/g, "_");
}

function checkError(label: string, error: ApiError | null) {
  if (!error) return;
  const message = redact(`${label}: 사전 API 오류 ${error.code} ${error.message}`, secrets);
  // 020 등록되지 않은 키, 021 일시 중지된 키, 000 시스템 오류는 더 부르지 않는다.
  if (["020", "021", "20", "21", "000", "0"].includes(error.code)) throw new FatalApiError(message);
  throw new Error(message);
}

/** 받아 둔 원본이 있으면 그대로, 없으면 받아서 검사한 뒤에만 저장한다. 오류 응답은 저장하지 않는다. */
async function cached(path: string, label: string, url: () => string, validate: (body: string) => ApiError | null): Promise<string | null> {
  if (existsSync(path)) return readFileSync(path, "utf8");
  if (offline) return null;
  const body = await call(label, url());
  checkError(label, validate(body));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  fetched += 1;
  log(`받음 ${label}`);
  return body;
}

const q = (value: string | number) => encodeURIComponent(String(value));

// 대역어 언어 번호(API의 trans_lang): 1 영어, 3 프랑스어, 4 스페인어, 10 러시아어
const TRANS_LANG = "1,3,4,10";

async function krSearch(word: string, rawName = "krdict"): Promise<KrItem[] | null> {
  const body = await cached(
    rawPath(rawName, "search", `${safeName(word)}.xml`),
    `기초사전 검색 ${word}`,
    () => `${KRDICT_API}/search?key=${krKey}&q=${q(word)}&num=100&translated=y&trans_lang=${TRANS_LANG}`,
    (text) => parseKrdictSearch(text, word).error,
  );
  return body === null ? null : parseKrdictSearch(body, word).items;
}

async function krView(code: number): Promise<KrView | null> {
  const body = await cached(
    rawPath("krdict", "view", `${code}.xml`),
    `기초사전 상세 ${code}`,
    () => `${KRDICT_API}/view?key=${krKey}&method=target_code&q=${code}&translated=y&trans_lang=${TRANS_LANG}`,
    (text) => parseKrdictView(text).error,
  );
  return body === null ? null : parseKrdictView(body).view;
}

async function stSearch(word: string) {
  const body = await cached(
    rawPath("stdict", "search", `${safeName(word)}.json`),
    `표준사전 검색 ${word}`,
    () => `${STDICT_API}/search.do?key=${stKey}&q=${q(word)}&req_type=json&num=100`,
    (text) => parseStdictSearch(text, word).error,
  );
  return body === null ? null : parseStdictSearch(body, word).items;
}

async function stView(code: number) {
  // 상세는 JSON 요청이 빈 본문으로 와서 XML로 받는다.
  const body = await cached(
    rawPath("stdict", "view", `${code}.xml`),
    `표준사전 상세 ${code}`,
    () => `${STDICT_API}/view.do?key=${stKey}&method=target_code&q=${code}`,
    (text) => parseStdictView(text).error,
  );
  return body === null ? null : parseStdictView(body).view;
}

type Picks = Record<string, { krdict?: number; krdictSense?: number; stdict?: number; stdictSense?: number }>;
const pinOf = (code: number | undefined, sense: number | undefined): { code: number; sense?: number } | null =>
  code == null ? null : sense != null ? { code, sense } : { code };

function readJsonFile<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf8")) as T;
}

type Built = { target: DictTarget; entry: DictEntry; kr: KrPick | null; st: StPick | null; failure: string | null; kept: boolean };

/** 기초사전 상세의 같은 뜻(뜻풀이가 같은 것)에서 출전 없는 기관 작성 문장 용례만 둘까지. */
function krExamples(view: KrView | null, definition: string, senseIndex: number): string[] {
  const viewSense = view?.senses.find((row) => row.definition === definition) ?? view?.senses[senseIndex];
  return (viewSense?.examples ?? []).filter((row) => row.type === "문장" && row.text).map((row) => row.text).slice(0, 2);
}

function krEntry(pick: KrPick, view: KrView | null): DictEntry["krdict"] {
  if (!pick.chosen) return null;
  const { item, senseIndex } = pick.chosen;
  const sense = item.senses[senseIndex];
  if (!sense || !sense.definition) return null;
  const examples = krExamples(view, sense.definition, senseIndex);
  return {
    target_code: item.target_code,
    sup_no: item.sup_no,
    pos: item.pos,
    grade: item.grade,
    origin: view?.origin || item.origin,
    pronunciation: view?.pronunciation || item.pronunciation,
    sense_order: sense.order,
    definition: sense.definition,
    translations: { ru: sense.translations.ru, en: sense.translations.en, es: sense.translations.es, fr: sense.translations.fr },
    examples,
  };
}

function stEntry(pick: StPick): DictEntry["stdict"] {
  const chosen = pick.chosen;
  const view = chosen?.candidate.view;
  if (!chosen || !view) return null;
  const sense = view.senses[chosen.senseIndex];
  if (!sense || !sense.definition) return null;
  return {
    target_code: chosen.candidate.item.target_code,
    sup_no: chosen.candidate.item.sup_no,
    origin: view.origin,
    pos: sense.pos,
    pronunciation: view.pronunciation,
    definition: sense.definition,
    // 출전(source)이 있는 용례는 원저작자에게 권리가 있어 넣지 않는다.
    examples: sense.examples.filter((row) => !row.source && row.text).map((row) => row.text).slice(0, 2),
  };
}

/** 낱말 하나의 두 사전 동형어·뜻 전부(사전 검수 화면 후보). 받아 둔 원본이 없으면 받는다(--offline이면 있는 것만). */
async function wordCandidates(word: string, previous?: DictCandidateWord): Promise<DictCandidateWord> {
  const krdict: DictCandidateKr[] = [];
  const krItems = (await krSearch(word)) ?? [];
  for (const item of [...krItems].sort((a, b) => a.sup_no - b.sup_no || a.target_code - b.target_code)) {
    const view = await krView(item.target_code);
    krdict.push({
      targetCode: item.target_code,
      supNo: item.sup_no,
      pos: item.pos,
      grade: item.grade,
      origin: view?.origin || item.origin,
      pronunciation: view?.pronunciation || item.pronunciation,
      senseCount: item.senses.length,
      senses: item.senses
        .slice(0, CANDIDATE_SENSES)
        .filter((sense) => sense.definition)
        .map((sense, index) => ({
          order: sense.order,
          definition: sense.definition,
          // 예전 원본은 es·fr 없이 받은 것이라, 이미 채워 둔 es·fr 칸은 지우지 않고 이어 받는다.
          translations: fillTranslations(
            { ru: sense.translations.ru, en: sense.translations.en, es: sense.translations.es, fr: sense.translations.fr },
            previous?.krdict.find((row) => row.targetCode === item.target_code)?.senses.find((row) => row.order === sense.order)?.translations,
          ),
          examples: krExamples(view, sense.definition, index),
        })),
    });
  }
  const stdict: DictCandidateSt[] = [];
  const stItems = (await stSearch(word)) ?? [];
  for (const item of [...stItems].sort((a, b) => a.sup_no - b.sup_no || a.target_code - b.target_code)) {
    const view = await stView(item.target_code);
    if (!view) continue;
    let pos = "";
    let posOrder = 0;
    const senses = view.senses.map((sense, index) => {
      posOrder = sense.pos === pos ? posOrder + 1 : 1;
      pos = sense.pos;
      return {
        order: index + 1,
        pos: sense.pos,
        posOrder,
        definition: sense.definition,
        // 출전(source)이 있는 용례는 원저작자에게 권리가 있어 넣지 않는다.
        examples: sense.examples.filter((row) => !row.source && row.text).map((row) => row.text).slice(0, 2),
      };
    });
    stdict.push({
      targetCode: item.target_code,
      supNo: item.sup_no,
      origin: view.origin,
      pronunciation: view.pronunciation,
      senseCount: senses.length,
      senses: senses.slice(0, CANDIDATE_SENSES).filter((sense) => sense.definition),
    });
  }
  return { krdict, stdict };
}

/** 승인 전 낱말들의 후보를 candidates.json으로 쓴다. 낱말 표기 차례로 정렬해 diff가 작게 한다. */
async function writeCandidates(words: string[]): Promise<number> {
  const out: Record<string, DictCandidateWord> = {};
  const before = readJsonFile<DictCandidatesFile>(candidatesPath)?.words ?? {};
  for (const word of [...new Set(words)].sort((a, b) => a.localeCompare(b, "ko"))) out[word] = await wordCandidates(word, before[word]);
  const file: DictCandidatesFile = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    note: "npm run dict:fetch가 승인 전 낱말에 대해 두 사전의 동형어·뜻을 원본 그대로 모은 것. 사전 검수 화면(교사)이 다른 뜻을 고를 때 쓴다. 예문은 기초사전 '문장' 용례, 표준국어대사전 출전 없는 용례만 뜻마다 둘까지.",
    words: out,
  };
  writeFileSync(candidatesPath, `${JSON.stringify(file, null, 2)}\n`);
  return Object.keys(out).length;
}

async function build(target: DictTarget, picks: Picks, previous: DictFile | null): Promise<Built> {
  const old = previous?.entries[target.id];
  if (old && old.status === "approved") {
    return { target, entry: old, kr: null, st: null, failure: null, kept: true };
  }
  // 우리 뜻의 '(출제 위치: …)' 같은 괄호 메모는 대조에서 뺀다.
  const gloss = target.gloss.replace(/\s*\([^)]*\)/g, "").trim();
  const input = { word: target.word, pos: target.pos, gloss };
  const pin = picks[target.id] ?? {};
  const notes: string[] = [];
  let failure: string | null = null;
  let kr: KrPick | null = null;
  let st: StPick | null = null;
  let krdict: DictEntry["krdict"] = null;
  let stdict: DictEntry["stdict"] = null;
  let krItems: KrItem[] | null = null;
  try {
    krItems = await krSearch(target.word);
    if (krItems === null) {
      notes.push("기초사전 원본이 없어요(--offline).");
    } else {
      kr = pickKrdict(input, krItems, pinOf(pin.krdict, pin.krdictSense));
      const view = kr.chosen ? await krView(kr.chosen.item.target_code) : null;
      krdict = krEntry(kr, view);
      notes.push(`기초사전: ${kr.reason}`);
    }
    const stItems = await stSearch(target.word);
    if (stItems === null) {
      notes.push("표준국어대사전 원본이 없어요(--offline).");
    } else {
      const krHint = krdict ? { definition: krdict.definition, origin: krdict.origin, pos: krdict.pos } : null;
      const wanted = stdictViewTargets(input, stItems, krHint);
      if (pin.stdict && !wanted.some((row) => row.target_code === pin.stdict)) {
        const pinned = stItems.find((row) => row.target_code === pin.stdict);
        if (pinned) wanted.push(pinned);
      }
      const candidates: StCandidate[] = [];
      for (const item of wanted) candidates.push({ item, view: await stView(item.target_code) });
      st = pickStdict(input, candidates, krHint, pinOf(pin.stdict, pin.stdictSense));
      stdict = stEntry(st);
      notes.push(`표준국어대사전: ${st.reason}`);
      // 표준국어대사전에서 고른 뜻풀이·원어를 실마리로 기초사전을 한 번 더 고른다(우리 뜻이 풀어 쓴 글이라 겹침이 낮을 때가 많다).
      if (krItems && stdict) {
        const again = pickKrdict(input, krItems, pinOf(pin.krdict, pin.krdictSense), { definition: stdict.definition, origin: stdict.origin });
        if (again.chosen) {
          const view = await krView(again.chosen.item.target_code);
          kr = again;
          krdict = krEntry(again, view);
          notes[0] = `기초사전: ${again.reason}`;
        }
      }
    }
  } catch (error) {
    if (error instanceof FatalApiError) throw error;
    failure = redact(error instanceof Error ? error.message : String(error), secrets);
    notes.push(`받기 실패: ${failure}`);
  }
  // 예전 원본은 es·fr 없이 받은 것이라, 이미 채워 둔 es·fr 칸은 지우지 않고 이어 받는다(같은 기초사전 번호·뜻 번호일 때만).
  const oldKr = old?.krdict;
  if (krdict && oldKr && oldKr.target_code === krdict.target_code && oldKr.sense_order === krdict.sense_order) {
    krdict = { ...krdict, translations: fillTranslations(krdict.translations, oldKr.translations) };
  }
  const twoMeanings = /,\s*또는\s/.test(gloss);
  if (twoMeanings) notes.push("우리 뜻에 두 뜻이 함께 적혀 있어 어느 뜻을 보일지 정해야 해요.");
  const originsDiffer = Boolean(krdict?.origin && stdict?.origin && krdict.origin !== stdict.origin);
  if (originsDiffer) notes.push(`두 사전의 원어가 달라요(${krdict?.origin} · ${stdict?.origin}).`);
  const confident = Boolean(kr?.confident && st?.confident && krdict && stdict && !failure && !originsDiffer && !twoMeanings);
  if (krdict && !krdict.translations.ru) notes.push("기초사전에 러시아어 대역어가 없어요.");
  if (krdict && !krdict.translations.en) notes.push("기초사전에 영어 대역어가 없어요.");
  const entry: DictEntry = {
    word: target.word,
    status: confident ? "draft" : "needs_review",
    reviewNote: notes.join(" "),
    krdict,
    stdict,
  };
  return { target, entry, kr, st, failure, kept: false };
}

const short = (text: string, length = 70) => (text.length > length ? `${text.slice(0, length)}…` : text);
const cell = (text: string) => text.replace(/\|/g, "\\|").replace(/\n/g, " ");

function reviewMarkdown(rows: Built[], generatedAt: string, skipped: DbSkippedWord[]): string {
  const count = (status: string) => rows.filter((row) => row.entry.status === status).length;
  const missingKr = rows.filter((row) => !row.kept && !row.entry.krdict).map((row) => `${row.target.word}(${row.target.id})`);
  const missingSt = rows.filter((row) => !row.kept && !row.entry.stdict).map((row) => `${row.target.word}(${row.target.id})`);
  const out: string[] = [];
  out.push("# 사전 풀이 검수표");
  out.push("");
  out.push(`만든 때: ${generatedAt} · 만든 명령: \`npm run dict:fetch\` (apps/learn)`);
  out.push("");
  out.push("이 표를 보고 맞는 항목만 `entries.json`의 `status`를 `approved`로 바꿔 주세요. 승인은 검수자만 해요.");
  out.push("뜻을 잘못 고른 낱말은 `content/dict/picks.json`에 `{ \"낱말 id\": { \"krdict\": 번호, \"krdictSense\": 몇 번째 뜻, \"stdict\": 번호, \"stdictSense\": 몇 번째 뜻 } }`로 적고 `npm run dict:fetch -- --offline`을 다시 돌리면 그 번호·뜻으로 다시 정리해요. 뜻 번호는 1부터이고, 없어도 됩니다(없으면 그 번호 안에서 점수로 고릅니다).");
  out.push("");
  out.push(`- 낱말·뜻 출처: ${source === "db" ? "운영 DB phoneme_content_items(숨김 제외, 키는 legacy_id)" : "옛 단어표 content/reference/*.json"}`);
  if (source === "db") out.push(`- legacy_id가 없어 넣지 않은 DB 낱말 ${skipped.length}개: ${skipped.map((row) => `${row.word}(${row.id})`).join(", ") || "없음"}`);
  out.push(`- 전체 ${rows.length}개 · draft ${count("draft")} · needs_review ${count("needs_review")} · approved ${count("approved")}`);
  out.push(`- 기초사전에 없던 낱말 ${missingKr.length}개: ${missingKr.join(", ") || "없음"}`);
  out.push(`- 표준국어대사전에 없던 낱말 ${missingSt.length}개: ${missingSt.join(", ") || "없음"}`);
  out.push("");
  out.push("needs_review를 먼저, 그다음 draft 순서로 적었어요. 점수는 우리 뜻(gloss)과 사전 뜻풀이의 글자 겹침(0~1)이고, 표준국어대사전은 원어가 같으면 0.2를 더했어요.");
  out.push("");
  const ordered = [...rows].sort((a, b) => {
    const rank = (row: Built) => (row.entry.status === "needs_review" ? 0 : row.entry.status === "draft" ? 1 : 2);
    return rank(a) - rank(b);
  });
  for (const row of ordered) {
    const { target, entry } = row;
    out.push(`## ${target.word} · \`${target.id}\` · ${entry.status}`);
    out.push("");
    out.push(`- 우리 단어표: 품사 ${target.pos || "(없음)"} · 뜻 ${target.gloss || "(없음)"}`);
    if (row.kept) {
      out.push("- 이미 approved라 다시 고르지 않았어요.");
      out.push("");
      continue;
    }
    out.push(`- 고른 까닭: ${entry.reviewNote}`);
    const kr = entry.krdict;
    out.push(
      kr
        ? `- 기초사전 고름: ${kr.target_code} (${target.word}${kr.sup_no || ""}, ${kr.pos}, ${kr.grade || "등급 없음"}${kr.origin ? `, ${kr.origin}` : ""}) 뜻 ${kr.sense_order}: ${kr.definition}`
        : "- 기초사전 고름: 없음",
    );
    if (kr) {
      out.push(`  - ru: ${kr.translations.ru ? `${kr.translations.ru.word} — ${short(kr.translations.ru.definition)}` : "(없음)"}`);
      out.push(`  - en: ${kr.translations.en ? `${kr.translations.en.word} — ${short(kr.translations.en.definition)}` : "(없음)"}`);
    }
    const krOthers = row.kr?.others ?? [];
    if (krOthers.length > 0) {
      out.push("  - 다른 후보:");
      for (const other of krOthers) {
        const sense = other.item.senses[other.senseIndex];
        out.push(`    - ${other.item.target_code} (${other.item.pos}, ${other.item.grade || "등급 없음"}${other.item.origin ? `, ${other.item.origin}` : ""}) 점수 ${other.score}: ${cell(short(sense?.definition ?? ""))}`);
      }
    }
    const st = entry.stdict;
    out.push(
      st
        ? `- 표준국어대사전 고름: ${st.target_code} (${target.word}${st.sup_no ? String(st.sup_no).padStart(2, "0") : ""}, ${st.pos}${st.origin ? `, ${st.origin}` : ""}${st.pronunciation ? `, [${st.pronunciation}]` : ""}): ${st.definition}`
        : "- 표준국어대사전 고름: 없음",
    );
    const stOthers = row.st?.others ?? [];
    if (stOthers.length > 0) {
      out.push("  - 다른 후보:");
      for (const other of stOthers) {
        const sense = other.candidate.view?.senses[other.senseIndex];
        out.push(`    - ${other.candidate.item.target_code} (${sense?.pos ?? other.candidate.item.pos}${other.candidate.item.origin ? `, ${other.candidate.item.origin}` : ""}) 점수 ${other.score}: ${cell(short(sense?.definition ?? other.candidate.item.definition))}`);
      }
    }
    out.push("");
  }
  return `${out.join("\n")}\n`;
}

async function candidatesMain() {
  const current = readJsonFile<DictFile>(entriesPath);
  if (!current) {
    console.error("entries.json이 없어요. 먼저 npm run dict:fetch를 돌려 주세요.");
    process.exit(1);
  }
  const words = Object.values(current.entries).filter((entry) => entry.status !== "approved").map((entry) => entry.word);
  const count = await writeCandidates(words);
  log(`후보 정리함: 승인 전 낱말 ${count}개${offline ? " · 네트워크 없이" : ""} · 이번 호출 ${calls}번 · 새로 받은 원본 ${fetched}개`);
}

/** 대역어만 채우기: 기초사전 검색 한 번(낱말마다)으로 es·fr 칸만 채운다. 중간에 실패하면 파일을 바꾸지 않는다. */
async function translationsMain() {
  const current = readJsonFile<DictFile>(entriesPath);
  const currentCandidates = readJsonFile<DictCandidatesFile>(candidatesPath);
  if (!current || !currentCandidates) {
    console.error("entries.json과 candidates.json이 있어야 해요.");
    process.exit(1);
  }
  const words = [
    ...new Set([
      ...Object.values(current.entries).filter((entry) => entry.krdict).map((entry) => entry.word),
      ...Object.keys(currentCandidates.words),
    ]),
  ];
  log(`[대역어만] 기초사전 낱말 ${words.length}개${offline ? " · 네트워크 없이" : ""}`);
  const itemsByWord = new Map<string, KrItem[]>();
  for (const word of words) {
    try {
      const items = await krSearch(word, "krdict-es-fr");
      if (items) itemsByWord.set(word, items);
    } catch (error) {
      console.error(redact(error instanceof Error ? error.message : String(error), secrets));
      console.error(`멈췄어요. entries.json·candidates.json은 바꾸지 않았어요. 받은 원본 ${fetched}개는 남겨 두었고 다시 돌리면 이어서 받아요.`);
      process.exit(1);
    }
  }
  const merged = mergeKrTranslations(current, currentCandidates, itemsByWord);
  writeFileSync(entriesPath, `${JSON.stringify(merged.entries, null, 2)}\n`);
  writeFileSync(candidatesPath, `${JSON.stringify(merged.candidates, null, 2)}\n`);
  log(
    `es·fr 채움: entries ${merged.stats.entriesFilled}개 · candidates 뜻 ${merged.stats.candidateSensesFilled}개 · 같은 번호를 못 찾은 항목 ${merged.stats.entriesUnmatched.length}개 · 이번 호출 ${calls}번 · 새로 받은 원본 ${fetched}개`,
  );
  for (const id of merged.stats.entriesUnmatched) log(`못 찾음(그대로 둠): ${id} ${current.entries[id]?.word ?? ""}`);
}

async function main() {
  if (translationsOnly) return translationsMain();
  if (candidatesOnly) return candidatesMain();
  let targets: DictTarget[];
  let skipped: DbSkippedWord[] = [];
  if (source === "json") {
    targets = dictTargets();
  } else {
    try {
      const loaded = await dictTargetsFromDb();
      targets = loaded.targets;
      skipped = loaded.skipped;
      log(`DB에서 낱말을 읽었어요: 사전 대상 ${targets.length}개 · 숨김이라 뺀 낱말 ${loaded.hidden}개 · legacy_id가 없어 뺀 낱말 ${skipped.length}개`);
      for (const row of skipped) log(`legacy_id 없음(넣지 않음): ${row.word} · ${row.group} · ${row.stage} · ${row.id}`);
    } catch (error) {
      if (!(error instanceof DictDbError)) throw error;
      console.error(redact(error.message, secrets));
      console.error("멈췄어요. 옛 단어표(JSON)로 넘어가지 않았어요. entries.json은 바꾸지 않았어요.");
      process.exit(1);
    }
  }
  const previous = readJsonFile<DictFile>(entriesPath);
  const picks = readJsonFile<Picks>(picksPath) ?? {};
  // 차례는 지난 entries.json을 따른다(검토할 때 diff가 뜻 바뀐 곳만 보이게). 새 낱말은 읽은 차례대로 뒤에 붙인다.
  const previousOrder = new Map(Object.keys(previous?.entries ?? {}).map((id, index) => [id, index] as const));
  const orderOf = (id: string) => previousOrder.get(id) ?? Number.MAX_SAFE_INTEGER;
  targets = targets.map((row, index) => ({ row, index })).sort((x, y) => orderOf(x.row.id) - orderOf(y.row.id) || x.index - y.index).map(({ row }) => row);
  log(`[${source}] 대상 낱말 ${targets.length}개(서로 다른 표기 ${new Set(targets.map((row) => row.word)).size}개)${offline ? " · 네트워크 없이" : ""}`);
  const rows: Built[] = [];
  let fatal: string | null = null;
  for (const target of targets) {
    try {
      rows.push(await build(target, picks, previous));
    } catch (error) {
      fatal = redact(error instanceof Error ? error.message : String(error), secrets);
      break;
    }
  }
  if (fatal) {
    // 키 문제처럼 더 부르면 안 되는 오류: 받은 원본은 남기고, 정리 파일은 바꾸지 않는다.
    console.error(fatal);
    console.error(`멈췄어요. 이번에 받은 원본 ${fetched}개는 남겨 두었고 다시 돌리면 이어서 받아요.`);
    process.exit(1);
  }
  const generatedAt = new Date().toISOString();
  const file: DictFile = {
    schemaVersion: 1,
    generatedAt,
    note: "npm run dict:fetch로 만든 사전 풀이 자료. 사람이 review.md를 보고 맞는 항목만 status를 approved로 바꾼다. 학습자에게는 approved만 보인다.",
    sources: {
      krdict: {
        name: "국립국어원 한국어기초사전",
        site: "https://krdict.korean.go.kr",
        license: DICT_ATTRIBUTION.license,
        licenseUrl: DICT_ATTRIBUTION.licenseUrl,
        policyUrl: "https://krdict.korean.go.kr/kor/kboardPolicy/copyRightTermsInfo",
      },
      stdict: {
        name: "국립국어원 표준국어대사전",
        site: "https://stdict.korean.go.kr",
        license: DICT_ATTRIBUTION.license,
        licenseUrl: DICT_ATTRIBUTION.licenseUrl,
        policyUrl: "https://kdict.korean.go.kr/info/copyright",
      },
    },
    entries: Object.fromEntries(rows.map((row) => [row.target.id, row.entry])),
  };
  mkdirSync(dictDir, { recursive: true });
  writeFileSync(entriesPath, `${JSON.stringify(file, null, 2)}\n`);
  writeFileSync(reviewPath, reviewMarkdown(rows, generatedAt, skipped));
  await writeCandidates(rows.filter((row) => row.entry.status !== "approved").map((row) => row.entry.word));
  const count = (status: string) => rows.filter((row) => row.entry.status === status).length;
  const failures = rows.filter((row) => row.failure);
  log(`정리함 ${rows.length}개 · draft ${count("draft")} · needs_review ${count("needs_review")} · approved ${count("approved")} · 이번 호출 ${calls}번 · 새로 받은 원본 ${fetched}개`);
  if (failures.length > 0) {
    for (const row of failures) log(`받기 실패 ${row.target.id} ${row.target.word}: ${row.failure}`);
    process.exit(1);
  }
}

main().catch((error: unknown) => {
  console.error(redact(error instanceof Error ? error.message : String(error), secrets));
  process.exit(1);
});
