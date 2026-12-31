// 학습 API의 요청·응답 모양. 서버와 화면이 같은 정의를 쓴다(화면은 type import만).
// 학습자는 개인 초대로 연결한 기기 세션(쿠키)으로, 교사는 교사 세션으로 서버가 정한다.

export type ConsonantKey = string;

export type ChoiceView = { key: ConsonantKey; text: string };

export type ItemView = {
  itemId: string;
  choices: ChoiceView[];
  audioRef: string | null;
  positionLabel: string;
  stage: string;
  slotKind: string;
  /** word: 낱말 대립쌍 / pseudo: 의사단어 */
  kind: ItemKind;
  /** Stage 안 출제 순서(낱말만) */
  step: 1 | 2 | 3 | null;
  stepLabel: string | null;
  /** 목표 자음이 든 음절(1부터)과 그 음절의 모음. 다른 음절·받침은 답을 드러낼 수 있어 보내지 않는다. */
  syllableIndex: number;
  vowel: string;
};

export type AnswerResult = {
  itemId: string;
  choice: ConsonantKey;
  correct: boolean;
  answer: ChoiceView;
  countsAsScore: boolean;
  excludedReason: "audio_error" | "answered_during_playback" | "not_first_attempt" | null;
  /** 답을 낸 뒤에만 알려 주는 정답·내 선택 음원 */
  answerRef: string | null;
  choiceRef: string | null;
  /** 비교 재생하는 두 소리의 글자. 낱말 상대가 없으면 같은 앞 모음의 의사단어다. */
  answerText: string;
  choiceText: string;
  compareKind: ItemKind;
  compareTier: number | null;
};

export type SessionView = {
  sessionId: string;
  groupId: string;
  groupLabel: string;
  policyVersion: string;
  items: ItemView[];
  answers: AnswerResult[];
  skipped: string[];
  finished: boolean;
  voice: string;
  itemKind: ItemKind;
};

export type AnswerRequest = {
  eventId: string;
  sessionId: string;
  itemId: string;
  choice: ConsonantKey;
  seq: number;
  clientTime: string;
  replaysBeforeAnswer: number;
  msFromStimulusEnd: number | null;
  answeredDuringPlayback: boolean;
  audioState: "ok" | "error";
  style?: PreviewStyle;
};

export type AbxTrialView = {
  trialId: string;
  itemId: string;
  refs: { a: string | null; b: string | null; x: string | null };
};

export type AbxAnswerRequest = {
  eventId: string;
  sessionId: string;
  trialId: string;
  choice: "A" | "B";
  seq: number;
  clientTime: string;
};

export type AbxAnswerResult = {
  trialId: string;
  correct: boolean;
  xWas: "A" | "B";
  a: ChoiceView;
  b: ChoiceView;
};

export const CLIENT_EVENT_TYPES = [
  "item_shown",
  "audio_play_start",
  "audio_play_end",
  "audio_error",
  "visibility_hidden",
  "visibility_visible",
  "compare_open",
  "compare_close",
  "session_end",
  "item_skipped",
  "word_viewed",
  "dictionary_opened",
  /** 사전 풀이의 새 창 링크(↗). payload { wordId, target: "krdict" | "stdict" | "naver", lang?: "ru" | "en" | "es" | "fr" }. lang은 다국어 한국어기초사전 화면일 때만 붙는다. */
  "dictionary_link_opened",
  "word_saved",
  "word_unsaved",
] as const;

export type ClientEventType = (typeof CLIENT_EVENT_TYPES)[number];

export type ClientEvent = {
  id: string;
  sessionId: string | null;
  seq: number;
  type: ClientEventType;
  clientTime: string;
  payload?: Record<string, string | number | boolean | null>;
};

