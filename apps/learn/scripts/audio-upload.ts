// 음원을 R2(haeon-sori-audio)에 올리고 DB(phoneme_audio_assets)에 기록한다. R2 manifest.json은 덮어쓰지 않는다.
//   npm run audio:upload                 (초안으로 등록, 이미 있는 동일 해시 승인 상태는 유지)
//   npm run audio:upload -- --approve    (올린 음원을 approved로 표시)
//   npm run audio:upload -- --dry-run    (인코딩·업로드·DB 쓰기 없이 묶음별 현황만 확인)
//   npm run audio:upload -- --dry-run --source json  (예전 기준 JSON 표로 현황만 확인)
// 대상 id는 운영 DB 작업 표(숨김 제외)에서 정하고, DB를 못 읽으면 멈춘다.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { syllableAudioBase } from "../content/core-table.ts";
import { COURSE_ORDER, type GroupId } from "../content/course-order.ts";
import { PRACTICE_VOICES, voicedAudioId } from "../content/practice-voices.ts";
import type { SoundReadings } from "../content/sound-reading.ts";
import {
  audioBaseOf,
  exampleSlots,
  isExtraExampleAudioId,
  sentenceReadingBase,
  snapshotWordAudioBase,
  type SnapshotStageZero,
  type SnapshotWord,
} from "../content/snapshot.ts";
import { turnsAudioId } from "../content/tts/batch-plan.ts";
import type { ContentItemRow, ContentRepo, NewAudioAssetInput } from "../server/content/repo.ts";
import { createSupabaseContentRepo } from "../server/content/supabase-repo.ts";
import { TtsSourceError, loadTtsSource, sourceKindFromArgs } from "./tts-source.ts";
import { createRawAudio, type AudioMeta } from "../server/preview/audio.ts";
import { allContentAudioIds } from "../server/preview/audio-ids.ts";
import { parseR2AudioMeta } from "./content-seed.ts";

const BUCKET = "haeon-sori-audio";
const BITRATE = 96000;
const KEYS_DIR = "I:/내 드라이브/_keys";
const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export type GroupAudioSummary = {
  groupId: GroupId;
  total: number;
  present: number;
};

export type UploadCandidateEntry = {
  audioId: string;
  objectKey: string;
  bytes: number;
  durationMs: number | null;
  meta: AudioMeta | null;
};

function groupAudioIds(
  groupId: GroupId,
  words: readonly Pick<SnapshotWord, "id" | "entryId" | "word" | "example" | "extraExamples" | "groupId" | "stage">[],
  stage0: readonly Pick<SnapshotStageZero, "groupId" | "stimulus" | "word" | "kind">[],
): string[] {
  const groupWords = words.filter((w) => w.groupId === groupId);
  const groupStage0 = stage0.filter((row) => row.groupId === groupId);
  const bases = new Set<string>();
  const ids = new Set<string>();

  for (const row of groupStage0) {
    if (row.kind === "pseudoword" || !row.word || row.stimulus !== row.word) {
      bases.add(syllableAudioBase(row.stimulus));
    } else {
      const matched = groupWords.find((w) => w.word === row.word);
      bases.add(matched ? snapshotWordAudioBase(matched) : `word-0-${row.word}`);
    }
  }
  for (const word of groupWords) {
    bases.add(snapshotWordAudioBase(word));
    for (const slot of exampleSlots(word)) bases.add(slot.audioBase);
    if (groupId === "j_ch_jj" && word.stage === "Stage 1" && word.entryId !== null) {
      ids.add(`word-Stage1-${word.entryId}-${word.word}`);
      if (word.example) ids.add(`sentence-Stage1-${word.entryId}-${word.word}`);
    }
  }
  for (const base of bases) {
    ids.add(base);
    for (const voice of PRACTICE_VOICES) {
      ids.add(voicedAudioId(base, voice.key));
      if (base.startsWith("sentence-")) ids.add(turnsAudioId(voicedAudioId(base, voice.key)));
    }
  }
  return [...ids];
}

