// 콘텐츠·음원·게시본·TTS 사용량 저장소 계약.
// 운영은 Supabase(phoneme_content_*, phoneme_audio_assets, phoneme_tts_usage), 시험은 메모리 구현을 쓴다.
import type { GroupId } from "../../content/course-order.ts";
import type { KrdictEntry, StdictEntry } from "../../content/dict.ts";
import type { ContentSnapshot, ContentStage, ContentSubstage, StageZeroContext } from "../../content/snapshot.ts";

export type ContentItemSource = "roadmap_seed" | "teacher";
export type ContentItemStatus = "draft" | "approved" | "hidden";

export type ContentItemRow = {
  id: string;
  legacyId: string | null;
  groupId: GroupId;
  stage: ContentStage;
  substage: ContentSubstage;
  consonant: string;
  word: string;
  entryId: number | null;
  pos: string;
  gloss: string;
  scene: string;
  example: string;
  /** 예문 2~5번(최대 4개). 1번은 example */
  extraExamples: string[];
  related: string;
  note: string;
  sortOrder: number;
  source: ContentItemSource;
  status: ContentItemStatus;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type NewContentItemInput = {
  legacyId?: string | null;
  groupId: GroupId;
  stage: ContentStage;
  substage: ContentSubstage;
  consonant: string;
  word: string;
  entryId?: number | null;
  pos?: string;
  gloss?: string;
  scene?: string;
  example?: string;
  extraExamples?: string[];
  related?: string;
  note?: string;
  sortOrder?: number;
  source: ContentItemSource;
  status: ContentItemStatus;
  createdBy: string | null;
};

export type ContentItemPatch = Partial<
  Pick<
    ContentItemRow,
    "stage" | "substage" | "consonant" | "word" | "pos" | "gloss" | "scene" | "example" | "extraExamples" | "related" | "note" | "sortOrder" | "status"
  >
>;

export type ContentItemVersionRow = {
  id: string;
  itemId: string;
  version: number;
  snapshot: Record<string, unknown>;
  changedFields: string[];
  reason: string | null;
  editedBy: string | null;
  createdAt: string;
};

export type StageZeroRow = {
  id: string;
  groupId: GroupId;
  consonant: string;
  stimulus: string;
  word: string | null;
  context: StageZeroContext;
  kind: "pseudoword" | "cell";
  sortOrder: number;
};

export type NewStageZeroInput = Omit<StageZeroRow, "id">;

export type AudioAssetKind = "pseudo" | "syllable" | "word" | "sentence" | "sentence_turns" | "audition";
export type AudioAssetStatus = "draft" | "approved" | "rejected" | "superseded";
export type AudioAssetSource = "import" | "pc_batch" | "ui_single";

export type AudioAssetRow = {
  id: string;
  audioId: string;
  itemId: string | null;
  kind: AudioAssetKind;
  voiceKey: string;
  storage: "r2" | "local";
  objectKey: string;
  mime: string;
  bytes: number;
  durationMs: number | null;
  sha256: string;
  status: AudioAssetStatus;
  stale: boolean;
  source: AudioAssetSource;
  model: string;
  stylePrompt: string | null;
  settings: Record<string, unknown>;
  text: string;
  generatedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
};

export type NewAudioAssetInput = Omit<AudioAssetRow, "id" | "createdAt" | "reviewedBy" | "reviewedAt" | "settings"> & {
  settings?: Record<string, unknown>;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
};

export type ContentReleaseRow = {
  id: string;
  seq: number;
  releasedBy: string | null;
  releasedAt: string;
  note: string | null;
  itemCount: number;
  audioCount: number;
  snapshot: ContentSnapshot;
};

export type TtsUsageRow = {
  id: string;
  at: string;
  quotaDay: string;
  source: "ui_single" | "pc_batch";
  voiceKey: string;
  kind: string;
  itemId: string | null;
  ok: boolean;
  errorCode: string | null;
};

export type TtsUsageSummary = {
  total: number;
  uiSingle: number;
  pcBatch: number;
};

/** 승인된 음성을 다시 만들 칸 표시(콘텐츠 운영 화면의 ⟳). 다시 만들면 지운다. */
export type ReplaceMarkKind = "word" | "sentence" | "sentence_turns";

export type ReplaceMarkRow = {
  id: string;
  /** 단어표 단어. 비교 낱말이면 null */
  itemId: string | null;
  /** 단어 카드 비교 낱말(word-pair- 음원) 또는 Stage 0 소리의 음원 이름(예: pw-아자). 단어표 단어면 "" */
  partnerWord: string;
  kind: ReplaceMarkKind;
  exampleIndex: number;
  voiceKey: string;
  markedBy: string | null;
  createdAt: string;
};

export type ReplaceMarkTarget = Pick<ReplaceMarkRow, "itemId" | "partnerWord" | "kind" | "exampleIndex" | "voiceKey">;

/** 사전 검수 화면에서 승인한 사전 풀이(낱말 하나에 하나). 다음 내보내기 때 게시본에 들어간다. 승인 취소하면 지운다. */
export type DictReviewCard = { krdict: KrdictEntry | null; stdict: StdictEntry | null };

export type DictReviewRow = {
  itemId: string;
  /** 승인할 때의 낱말. 낱말을 고치면 이 승인은 쓰지 않는다. */
  word: string;
  krdictCode: number | null;
  krdictSense: number | null;
  stdictCode: number | null;
  stdictSense: number | null;
  card: DictReviewCard;
  decidedBy: string | null;
  decidedAt: string;
};

export type NewDictReviewInput = Omit<DictReviewRow, "decidedAt">;

/** 음성 모델에 글자 대신 보낼 실제 발음(content/sound-reading.ts). 글자 그대로 읽는 소리는 행이 없다. */
export type SoundReadingRow = {
  /** 목소리를 뺀 음원 이름(word-1871-모자, word-pair-신다, pw-아자) */
  audioBase: string;
  /** 저장할 때의 글자(표를 볼 때 참고용) */
  word: string;
  reading: string;
  updatedBy: string | null;
  updatedAt: string;
};

export type ContentProposalKind = "fill" | "cleanup";
export type ContentProposalStatus = "pending" | "applied" | "dismissed";
export type ContentProposalFields = Partial<
  Pick<ContentItemRow, "pos" | "gloss" | "scene" | "example" | "related" | "note">
>;

export type ContentProposalRow = {
  id: string;
  itemId: string;
  kind: ContentProposalKind;
  fields: ContentProposalFields;
  sense: string;
  flags: string[];
  source: "ai_draft";
  model: string;
  promptVersion: string;
  status: ContentProposalStatus;
  createdAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
};

export type NewContentProposalInput = {
  itemId: string;
  kind: ContentProposalKind;
  fields: ContentProposalFields;
  sense: string;
  flags: string[];
  source?: "ai_draft";
  model: string;
  promptVersion: string;
};

/** 콘텐츠 화면과 게시 현황이 보는 칸만 담은 음원 줄. 글자·지시문·해시처럼 큰 칸은 없다. */
export type AudioAssetSummary = Pick<
  AudioAssetRow,
  | "id"
  | "audioId"
  | "itemId"
  | "kind"
  | "voiceKey"
  | "durationMs"
  | "status"
  | "stale"
  | "source"
  | "generatedAt"
  | "reviewedAt"
  | "createdAt"
>;

export type ContentRepo = {
  kind: "memory" | "supabase";

  listItems(filter?: { groupId?: GroupId; includeHidden?: boolean }): Promise<ContentItemRow[]>;
  getItem(id: string): Promise<ContentItemRow | null>;
  createItem(input: NewContentItemInput): Promise<ContentItemRow>;
  updateItem(
    id: string,
    patch: ContentItemPatch,
    versionInfo: {
      changedFields: string[];
      reason: string | null;
      editedBy: string | null;
      /** 단어 행 밖에 있지만 판 기록에 함께 남길 값(실제 발음) */
      extraSnapshot?: Record<string, unknown>;
    },
  ): Promise<{ item: ContentItemRow; version: ContentItemVersionRow } | null>;
  listItemVersions(itemId: string): Promise<ContentItemVersionRow[]>;

  listStageZero(groupId?: GroupId): Promise<StageZeroRow[]>;

  listAudioAssets(filter?: { audioId?: string; status?: AudioAssetStatus }): Promise<AudioAssetRow[]>;
  /** 지금 쓰는(초안·승인) 음원만 가볍게. 음원이 수천 줄이라 화면을 그릴 때는 이것을 쓴다. */
  listActiveAudio(): Promise<AudioAssetSummary[]>;
  getAudioAsset(id: string): Promise<AudioAssetRow | null>;
  insertAudioAsset(input: NewAudioAssetInput): Promise<AudioAssetRow>;
  upsertAudioAssets(inputs: NewAudioAssetInput[], onConflict?: "ignore" | "merge"): Promise<number>;
  markAudioStale(filter: {
    itemIds?: string[];
    audioIds?: string[];
    kinds?: AudioAssetKind[];
    attachItemId?: string | null;
    /** 1번 예문만 다시 만들 때. 2~5번(`-x` 해시) 음원은 그대로 둔다. */
    excludeExtraExamples?: boolean;
  }): Promise<number>;
  supersedeDrafts(audioId: string): Promise<number>;
  reviewAudioAsset(id: string, status: "approved" | "rejected", reviewedBy: string): Promise<AudioAssetRow | null>;

  latestRelease(): Promise<ContentReleaseRow | null>;
  /** 최신 게시본의 판 번호만(스냅샷 본문 없이). 게시본 캐시가 판이 바뀌었는지 가볍게 확인할 때 쓴다. 없으면 null. */
  latestReleaseSeq?(): Promise<number | null>;
  createRelease(input: {
    releasedBy: string | null;
    note: string | null;
    snapshot: ContentSnapshot;
    itemCount: number;
    audioCount: number;
  }): Promise<ContentReleaseRow>;

  recordTtsUsage(input: Omit<TtsUsageRow, "id" | "at"> & { at?: string }): Promise<void>;
  ttsUsageSummary(quotaDay: string): Promise<TtsUsageSummary>;

  seedItems(items: NewContentItemInput[]): Promise<number>;
  seedStageZero(rows: NewStageZeroInput[]): Promise<number>;

  listProposals(filter?: { status?: ContentProposalStatus; itemId?: string }): Promise<ContentProposalRow[]>;
  getProposal(id: string): Promise<ContentProposalRow | null>;
  insertProposals(inputs: NewContentProposalInput[]): Promise<{ inserted: number; skipped: number }>;
  decideProposal(
    id: string,
    status: "applied" | "dismissed",
    decidedBy: string | null,
  ): Promise<ContentProposalRow | null>;

  listReplaceMarks(): Promise<ReplaceMarkRow[]>;
  /** 같은 칸이 이미 있으면 그대로 둔다 */
  addReplaceMark(target: ReplaceMarkTarget, markedBy: string | null): Promise<void>;
  removeReplaceMark(target: ReplaceMarkTarget): Promise<number>;
  clearReplaceMarks(): Promise<number>;

  listDictReviews(): Promise<DictReviewRow[]>;
  /** 같은 낱말의 승인이 있으면 새 내용으로 바꾼다 */
  saveDictReview(input: NewDictReviewInput): Promise<DictReviewRow>;
  deleteDictReview(itemId: string): Promise<number>;

  listSoundReadings(): Promise<SoundReadingRow[]>;
  /** 같은 음원의 발음이 있으면 새 것으로 바꾼다 */
  saveSoundReading(input: Omit<SoundReadingRow, "updatedAt">): Promise<void>;
  deleteSoundReading(audioBase: string): Promise<number>;
};

export function itemSnapshotRecord(item: ContentItemRow): Record<string, unknown> {
  return {
    id: item.id,
    legacyId: item.legacyId,
    groupId: item.groupId,
    stage: item.stage,
    substage: item.substage,
    consonant: item.consonant,
    word: item.word,
    entryId: item.entryId,
    pos: item.pos,
    gloss: item.gloss,
    scene: item.scene,
    example: item.example,
    extraExamples: item.extraExamples ?? [],
    related: item.related,
    note: item.note,
    sortOrder: item.sortOrder,
    source: item.source,
    status: item.status,
  };
}

export function normalizeProposalFields(raw: unknown): ContentProposalFields {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const out: ContentProposalFields = {};
  for (const key of ["pos", "gloss", "scene", "example", "related", "note"] as const) {
    const val = obj[key];
    if (typeof val === "string") out[key] = val;
    else if (key === "related" && Array.isArray(val)) out.related = val.map(String).join(", ");
  }
  return out;
}