export type WordView = {
  id: string;
  word: string;
  pos: string;
  consonant: string;
  substage: string;
  positionLabel: string;
  gloss: string;
  scene: string;
  example: string;
  related: string;
  wordAudioRef: string | null;
  exampleAudioRef: string | null;
  /** 사전 화면의 목소리별 듣기(남성 · 여성(1) · 여성(2)). 그 목소리 파일이 없으면 ref가 null이다. */
  voices: Array<{ key: string; label: string; wordRef: string | null; exampleRef: string | null }>;
  /** 실제로 들려줄 파일의 목소리. 예문은 아직 예전 초안(Iapetus)만 있는 경우가 있다. */
  wordVoice: string | null;
  exampleVoice: string | null;
  /** Stage 안 출제 순서(1 기준점 잡기 · 2 음절 틀 넓히기 · 3 실전 어휘 일반화) */
  step: 1 | 2 | 3;
  stepLabel: string;
  pairGroupId: string | null;
  contrastTier: number | null;
  /** 같은 대립쌍 묶음의 상대 낱말. 음원이 있으면 바로 비교해 들을 수 있다. */
  partners: Array<{ consonant: string; word: string; audioRef: string | null }>;
  /** 사전 풀이(국립국어원 사전에서 미리 받아 검수한 정적 자료). 학습자에게는 승인 항목만, 개발 미리보기에서는 검수 전 항목도 온다. */
  dict: WordDictView | null;
  /** 이 단어의 예문 2~5번 */
  extraExamples: Array<{ index: number; text: string; audioRef: string | null }>;
};

export type DictStatusView = "draft" | "needs_review" | "approved";

export type DictTranslationView = { word: string; definition: string };

export type WordDictView = {
  status: DictStatusView;
  krdict: {
    targetCode: number;
    pos: string;
    grade: string;
    definition: string;
    /** 기초사전 문장 용례 하나(보조). 주 예문은 우리 단어표의 예문이다. */
    example: string | null;
    translations: DictTranslationsView;
  } | null;
  stdict: { targetCode: number; origin: string; pos: string; pronunciation: string; definition: string } | null;
};

export type CourseGroupView = {
  id: string;
  order: number;
  label: string;
  choices: string[];
  category: string;
  pseudowords: string[];
  status: "practice" | "planned";
  stages: Array<{ stage: string; title: string; count: number; samples: string[] }>;
};

export type CourseView = {
  note: string;
  sourceCommit: string;
  roadmapPriority: string[];
  groups: CourseGroupView[];
  /** 이 학습자의 ㅈ·ㅊ·ㅉ 새 단어 진도(학습 기록 word_viewed로 센다). */
  progress?: CoreProgressView;
};

export type CoreProgressView = {
  /** 1단계 카드를 모두 열어 봤으면 true */
  stage1Done: boolean;
  /** 단계별 본 카드 수. 1단계는 1-A·1-B를 합친다. firstUnseen은 그 단계에서 아직 안 본 첫 카드 id. */
  stages: Array<{ no: number; seen: number; total: number; firstUnseen: string | null }>;
  seen: number;
  total: number;
  /** ㅈ·ㅊ·ㅉ 카드를 모두 봤으면 다음 묶음(ㅅ·ㅆ)으로 넘어갈 수 있다. */
  allSeen: boolean;
  /** 지금까지: 연습한 날 수, 오늘 본 카드 수, 끝낸 듣고 고르기 횟수(날짜는 한국 시각으로 나눈다). */
  history: { days: number; todayCards: number; quizRounds: number };
};

export type VoiceView = {
  voice: string;
  character: string;
  reading: boolean;
  note: string;
  /** 톤 지시 없이 만든 표본 */
  audioRef: string | null;
  /** 평평한 낭독 톤 지시를 붙여 만든 표본 */
  flatAudioRef: string | null;
};

export type PracticeVoiceView = {
  key: string;
  voice: string;
  label: string;
  note: string;
  ready: number;
  total: number;
  sampleRef: string | null;
};

export type VoicesView = {
  sampleText: string;
  /** 표본에 붙인 톤 지시(영어 원문). 본문과 따로 보내 소리로 읽히지 않는다. */
  flatStyle: string;
  model: string;
  practiceVoice: string;
  /** 학습자가 고른 연습 목소리(charon·erinome·sulafat) */
  practiceVoiceKey: string;
  practiceVoices: PracticeVoiceView[];
  chosen: string | null;
  voices: VoiceView[];
};