export function summarizeGroupAudio(
  words: readonly Pick<SnapshotWord, "id" | "entryId" | "word" | "example" | "extraExamples" | "groupId" | "stage">[],
  stage0: readonly Pick<SnapshotStageZero, "groupId" | "stimulus" | "word" | "kind">[],
  presentIds: ReadonlySet<string> | readonly string[],
): GroupAudioSummary[] {
  const present = presentIds instanceof Set ? presentIds : new Set(presentIds);
  return COURSE_ORDER.map((groupId) => {
    const ids = groupAudioIds(groupId, words, stage0);
    return {
      groupId,
      total: ids.length,
      present: ids.filter((id) => present.has(id)).length,
    };
  });
}

/**
 * 지금 저장된 실제 발음과 다르게 만든 파일이면 참. 이런 파일은 올리지 않는다.
 * 올리면(특히 --approve) 화면에서 발음을 고쳐 다시 만든 음성이 옛 소리로 돌아간다.
 */
export function hasOutdatedReading(audioId: string, meta: AudioMeta | null, readings: SoundReadings): boolean {
  // 옛 이름 파일(word-Stage1-1871-모자)도 지금 이름(word-1871-모자)으로 저장한 발음을 찾는다.
  const base = audioBaseOf(audioId).replace(/^(word|sentence)-Stage1-/, "$1-");
  if (base.startsWith("sentence-")) {
    // 1번 예문의 발음은 글자까지 붙인 이름으로 저장한다. 글자를 모르는 파일은 발음을 저장한 예문이 있으면 올리지 않는다.
    if (!meta?.text && !isExtraExampleAudioId(base)) return [...readings.keys()].some((key) => key.startsWith(`${base}-x`));
    return (meta?.reading ?? null) !== (readings.get(sentenceReadingBase(base, meta?.text ?? "")) ?? null);
  }
  return (meta?.reading ?? null) !== (readings.get(base) ?? null);
}

export function buildUploadAssetInputs(input: {
  items: ReadonlyArray<Pick<ContentItemRow, "id" | "entryId" | "word" | "example" | "groupId"> & { extraExamples?: string[] }>;
  entries: readonly UploadCandidateEntry[];
  approve: boolean;
  nowIso: string;
}): { assets: NewAudioAssetInput[]; onConflict: "ignore" | "merge" } {
  const baseToItemIds = new Map<string, string[]>();
  const linkBase = (base: string, itemId: string) => {
    const list = baseToItemIds.get(base);
    if (list) list.push(itemId);
    else baseToItemIds.set(base, [itemId]);
  };
  for (const item of input.items) {
    linkBase(snapshotWordAudioBase(item), item.id);
    for (const slot of exampleSlots(item)) linkBase(slot.audioBase, item.id);
  }

  const assets: NewAudioAssetInput[] = input.entries.map(({ audioId, objectKey, bytes, durationMs, meta }) => {
    const parsed = parseR2AudioMeta(audioId, {
      file: objectKey,
      bytes,
      durationMs,
      type: "audio/mp4",
      meta,
    });
    const linked = baseToItemIds.get(parsed.normalizedBase);
    const itemId = linked && linked.length === 1 ? (linked[0] ?? null) : null;
    return {
      audioId,
      itemId,
      kind: parsed.kind,
      voiceKey: parsed.voiceKey,
      storage: "r2",
      objectKey,
      mime: "audio/mp4",
      bytes,
      durationMs,
      sha256: meta?.sha256 ?? "",
      status: input.approve ? "approved" : "draft",
      stale: false,
      source: "pc_batch",
      model: meta?.model ?? "",
      stylePrompt: meta?.stylePrompt ?? null,
      ...(meta?.reading ? { settings: { reading: meta.reading } } : {}),
      text: meta?.text ?? "",
      generatedAt: meta?.generatedAt || null,
      reviewedBy: null,
      reviewedAt: input.approve ? input.nowIso : null,
    };
  });

  return {
    assets,
    onConflict: input.approve ? "merge" : "ignore",
  };
}

