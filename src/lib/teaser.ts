/**
 * 대표 사이트 맛보기 자료.
 * 낱말·뜻·예문은 소리 앱 운영 DB의 승인 문항(j_ch_jj)에서 그대로 옮겼고,
 * 음원은 소리 앱이 쓰는 같은 녹음을 public/sori-teaser/에 복사해 두었다.
 * 영상 번호는 틱톡 @haeonkorean에 올라간 순서와 커버(영상/05_틱톡업로드/covers)를 맞춰 적었다.
 */

export type Consonant = "ㅈ" | "ㅊ" | "ㅉ";

export interface TeaserVoice {
  key: "charon" | "erinome" | "sulafat";
  label: string;
}

export interface TeaserItem {
  id: string;
  word: string;
  answer: Consonant;
  /** 빈칸 뒤에 남는 모음 */
  vowel: string;
  /** 첫소리 뒤에 이어지는 글자 */
  rest: string;
  pos: string;
  scene: string;
  gloss: string;
  example: string;
}

export const consonants: readonly Consonant[] = ["ㅈ", "ㅊ", "ㅉ"];

export const voices: readonly TeaserVoice[] = [
  { key: "charon", label: "남성" },
  { key: "erinome", label: "여성(1)" },
  { key: "sulafat", label: "여성(2)" },
];

export const teaserItems: readonly TeaserItem[] = [
  {
    id: "q1",
    word: "차다",
    answer: "ㅊ",
    vowel: "ㅏ",
    rest: "다",
    pos: "형용사",
    scene: "날씨나 음료를 말할 때",
    gloss: "물이나 공기의 온도가 낮다.",
    example: "아침 바람이 꽤 차니 외투를 챙기세요.",
  },
  {
    id: "q2",
    word: "짜다",
    answer: "ㅉ",
    vowel: "ㅏ",
    rest: "다",
    pos: "형용사",
    scene: "음식 간을 볼 때",
    gloss: "소금기 같은 맛이 진하다.",
    example: "국물이 조금 짜서 물을 더 넣고 끓였어요.",
  },
  {
    id: "q3",
    word: "자다",
    answer: "ㅈ",
    vowel: "ㅏ",
    rest: "다",
    pos: "동사",
    scene: "수면 습관을 말할 때",
    gloss: "눈을 감고 몸과 마음을 쉬며 잠에 들다.",
    example: "어젯밤에 일찍 자서 아침에 개운해요.",
  },
];

export const audioUrl = (id: string, kind: "word" | "sentence", voice: TeaserVoice["key"]) =>
  `/sori-teaser/${id}-${kind}-${voice}.m4a`;

export interface TeaserEpisode {
  id: string;
  title: string;
  /** 화면에 보이는 길이 (분:초) */
  duration: string;
  poster: string;
}

export interface TeaserSeries {
  name: string;
  /** 모든 편 길이의 합 (분:초) */
  total: string;
  /** 시리즈 대표 표지. 없으면 1편 표지를 쓴다. */
  cover?: string;
  /** 새로 올린 시리즈면 휴대폰 목록에 ‘새’ 표시 */
  isNew?: boolean;
  episodes: readonly TeaserEpisode[];
}

export const tiktokProfile = "https://www.tiktok.com/@haeonkorean";

/**
 * 틱톡 @haeonkorean에 올린 영상을 시리즈로 묶었다. 새 시리즈가 앞에 온다(최신순), 편은 1편부터.
 * 터미널·잡다·그러니까 짜임새: 편 제목과 길이는 영상/05_틱톡업로드/manifest.md, 표지는 같은 폴더의 covers.
 * 만: 길이는 사용자가 준 값, 표지는 영상/04_만의 각 편 표지(3.5초 장면)와 시리즈 대표 표지, 편 제목은 표지 글자.
 * 표지는 모두 540×960으로 줄였다.
 */
const oldestFirst: readonly TeaserSeries[] = [
  {
    name: "터미널",
    total: "2:35",
    episodes: [
      { id: "7707203921374219527", title: "터미널 vs 종점", duration: "1:05", poster: "/videos/terminal-1.jpg" },
      { id: "7707205899898719495", title: "정차·경유·정류장·정거장", duration: "1:30", poster: "/videos/terminal-2.jpg" },
    ],
  },
  {
    name: "잡다",
    total: "4:44",
    episodes: [
      { id: "7707206258381638930", title: "쥐는 게 전부가 아니에요", duration: "1:30", poster: "/videos/japda-1.jpg" },
      { id: "7707207155501305096", title: "자리 잡다, 뜻이 두 개", duration: "1:30", poster: "/videos/japda-2.jpg" },
      { id: "7707207426793098503", title: "감 잡았어?", duration: "1:44", poster: "/videos/japda-3.jpg" },
    ],
  },
  {
    name: "그러니까 짜임새",
    total: "7:12",
    episodes: [
      { id: "7707207624613203207", title: "그러니까 = So만 알면 반쪽", duration: "1:42", poster: "/videos/geureonikka-1.jpg" },
      { id: "7707207847981075730", title: "비 온다고 했잖아", duration: "1:45", poster: "/videos/geureonikka-2.jpg" },
      { id: "7707208047805893896", title: "그게 말야 vs 그건 말야", duration: "1:55", poster: "/videos/geureonikka-3.jpg" },
      { id: "7707208231352945928", title: "셋 중 뭘 고를까", duration: "1:51", poster: "/videos/geureonikka-4.jpg" },
    ],
  },
  {
    name: "만",
    total: "16:10",
    cover: "/videos/man-series.jpg",
    isNew: true,
    episodes: [
      { id: "7720662035385699602", title: "너만 vs 삼 년 만에", duration: "2:30", poster: "/videos/man-1.jpg" },
      { id: "7720662221772066055", title: "한 장만", duration: "2:30", poster: "/videos/man-2.jpg" },
      { id: "7720662379209477394", title: "세 번만 vs 세 번 만에", duration: "2:41", poster: "/videos/man-3.jpg" },
      { id: "7720662704649719048", title: "집채만 한 파도", duration: "2:30", poster: "/videos/man-4.jpg" },
      { id: "7720662872962977031", title: "-(으)ㄹ 만하다", duration: "2:35", poster: "/videos/man-5.jpg" },
      { id: "7720663007184948488", title: "만 18세 · 만 원", duration: "3:24", poster: "/videos/man-6.jpg" },
    ],
  },
];

/** 화면에는 최신순(나중에 올린 시리즈가 먼저)으로 보인다. */
export const videoSeries: readonly TeaserSeries[] = [...oldestFirst].reverse();

/** 누른 뒤에만 불러오는 틱톡 Embed Player 주소. 키가 필요 없다. */
export const playerUrl = (id: string) =>
  `https://www.tiktok.com/player/v1/${id}?autoplay=1&rel=0&music_info=0&description=0&closed_caption=1`;