export type LearnerSummary = {
  id: string;
  name: string;
  languages: string;
  kind: "learner" | "example";
  lastActive: string | null;
  days: number;
  note: string;
  activeMs: number;
  medial: Tally;
  initial: Tally;
  audioErrors: number;
};

export type Tally = { correct: number; total: number };

export type Matrix = { consonants: string[]; rows: number[][]; correct: number; total: number; excluded: number };

export type DwellRow = {
  label: string;
  dwellMs: number;
  replays: number;
  waitMs: number | null;
  hiddenMs: number;
  outcome: string;
};

export type LearnerDetail = {
  learner: LearnerSummary;
  period: string;
  stats: { activeMs: number; openMs: number; days: number; lastActive: string | null; started: number; finished: number };
  /** 살펴볼 점: 가장 잦은 혼동을 문장으로. 까닭은 판단하지 않는다. */
  insight: string;
  /** 월요일부터 시작하는 4주, 날마다의 활동 시간. */
  calendar: Array<{ date: string; activeMs: number; future: boolean }>;
  /** 회기별 첫 응답(모음 사이). 오래된 것부터. */
  trend: Array<{ label: string; correct: number; total: number }>;
  hardItems: Array<{ label: string; wrong: number; total: number; chosen: string }>;
  /** 대립 정밀도별 첫 응답. tier12 순수 음향 변별 / tier34 어휘 맥락 전이 / unpaired 의사단어·짝 없는 낱말 */
  tiers: Array<{ band: "tier12" | "tier34" | "unpaired"; correct: number; total: number }>;
  stops: string[];
  identify: { medial: Matrix; initial: Matrix; byVowel: Record<string, Matrix> };
  abx: { trials: number; correct: number; pairs: Array<{ pair: string; trials: number; correct: number }> };
  replays: Array<{ consonant: string; average: number; max: number; items: number }>;
  recent: {
    label: string;
    activeMs: number;
    openMs: number;
    hiddenMs: number;
    audioMs: number;
    idleMs: number;
    dwell: DwellRow[];
    interruptions: string[];
  } | null;
  sessions: number;
  isExample: boolean;
  /** 단어 카드 갈래(07–09). */
  words: WordActivityView;
};

/** 교사 관찰 '단어 카드' 갈래. 카드 순서는 학습자 낱말 화면과 같다. */
export type WordActivityView = {
  seen: number;
  total: number;
  todayCards: number;
  /** 다섯 단계. next는 아직 안 연 첫 카드의 낱말 */
  stages: Array<{ no: number; seen: number; total: number; next: string | null }>;
  cards: Array<{
    id: string;
    word: string;
    stage: number;
    views: number;
    wordPlays: number;
    examplePlays: number;
    partnerPlays: number;
    dictOpens: number;
    saved: boolean;
  }>;
  /** 단어·예문 듣기를 세기 시작한 날(YYYY-MM-DD) */
  playsSince: string;
  /** 듣고 고르기 첫 응답(성적에 넣는 것)을 들은 목소리별로 */
  voices: Array<{ voice: string; correct: number; total: number }>;
  /** 단어 카드에서 음원이 없거나 재생되지 않은 소리 */
  audioErrors: Array<{ word: string; kind: "word" | "example" | "partner"; label: string; count: number }>;
};

export type PreviewStyle = "proto" | "canvas";
export type ItemKind = "word" | "pseudo";
/** 사전 대역어 언어. 학습자마다 1~2개를 차례대로 고른다(dictLanguages). */
export type DictLanguage = "ru" | "en" | "es" | "fr";
/** 서버는 네 칸을 모두 보낸다. 옛 응답에는 es·fr 칸이 없을 수 있어 비워 둘 수 있게 한다. */
export type DictTranslationsView = Record<"ru" | "en", DictTranslationView | null> & Partial<Record<"es" | "fr", DictTranslationView | null>>;
/** 학습자 설정. 학습자 id에 저장하므로 기기를 바꿔도 이어진다. */
/** 예문 읽기: spoken = 말하듯이(기본), turns = 또박또박 */
export type ExampleReading = "spoken" | "turns";
export type LearnerSettings = {
  style: PreviewStyle;
  items: ItemKind;
  /** 1~2개, 차례 있음. 첫 언어가 기본으로 보인다. */
  dictLanguages: DictLanguage[];
  practiceVoice: string;
  exampleReading: ExampleReading;
};

