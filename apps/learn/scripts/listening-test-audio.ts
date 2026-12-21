// 듣기 시험의 문장 음원을 만들고 R2의 tests/ 아래에 올린다.
//   npm run test:audio -- <시험.json>            요청 수만 보기
//   npm run test:audio -- <시험.json> --make     없는 음원 만들기(문장마다 요청 1건, GEMINI_API_KEY 필요)
//   npm run test:audio -- <시험.json> --upload   m4a로 바꿔 문제 파일과 함께 올리기
// 만든 파일은 audio/raw/tests/에 둔다(커밋하지 않음). 로컬 서버도 이 폴더를 읽는다. 문제 파일을 저장소에 넣지 않는다.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseListeningTest, testClipsKey, testFileKey, type TestClips, type TestSentence } from "../content/listening-test.ts";
import type { PracticeVoiceKey } from "../content/practice-voices.ts";
import { generateSingleTts } from "../server/content/tts-single.ts";
import { logPcTtsUsage } from "./tts-usage-log.ts";

const BUCKET = "haeon-sori-audio";
const DELAY_MS = 8000;
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rawDir = process.env.LEARN_AUDIO_DIR?.trim() || join(appRoot, "audio", "raw");

const args = process.argv.slice(2);
const source = args.find((arg) => !arg.startsWith("--"));
if (!source) {
  console.error("test file path is required");
  process.exit(1);
}
const raw = readFileSync(source, "utf8").replace(/^\uFEFF/, "");
const test = parseListeningTest(JSON.parse(raw));
const dir = join(rawDir, "tests", test.id);

/** 대화의 A만 남성 목소리, 나머지는 또렷한 여성 목소리 */
const voiceOf = (sentence: TestSentence): PracticeVoiceKey => (sentence.speaker === "A" ? "charon" : "erinome");
/** 문장이나 목소리가 바뀌면 이름도 바뀐다. 옛 음원을 잘못 쓰지 않는다. */
const nameOf = (sentence: TestSentence) =>
  `${sentence.clip}-${createHash("sha256").update(`${voiceOf(sentence)}|${sentence.spoken}`).digest("hex").slice(0, 10)}`;

const sentences = test.items.flatMap((item) => item.sentences);
const wavPath = (sentence: TestSentence) => join(dir, `${nameOf(sentence)}.wav`);

function clips(extension: "wav" | "m4a"): TestClips {
  return Object.fromEntries(
    sentences
      .filter((sentence) => existsSync(join(dir, `${nameOf(sentence)}.${extension}`)))
      .map((sentence) => [sentence.clip, { key: `tests/${test.id}/${nameOf(sentence)}.${extension}`, text: sentence.spoken }]),
  );
}

function writeLocal() {
  writeFileSync(join(rawDir, testFileKey(test.id)), raw);
  writeFileSync(join(rawDir, testClipsKey(test.id)), `${JSON.stringify({ clips: clips("wav") }, null, 2)}\n`);
}

async function make() {
  const apiKey = (process.env.GEMINI_API_KEY ?? "").trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  const missing = sentences.filter((sentence) => !existsSync(wavPath(sentence)));
  for (const [index, sentence] of missing.entries()) {
    if (index > 0) await new Promise((done) => setTimeout(done, DELAY_MS));
    const voiceKey = voiceOf(sentence);
    const result = await generateSingleTts({ text: sentence.spoken, kind: "sentence", voiceKey, apiKey });
    await logPcTtsUsage({ voiceKey, kind: "sentence", ok: result.ok, errorCode: result.ok ? null : result.errorCode });
    if (!result.ok) {
      writeLocal();
      throw new Error(`${sentence.clip}: ${result.errorCode}. Run again to continue.`);
    }
    writeFileSync(wavPath(sentence), result.bytes);
    console.log(`${sentence.clip} ${voiceKey} ${result.durationMs ?? "?"}ms`);
  }
}

function upload() {
  const missing = sentences.filter((sentence) => !existsSync(wavPath(sentence)));
  if (missing.length > 0) throw new Error(`missing audio: ${missing.map((row) => row.clip).join(", ")}`);
  const pending = sentences.map((row) => [wavPath(row), wavPath(row).replace(/wav$/, "m4a")]).filter(([, out]) => !existsSync(out!));
  if (pending.length > 0) {
    const list = join(dir, ".encode-list.txt");
    writeFileSync(list, pending.map((row) => row.join("\t")).join("\n"), "utf8");
    const run = spawnSync(
      "powershell",
      ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(appRoot, "scripts", "encode-m4a.ps1"), "-List", list],
      { stdio: "inherit" },
    );
    rmSync(list, { force: true });
    if (run.status !== 0) throw new Error("m4a encoding failed");
  }
  const packed = clips("m4a");
  const clipsFile = join(dir, "clips.upload.json");
  writeFileSync(clipsFile, JSON.stringify({ clips: packed }));
  // 음원을 먼저 올리고 목록과 문제를 나중에 올린다. 중간에 멈춰도 없는 음원을 가리키지 않는다.
  const files: [string, string, string][] = [
    ...Object.values(packed).map((row): [string, string, string] => [row.key, join(rawDir, row.key), "audio/mp4"]),
    [testClipsKey(test.id), clipsFile, "application/json"],
    [testFileKey(test.id), join(rawDir, testFileKey(test.id)), "application/json"],
  ];
  for (const [key, file, type] of files) {
    const run = spawnSync(
      "npx",
      ["wrangler", "r2", "object", "put", `${BUCKET}/${key}`, "--file", `"${file}"`, "--content-type", type, "--remote"],
      { cwd: appRoot, encoding: "utf8", shell: true },
    );
    if (run.status !== 0) throw new Error(`upload failed: ${key}\n${run.stderr}`);
    console.log(`uploaded ${key}`);
  }
}

mkdirSync(dir, { recursive: true });
const have = sentences.filter((sentence) => existsSync(wavPath(sentence))).length;
console.log(`${test.id}: ${test.items.length} items, ${test.answerCount} answers, audio ${have}/${sentences.length}`);
try {
  if (args.includes("--make")) await make();
  writeLocal();
  if (args.includes("--upload")) upload();
} catch (error) {
  console.error(error instanceof Error ? error.message : "failed");
  process.exit(1);
}