function readKeyFile(filename: string): string {
  try {
    const path = join(KEYS_DIR, filename);
    if (!existsSync(path)) return "";
    return readFileSync(path, "utf8").replace(/^\uFEFF/, "").trim();
  } catch {
    return "";
  }
}

function resolveRepo(): ContentRepo | null {
  const dbUrl = (process.env.LEARN_DB_URL ?? "").trim() || readKeyFile("supabase_url.txt");
  const secretKey = (process.env.LEARN_DB_SECRET_KEY ?? "").trim() || readKeyFile("supabase_secret_key.txt");
  return dbUrl && secretKey ? createSupabaseContentRepo({ url: dbUrl, secretKey }) : null;
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function wrangler(params: string[], quiet = true) {
  const run = spawnSync(process.platform === "win32" ? "npx.cmd" : "npx", ["wrangler", ...params], {
    cwd: appRoot,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  if (run.status !== 0 && !quiet) process.stderr.write(run.stderr ?? "");
  return run;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = args.has("--dry-run");
  const approve = args.has("--approve");
  const rawDir = process.env.LEARN_AUDIO_DIR?.trim() || join(appRoot, "audio", "raw");
  const cacheDir = join(appRoot, "audio", "packed");
  mkdirSync(cacheDir, { recursive: true });

  // 업로드 대상 id는 운영 DB 작업 표(숨김 제외, draft·approved)로 정한다. DB를 못 읽으면 JSON으로 넘어가지 않고 멈춘다.
  // 예전 JSON 표로 현황만 보려면 --dry-run --source json.
  let source;
  try {
    const kind = sourceKindFromArgs(process.argv);
    source = await loadTtsSource(kind, kind === "db" ? resolveRepo() : null);
  } catch (error) {
    if (!(error instanceof TtsSourceError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
  if (source.kind === "json" && !dryRun) {
    console.error("--source json is for dry runs only. Live upload needs the content DB.");
    process.exit(1);
  }
  const repo = source.repo;
  const dbItems: ContentItemRow[] = source.items;
  const words: SnapshotWord[] = source.snapshot.items;
  const stage0: SnapshotStageZero[] = source.snapshot.stage0;
  const existingR2Keys = new Set<string>();
  for (const asset of source.assets) {
    if (asset.storage === "r2" && asset.objectKey) existingR2Keys.add(asset.objectKey);
  }
  console.log(source.kind === "db" ? `source: content DB (${words.length} words)` : "source: reference JSON (--source json)");

  const ids = allContentAudioIds(words, stage0);
  const raw = createRawAudio(rawDir, ids, "upload");
  // --only word-pair- : id가 이 글자로 시작하는 음원만 올린다(예: 새로 만든 비교 낱말만 승인으로 올릴 때).
  const onlyIndex = process.argv.indexOf("--only");
  const onlyPrefix = onlyIndex >= 0 ? (process.argv[onlyIndex + 1] ?? "").trim() : "";
  if (onlyIndex >= 0 && !onlyPrefix) {
    console.error("--only needs an id prefix, e.g. --only word-pair-");
    process.exit(1);
  }
  const files = ids.filter((id) => (!onlyPrefix || id.startsWith(onlyPrefix)) && existsSync(join(rawDir, `${id}.wav`)));
  if (onlyPrefix) console.log(`only ids starting with ${onlyPrefix}`);
  const outdated = new Set(files.filter((id) => hasOutdatedReading(id, raw.meta(id), source.readings)));
  if (outdated.size > 0) console.log(`skipping ${outdated.size} files made with another reading: ${[...outdated].join(", ")}`);
  const present = files.filter((id) => !outdated.has(id));
  const sourceHash = new Map<string, string>();
  const pending: string[] = [];

  for (const id of present) {
    const hash = sha256(readFileSync(join(rawDir, `${id}.wav`)));
    sourceHash.set(id, hash);
    const cached = join(cacheDir, `${hash}-${BITRATE}.m4a`);
    if (!existsSync(cached)) pending.push(`${join(rawDir, `${id}.wav`)}\t${cached}`);
  }

  const groups = summarizeGroupAudio(words, stage0, present);
  console.log(`audio: ${present.length} of ${ids.length} ids in ${rawDir}; ${pending.length} to encode`);
  console.log(`groups: ${groups.map((g) => `${g.groupId} ${g.present}/${g.total}`).join(", ")}`);
  console.log(`db R2 keys known: ${existingR2Keys.size}; mode: ${approve ? "approved" : "draft"}`);

  if (dryRun) {
    console.log("dry run: nothing encoded, uploaded, or written to DB");
    return;
  }

  if (!repo) {
    console.error("LEARN_DB_URL and LEARN_DB_SECRET_KEY are required for live upload.");
    process.exit(1);
  }

  if (pending.length > 0) {
    if (process.platform !== "win32") {
      console.error("m4a encoding uses the Windows built-in encoder. Run this on Windows.");
      process.exit(1);
    }
    const listPath = join(cacheDir, ".encode-list.txt");
    writeFileSync(listPath, pending.join("\n"), "utf8");
    try {
      const run = spawnSync(
        "powershell",
        ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(appRoot, "scripts", "encode-m4a.ps1"), "-List", listPath, "-Bitrate", String(BITRATE)],
        { stdio: "inherit" },
      );
      if (run.status !== 0) {
        console.error("m4a encoding failed");
        process.exit(1);
      }
    } finally {
      rmSync(listPath, { force: true });
    }
  }

  const toUpload = new Map<string, string>();
  const entries: UploadCandidateEntry[] = [];
  for (const id of present) {
    const cached = join(cacheDir, `${sourceHash.get(id)}-${BITRATE}.m4a`);
    const bytes = readFileSync(cached);
    if (bytes.length === 0) throw new Error(`empty m4a for ${id}`);
    const key = `a/${sha256(bytes).slice(0, 32)}.m4a`;
    if (!existingR2Keys.has(key)) toUpload.set(key, cached);
    const info = raw.info(id);
    entries.push({
      audioId: id,
      objectKey: key,
      bytes: bytes.length,
      durationMs: info?.durationMs ?? null,
      meta: raw.meta(id),
    });
  }

  console.log(`upload: ${toUpload.size} new R2 objects`);
  if (toUpload.size > 0) {
    const listPath = join(cacheDir, ".bulk-list.json");
    writeFileSync(listPath, JSON.stringify([...toUpload].map(([key, file]) => ({ key, file }))), "utf8");
    try {
      // r2 bulk put은 비대화 실행에서도 Basin Catalog 확인 질문을 건너뛰도록 --force가 필요하다(pages deploy와 별개).
      const bulk = wrangler(["r2", "bulk", "put", BUCKET, "--filename", listPath, "--content-type", "audio/mp4", "--remote", "--force"], false);
      if (bulk.status !== 0) {
        console.error("file upload failed. DB was not changed; run again to continue.");
        process.exit(1);
      }
      console.log(`  uploaded ${toUpload.size} files`);
    } finally {
      rmSync(listPath, { force: true });
    }
  }

  const plan = buildUploadAssetInputs({
    items: dbItems,
    entries,
    approve,
    nowIso: new Date().toISOString(),
  });
  const changed = await repo.upsertAudioAssets(plan.assets, plan.onConflict);
  console.log(`db: upserted ${changed} of ${plan.assets.length} asset rows (onConflict=${plan.onConflict})`);
}

const isEntry = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isEntry) {
  void main();
}