export type MeView = {
  learner: { id: string; nickname: string };
  settings: LearnerSettings;
  practiceVoices: PracticeVoiceView[];
};

export type InviteInspectView = {
  status: "ok" | "invalid" | "revoked" | "expired";
  nickname: string | null;
  dictLanguages: DictLanguage[] | null;
  /** 이 브라우저가 이미 이 학습자로 연결돼 있는지. 그러면 시작 단추 없이 연습으로 간다. */
  connected: boolean;
};

/** open = 아직 안 연 링크, used = 한 번 이상 연 링크(둘 다 끊을 때까지 쓴다). expired는 72시간짜리 옛 링크에만 있다. */
export type InviteStatus = "none" | "open" | "expired" | "used" | "revoked";

/** 연결이 살아 있는 기기(브라우저) 하나. 끊거나 기간이 끝난 기기는 보내지 않는다. */
export type TeacherDevice = {
  /** 연결할 때 본 이름. 예: 'iPhone · Safari' */
  label: string;
  connectedAt: string;
  /** 앱을 마지막으로 연 때. 연결한 뒤 다시 열지 않았으면 연결한 때 */
  lastOpenedAt: string;
  /** 최근 30일 안에 열었는지 */
  recent: boolean;
};

export type TeacherLearnerRow = {
  id: string;
  nickname: string;
  classLabel: string | null;
  /** 선생님이 적은 모어. 비어 있으면 null. */
  homeLanguage: string | null;
  dictLanguages: DictLanguage[];
  isTest: boolean;
  /** active = 진행 중, archived = 종료함(링크·기기 연결이 끊기고 기록은 남음) */
  status: "active" | "archived";
  /** 소리 앱을 쓰는 사람인지. false면 해온 듣기만 쓰는 사람(소리 앱 초대·기기·학습 기록이 없다). */
  usesSori: boolean;
  invite: { status: InviteStatus; expiresAt: string | null; createdAt: string | null };
  /** 마지막으로 연 때가 최근인 기기부터 */
  devices: TeacherDevice[];
  summary: LearnerSummary;
};

/** 선생님 메모(학습자에게 보이지 않음). 새것이 앞에 온다. */
export type TeacherNoteView = { id: string; body: string; createdAt: string; updatedAt: string };

export type TeacherView = { teacher: { displayName: string }; inviteOrigin: string; learners: TeacherLearnerRow[] };

export type InviteIssued = { url: string };

export type ListenView = {
  frames: Array<{ lead: string; sounds: Array<{ key: string; text: string; audioRef: string | null }> }>;
};

// ---- 만든 음원 목록(목소리 화면의 대시보드) ----

export type GenerationMethod = "single" | "trio" | "all";

export type MethodCompareView = {
  voiceKey: string;
  voice: string;
  /** 아홉 소리를 한 번에 읽힌 통째 파일 */
  allFull: AudioCellView | null;
  frames: Array<{
    lead: string;
    methods: Array<{
      method: GenerationMethod;
      label: string;
      /** 세 소리를 묶어 읽힌 통째 파일(trio만) */
      full: AudioCellView | null;
      items: Array<{ text: string; cell: AudioCellView | null }>;
      spreadPct: number | null;
    }>;
  }>;
};

export type AudioCellView = {
  id: string;
  /** 목록 화면 전용 ref(연습 화면 ref와 따로) */
  ref: string | null;
  voice: string;
  model: string;
  generatedAt: string;
  durationMs: number | null;
  bytes: number;
  /** flat: 평평한 낭독 지시를 붙임 / plain: 지시 없음 / null: 기록 없음 */
  style: "flat" | "plain" | null;
};

export type AudioColumnView = { key: string; label: string; voice: string };

export type AudioUnitKind = "pseudoword" | "syllable" | "word" | "sentence";

