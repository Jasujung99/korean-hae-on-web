// 기본 맛보기 32개(성별 2 × 나이대 4 × 낭독 4, 조정 없음)를 미리 만들어 R2에 둔다.
// 화면의 목소리 단추는 만들어 둔 소리만 틀므로, 이 32개가 있으면 기본 목소리는 횟수 없이 바로 들린다.
//   npm run samples                 (폴더에 몇 개 있는지 보기. 만들지 않는다)
//   npm run samples -- --make 1     (없는 것 가운데 1개 만들어 폴더에 두기. 하루 요청 수를 쓴다)
//   npm run samples -- --upload     (폴더에 있는 소리를 R2에 올리기)
// 만든 소리는 .preview-data/samples/ 에 두고, 이미 있으면 다시 만들지 않는다. 키는 GEMINI_API_KEY 환경 변수에서만 읽는다.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createTtsCaller, sampleKey, wavFromResponse } from "../server/tts.ts";
import { wavSeconds } from "../shared/audio.ts";
import { SAMPLE_TEXT } from "../shared/text.ts";
import { AGES, describeRecipe, GENDERS, STYLES, type Recipe } from "../shared/voices.ts";

const BUCKET = "haeon-listen-audio";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const folder = join(root, ".preview-data");
/** 요청을 시작하는 간격. 1분 한도(10회)에 걸리지 않게 */
const GAP_MS = 7_000;

const recipes: Recipe[] = GENDERS.flatMap((_, g) => AGES.flatMap((_, a) => STYLES.map((_, s): Recipe => ({ g, a, s, adj: [0, 0, 0, 0] }))));
const rows = await Promise.all(recipes.map(async (recipe) => ({ key: await sampleKey(SAMPLE_TEXT, recipe), name: describeRecipe(recipe) })));
const fileOf = (key: string) => join(folder, key);

const wranglerBin = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin", "wrangler.js");

const args = process.argv.slice(2);
const at = args.indexOf("--make");
const count = at < 0 ? 0 : Number(args[at + 1]);
if (at >= 0 && (!Number.isInteger(count) || count < 1)) throw new Error("--make needs a number, e.g. --make 1");

const missing = rows.filter((row) => !existsSync(fileOf(row.key)));
console.log(`script: ${SAMPLE_TEXT}`);
console.log(`in folder: ${rows.length - missing.length} of ${rows.length}`);

if (count > 0) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  // 서버 앱은 까닭을 숨기지만, 여기서는 실패한 까닭을 보여 준다(키는 가린다).
  const tts = createTtsCaller(apiKey, async (input, init) => {
    try {
      const response = await fetch(input, init);
      if (!response.ok) console.error(`HTTP ${response.status}: ${(await response.clone().text()).replaceAll(apiKey, "[KEY]").slice(0, 600)}`);
      return response;
    } catch (error) {
      console.error(`request failed: ${String((error as Error).cause ?? error).replaceAll(apiKey, "[KEY]")}`);
      throw error;
    }
  });
  let nextStart = 0;
  for (const row of missing.slice(0, count)) {
    await new Promise((done) => setTimeout(done, Math.max(0, nextStart - Date.now())));
    nextStart = Date.now() + GAP_MS;
    const result = await tts(SAMPLE_TEXT, recipes[rows.indexOf(row)]!);
    const wav = result.ok ? await wavFromResponse(result.response) : null;
    if (!wav) {
      // 실패도 횟수를 쓸 수 있으므로 되풀이하지 않고 멈춘다. 다시 실행하면 남은 것부터 만든다.
      console.error(`stopped at ${row.name}: ${result.ok ? "no audio" : result.error}`);
      process.exitCode = 3;
      break;
    }
    const file = fileOf(row.key);
    mkdirSync(dirname(file), { recursive: true });
    // 쓰다가 끊긴 파일이 다 만든 것처럼 남지 않게
    writeFileSync(`${file}.part`, wav);
    renameSync(`${file}.part`, file);
    console.log(`made ${row.name} (${wavSeconds(wav)?.toFixed(1)}s, ${Math.round(wav.length / 1024)}KB)`);
  }
}

if (args.includes("--upload")) {
  const ready = rows.filter((row) => existsSync(fileOf(row.key)));
  if (ready.length === 0) throw new Error("nothing to upload. run --make first");
  const listPath = join(folder, "samples-upload.json");
  writeFileSync(listPath, JSON.stringify(ready.map((row) => ({ key: row.key, file: fileOf(row.key) }))));
  // --force는 대화 없이 실행할 때 뜨는 카탈로그 확인만 건너뛴다. 같은 이름이면 덮어쓴다.
  const run = spawnSync(process.execPath, [wranglerBin, "r2", "bulk", "put", BUCKET, "--filename", listPath, "--content-type", "audio/wav", "--remote", "--force"], { cwd: root, encoding: "utf8" });
  if (run.status === 0) console.log(`uploaded ${ready.length}`);
  else {
    console.error(`upload failed. run again to continue.\n${run.stdout}${run.stderr}`);
    process.exitCode = 1;
  }
}