export type AudioUnitView = {
  base: string;
  groupId: string;
  kind: AudioUnitKind;
  text: string;
  /** 열(목소리) key별 파일. 없으면 null */
  cells: Record<string, AudioCellView | null>;
};

export type AudioGroupView = {
  id: string;
  label: string;
  kind: AudioUnitKind;
  total: number;
  ready: Record<string, number>;
};

export type LengthCheckView = {
  label: string;
  column: string;
  items: Array<{ text: string; durationMs: number | null }>;
  /** (가장 긴 것 − 가장 짧은 것) / 가장 짧은 것, 퍼센트 */
  spreadPct: number | null;
};

export type AudioInventoryView = {
  rawDir: string;
  totals: {
    files: number;
    durationMs: number;
    lastGeneratedAt: string | null;
    byVoice: Array<{ voice: string; files: number }>;
  };
  columns: AudioColumnView[];
  groups: AudioGroupView[];
  units: AudioUnitView[];
  auditions: Array<{ voice: string; plain: AudioCellView | null; flat: AudioCellView | null }>;
  /** 위 어디에도 속하지 않는 파일 */
  others: Array<AudioCellView & { text: string }>;
  lengthChecks: LengthCheckView[];
  /** 의사단어 생성 방식 비교: 하나씩 / 세 소리씩 묶어 읽고 자름 / 아홉 소리 한 번에 읽고 자름 */
  methods: MethodCompareView[];
  /** 빠진 음원을 만들 때 쓰는 명령(키는 환경 변수로만) */
  commands: Array<{ label: string; command: string }>;
};

// ---- 콘텐츠 운영(/teach/content) ----

export type ContentAudioState = "approved" | "draft" | "stale" | "missing";

export type ContentAudioCell = {
  state: ContentAudioState;
  assetId: string | null;
  audioId: string;
  playUrl: string | null;
  durationMs: number | null;
  generatedAt: string | null;
  source: string | null;
};

export type ContentTurnsCell = {
  ready: boolean;
  /** 초안·승인·다시 만들어야 함(예전 응답에는 없을 수 있다) */
  state?: "draft" | "approved" | "stale";
  playUrl: string | null;
  assetId: string | null;
  durationMs: number | null;
};

export type ContentProposalKind = "fill" | "cleanup";
export type ContentProposalStatus = "pending" | "applied" | "dismissed";
export type ContentProposalFields = Partial<
  Pick<ContentItemView, "pos" | "gloss" | "scene" | "example" | "related" | "note">
>;

export type ContentProposalView = {
  id: string;
  itemId: string;
  kind: ContentProposalKind;
  fields: ContentProposalFields;
  sense: string;
  flags: string[];
  source: string;
  model: string;
  promptVersion: string;
  status: ContentProposalStatus;
  createdAt: string;
};

export type ContentItemView = {
  id: string;
  legacyId: string | null;
  groupId: string;
  stage: string;
  substage: string | null;
  consonant: string;
  word: string;
  entryId: number | null;
  pos: string;
  gloss: string;
  scene: string;
  example: string;
  related: string;
  note: string;
  sortOrder: number;
  source: "roadmap_seed" | "teacher";
  status: "draft" | "approved" | "hidden";
  /** 음성을 만들 때 단어 대신 읽는 글자(예: 신따). 단어 그대로 읽으면 없다 */
  reading?: string;
  /** 음성을 만들 때 1번 예문 대신 읽는 글. 예문 그대로 읽으면 없다 */
  exampleReading?: string;
  wordAudio: Record<string, ContentAudioCell>;
  exampleAudio: Record<string, ContentAudioCell> | null;
  turnsAudio: Record<string, ContentTurnsCell> | null;
  /** 예문 2~5번과 그 음원(1번은 example·exampleAudio·turnsAudio) */
  extraExamples?: ContentExampleView[];
  proposal?: ContentProposalView | null;
};

export type ContentStageZeroRow = {
  id: string;
  groupId: string;
  kind: "pseudoword" | "cell";
  consonant: string;
  stimulus: string;
  word: string | null;
  context: string;
  /** 목소리를 뺀 음원 이름(예: pw-아자). 단어표에 없는 소리를 만들거나 교체 표시할 때 쓴다 */
  audioBase?: string;
  /** 음성을 만들 때 소리 대신 읽는 글자. 글자 그대로 읽으면 없다 */
  reading?: string;
  /** 단어표 낱말의 음원을 그대로 쓰는 칸이면 그 단어. 표시와 만들기도 그 단어 칸과 함께 쓴다 */
  itemId?: string | null;
  audio: Record<string, ContentAudioCell>;
};

export type ContentExampleView = {
  /** 2~5 */
  index: number;
  text: string;
  /** 음성을 만들 때 예문 대신 읽는 글. 예문 그대로 읽으면 없다 */
  reading?: string;
  audio: Record<string, ContentAudioCell>;
  turnsAudio: Record<string, ContentTurnsCell>;
};

export type DraftAudioReviewRow = {
  assetId: string;
  audioId: string;
  itemId: string | null;
  word: string;
  kind: "word" | "sentence" | "sentence_turns" | "pseudo" | "syllable";
  /** 예문 음원이면 몇 번 예문인지(1~5) */
  exampleIndex?: number;
  voiceKey: string;
  voiceLabel: string;
  durationMs: number | null;
  generatedAt: string;
  playUrl: string | null;
  /** 같은 음원의 지금 승인본(다시 만든 초안과 비교해 듣기용). 없으면 null */
  previousPlayUrl?: string | null;
  /** 단어 카드 비교 낱말 음원이면 그 낱말(itemId는 null) */
  partnerWord?: string;
  /** Stage 0 소리(단어표에 없는 것)면 그 음원 이름(예: pw-아자) */
  stage0Base?: string;
};

/** 단어 카드 "비교해 보세요." 줄의 상대 낱말 중 단어표에 없는 것(word-pair- 음원) */
export type ContentPartnerRow = {
  word: string;
  consonant: string;
  /** 이 낱말을 비교 상대로 쓰는 카드 낱말 */
  usedBy: string[];
  /** 목소리를 뺀 음원 이름(word-pair-신다) */
  audioBase?: string;
  /** 음성을 만들 때 낱말 대신 읽는 글자(예: 신따). 낱말 그대로 읽으면 없다 */
  reading?: string;
  audio: Record<string, ContentAudioCell>;
};

export type ContentStageSection = {
  key: string;
  title: string;
  totalCount: number;
  approvedCount: number;
  draftCount: number;
  items: ContentItemView[];
  draftAudios: DraftAudioReviewRow[];
};

export type ContentReleaseStatusView = {
  latestSeq: number | null;
  latestReleasedAt: string | null;
  latestNote: string | null;
  pendingReviewCount: number;
  draftItemCount: number;
  draftAudioCount: number;
  staleAudioCount: number;
  unpublishedApprovedCount: number;
  nextItemCount: number;
  nextAudioCount: number;
  /** 다음 판에 들어갈, 사전 검수 화면에서 승인한 사전 풀이 수 */
  nextDictCount?: number;
  /** 그 가운데 지난 판과 달라 아직 안 나간 것(unpublishedApprovedCount에도 들어 있다) */
  dictUnpublishedCount?: number;
};

/** 사전 검수 화면: 사전 하나에서 가져온(또는 고른) 뜻 */
export type DictPickView = {
  targetCode: number;
  /** 표제어 표시: 기초사전 가지1, 표준국어대사전 가지01 */
  headword: string;
  /** 몇 번 뜻(1부터). 모르면 null */
  senseOrder: number | null;
  /** 화면에 보일 뜻 번호: 기초사전 '1번 뜻', 표준국어대사전 '「1」'(품사가 여럿이면 품사도) */
  senseLabel: string;
  /** 이 표제어의 뜻 수. 모르면 null */
  senseCount: number | null;
  pos: string;
  grade: string;
  origin: string;
  definition: string;
  /** 사전 용례(둘까지). 기초사전 첫 용례가 학습자 카드에 보인다. */
  examples: string[];
  /** 기초사전만: 학습자 카드의 '내 언어' 대역어 */
  translations: DictTranslationsView | null;
  /** 사전 사이트 낱말 화면 */
  href: string;
};

export type DictCandidateSenseView = {
  order: number;
  label: string;
  pos: string;
  definition: string;
  examples: string[];
  translations: DictTranslationsView | null;
};

export type DictCandidateHeadView = {
  targetCode: number;
  headword: string;
  pos: string;
  grade: string;
  origin: string;
  senseCount: number;
  senses: DictCandidateSenseView[];
  href: string;
};

export type DictCandidatesView = { krdict: DictCandidateHeadView[]; stdict: DictCandidateHeadView[] };

/** pending = 승인 전, approved = 이 화면에서 승인함, stale = 승인했지만 그 뒤 낱말이 바뀜 */
export type DictReviewState = "pending" | "approved" | "stale";

export type DictReviewRowView = {
  itemId: string;
  word: string;
  groupId: string;
  groupLabel: string;
  stageLabel: string;
  /** 단어 자체의 승인 상태. draft 단어는 단어를 승인해야 학습자에게 나간다. */
  itemStatus: "draft" | "approved";
  pos: string;
  gloss: string;
  scene: string;
  /** 우리 예문(1번부터) */
  examples: string[];
  state: DictReviewState;
  /** approved: 지난 내보내기 판에 같은 내용으로 들어 있음 */
  published: boolean;
  /** 사전 자료를 만들 때 남긴 검수 필요 까닭 */
  reviewNote: string;
  krdict: DictPickView | null;
  stdict: DictPickView | null;
  decidedAt: string | null;
  /** candidates의 키(낱말). 후보가 없으면 null */
  candidatesKey: string | null;
};

export type DictReviewMissingView = { itemId: string; word: string; groupLabel: string; stageLabel: string; reason: string };

export type DictReviewView = {
  /** DB에 승인을 저장할 수 있는지(표가 없거나 DB가 없으면 false) */
  writable: boolean;
  rows: DictReviewRowView[];
  missing: DictReviewMissingView[];
  counts: { pending: number; approvedUnpublished: number; approvedPublished: number; alreadyVisible: number; missing: number };
  candidates: Record<string, DictCandidatesView>;
  release: ContentReleaseStatusView | null;
};

export type DictApproveInput = {
  krdict: { code: number; sense: number } | null;
  stdict: { code: number; sense: number } | null;
};

/** 교체 예정 표시(⟳) 한 칸 */
export type ReplaceMarkView = {
  /** 단어표 단어. 비교 낱말이면 null */
  itemId: string | null;
  /** 비교 낱말이면 그 낱말, Stage 0 소리면 음원 이름(예: pw-아자), 아니면 "" */
  partnerWord: string;
  /** partnerWord가 Stage 0 소리를 가리키면 참 */
  stage0?: boolean;
  word: string;
  kind: "word" | "sentence" | "sentence_turns";
  exampleIndex: number;
  voiceKey: string;
  voiceName: string;
};

export type TtsUsageView = {
  quotaDay: string;
  limit: number;
  used: number;
  remaining: number;
  bySource: { ui_single: number; pc_batch: number };
  ttsReady: boolean;
};

export type ContentVersionRow = {
  version: number;
  changedFields: string[];
  reason: string | null;
  editedBy: string | null;
  createdAt: string;
  snapshot: Record<string, unknown>;
};

export type TeacherContentView = {
  groups: Array<{ id: string; label: string; choices: string[]; count: number; proposalCount?: number }>;
  totalProposalCount?: number;
  group: { id: string; label: string; choices: string[] };
  stage0: ContentStageZeroRow[];
  /** 비교 낱말 표와 그 음원 초안 */
  partners?: ContentPartnerRow[];
  partnerDraftAudios?: DraftAudioReviewRow[];
  /** Stage 0(의사단어·첫 듣기) 음원 중 초안인 것. 화면에서 승인·제외한다. */
  stage0DraftAudios?: DraftAudioReviewRow[];
  stages: ContentStageSection[];
  release: ContentReleaseStatusView;
  ttsReady: boolean;
  writable: boolean;
  /** 실제 발음을 저장할 표가 있는지. 없으면 화면에서 '실제 발음' 칸을 숨긴다 */
  readingsReady?: boolean;
};
