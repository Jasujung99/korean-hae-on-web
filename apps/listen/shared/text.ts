// 글 세기와 나누기. 화면(글 넣기·이어 듣기)과 서버(한도 계산)가 같은 셈을 쓴다.
// 글자 수는 띄어쓰기·줄바꿈을 빼고 센다. 소리 길이(요금)는 읽는 글자에 따라 늘기 때문이다.

/** 한 번에 들을 수 있는 글자 수 */
export const REQUEST_MAX_CHARS = 10_000;
/**
 * 한 부분(한 번의 TTS 요청)에 넣는 원문 길이 상한(띄어쓰기 포함). 약 2분 분량.
 * 응답은 소리를 다 만든 뒤에야 오므로, 길면 Cloudflare 응답 대기(약 100초)와 출력 토큰 상한에 걸릴 수 있다.
 * 실제 모델로 느린 낭독 조합의 응답 시간을 재 보고 조정한다.
 */
export const PART_MAX = 800;
/** 첫 부분은 짧게 나눠 빨리 시작한다. */
export const FIRST_PART_TARGET = 300;
/** 분량 어림: 1분에 읽는 글자 수(띄어쓰기 뺌). 2026-12-17 실측: 기본 목소리 약 260자, 느린 낭독 약 210자 */
export const CHARS_PER_MINUTE = 240;
/** '내 글로 들어 보기'에 쓰는 첫 문장 길이 상한 */
export const OWN_SAMPLE_MAX = 200;
/** 맛보기 문장: 현진건, 「운수 좋은 날」(1924, 저작권이 끝난 글)의 첫 문장을 짧게 줄여 고쳤다. 쉼이 들리게 두 문장으로 둔다. */
export const SAMPLE_TEXT = "새침하게 흐린 날이었다. 눈은 오지 않고, 비가 내렸다.";

export function countChars(text: string): number {
  let count = 0;
  // 맥 등에서 온 풀어 쓴 한글(NFD)은 음절당 2~3자로 세지므로 먼저 모아 쓴다.
  for (const char of text.normalize("NFC")) if (!/\s/u.test(char)) count += 1;
  return count;
}

/** 짝 없는 서로게이트(반쪽 이모지)는 DB가 받지 않는다. */
export const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;

/** cut이 이모지 한가운데면 이모지 앞으로 옮긴다. */
function wholeCut(text: string, cut: number): number {
  return cut > 1 && /[\ud800-\udbff][\udc00-\udfff]/.test(text.slice(cut - 1, cut + 1)) ? cut - 1 : cut;
}

/** 한글을 모아 쓰고(NFC), 줄바꿈을 \n으로 맞추고, 빈 줄은 하나로 줄이고, 줄 끝 공백과 같은 문장부호의 긴 반복을 줄인다. */
export function normalizeText(text: string): string {
  return text
    .normalize("NFC")
    .replace(/\r\n?/g, "\n")
    .replace(LONE_SURROGATE, "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/([.!?…。~-])\1{3,}/gu, "$1$1$1")
    .replace(/[  -​　]/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function minutesFor(chars: number): number {
  return chars / CHARS_PER_MINUTE;
}

const SENTENCE = /[^.!?。…\n]+(?:[.!?。…]+["'”’」』)\]]*|$)\s*/gu;

function sentencesOf(paragraph: string): string[] {
  const found = paragraph.match(SENTENCE)?.map((item) => item.trim()).filter(Boolean) ?? [];
  return found.length > 0 ? found : [paragraph.trim()];
}

/** 띄어쓰기를 뺀 글자가 max개가 되기 전, 마지막 문장 끝에서 자른다. 문장 끝이 없으면 그 자리에서 자른다. */
export function cutToChars(text: string, max: number): string {
  if (countChars(text) <= max) return text;
  let seen = 0;
  let hardEnd = text.length;
  for (let index = 0; index < text.length; index += 1) {
    if (!/\s/u.test(text[index]!)) seen += 1;
    if (seen > max) {
      hardEnd = index;
      break;
    }
  }
  const head = text.slice(0, wholeCut(text, hardEnd));
  let lastEnd = -1;
  for (const match of head.matchAll(/[.!?。…]+["'”’」』)\]]*(?=\s|$)/gu)) lastEnd = (match.index ?? 0) + match[0].length;
  if (lastEnd > head.length * 0.8) return head.slice(0, lastEnd).trim();
  const space = head.search(/\s\S*$/u);
  return (space > head.length * 0.8 ? head.slice(0, space) : head).trim();
}

/** '내 글로 들어 보기'에 쓸 첫 문장. 너무 길면 띄어쓰기 자리에서 자른다. */
export function firstSentence(text: string, max = OWN_SAMPLE_MAX): string {
  const clean = normalizeText(text);
  if (!clean) return "";
  const first = sentencesOf(clean.split(/\n\s*\n/)[0] ?? clean)[0] ?? "";
  if (first.length <= max) return first;
  const space = first.lastIndexOf(" ", max);
  return first.slice(0, space > max / 2 ? space : wholeCut(first, max)).trim();
}

export type Part = {
  index: number;
  /** TTS에 보내는 글. 문단 사이는 빈 줄. */
  text: string;
  /** 화면에 보여 줄 문단들 */
  paragraphs: string[];
  /** ⁂ 뒤에서 시작하는 부분(첫 장면 빼고) */
  sceneStart: boolean;
  /** 띄어쓰기 뺀 글자 수 */
  chars: number;
};

type Unit = { text: string; sep: string };

/** 너무 긴 문장은 띄어쓰기 자리에서 max 안쪽으로 자른다. */
function hardSplit(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf(" ", max);
    if (cut < max / 2) cut = wholeCut(rest, max);
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** 문단을 단위로 삼되, max보다 긴 문단은 문장(더 길면 띄어쓰기)으로 나눈다. */
function unitsOf(paragraphs: string[], max: number): Unit[] {
  const units: Unit[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length <= max) {
      units.push({ text: paragraph, sep: "\n\n" });
      continue;
    }
    let first = true;
    for (const sentence of sentencesOf(paragraph)) {
      for (const piece of hardSplit(sentence, max)) {
        units.push({ text: piece, sep: first ? "\n\n" : " " });
        first = false;
      }
    }
  }
  return units;
}

/** 한 장면을 max 이하로, 되도록 고른 크기로 나눈다(목소리_들어보기와 같은 방식). */
function splitScene(paragraphs: string[], max: number): string[] {
  const whole = paragraphs.join("\n\n");
  if (!whole) return [];
  if (whole.length <= max) return [whole];
  const units = unitsOf(paragraphs, max);
  const count = Math.ceil(whole.length / max);
  const target = whole.length / count;
  const out: string[] = [];
  let current = "";
  for (const unit of units) {
    if (!current) {
      current = unit.text;
      continue;
    }
    const next = current.length + unit.sep.length + unit.text.length;
    const pastMiddle = current.length + unit.sep.length + unit.text.length / 2 > target;
    if (next > max || (pastMiddle && out.length < count - 1)) {
      out.push(current);
      current = unit.text;
    } else {
      current += unit.sep + unit.text;
    }
  }
  if (current) out.push(current);
  return out;
}

/** 첫 부분: 앞에서부터 문장을 모아 target 언저리에서 끊는다. 문단 끝이 가까우면 거기서 끊는다. */
function takeFirst(paragraphs: string[], target: number, max: number): { first: string; rest: string[] } {
  const whole = paragraphs.join("\n\n");
  if (whole.length <= target * 1.6) return { first: whole, rest: [] };
  let first = "";
  for (let p = 0; p < paragraphs.length; p += 1) {
    const sentences = sentencesOf(paragraphs[p]!).flatMap((item) => hardSplit(item, Math.min(max, target * 2)));
    for (let s = 0; s < sentences.length; s += 1) {
      const sep = !first ? "" : s === 0 ? "\n\n" : " ";
      first += sep + sentences[s]!;
      const atParagraphEnd = s === sentences.length - 1;
      if (first.length >= target || (atParagraphEnd && first.length >= target / 2)) {
        const leftover = sentences.slice(s + 1).join(" ");
        const rest = [leftover, ...paragraphs.slice(p + 1)].filter(Boolean);
        return { first, rest };
      }
    }
  }
  return { first, rest: [] };
}

/**
 * 글을 들을 부분으로 나눈다.
 * - ⁂만 있는 줄은 늘 장면 경계다.
 * - 첫 부분은 FIRST_PART_TARGET 언저리로 짧게 두어 빨리 시작한다.
 * - 나머지는 PART_MAX 이하로, 문단 → 문장 → 띄어쓰기 순서로 끊는다.
 */
export function splitParts(input: string, options: { max?: number; firstTarget?: number } = {}): Part[] {
  const max = options.max ?? PART_MAX;
  const firstTarget = options.firstTarget ?? FIRST_PART_TARGET;
  const text = normalizeText(input);
  if (!text) return [];
  const scenes = text
    .split(/^[ \t]*⁂(?:[ \t]*⁂)*[ \t]*$/mu)
    .map((scene) => scene.trim())
    .filter(Boolean);
  const texts: Array<{ text: string; sceneStart: boolean }> = [];
  scenes.forEach((scene, sceneIndex) => {
    let paragraphs = scene.split(/\n\s*\n/).map((item) => item.trim()).filter(Boolean);
    let pieces: string[] = [];
    if (sceneIndex === 0) {
      const { first, rest } = takeFirst(paragraphs, firstTarget, max);
      pieces.push(first);
      paragraphs = rest;
    }
    pieces = pieces.concat(splitScene(paragraphs, max));
    pieces.forEach((piece, pieceIndex) => texts.push({ text: piece, sceneStart: sceneIndex > 0 && pieceIndex === 0 }));
  });
  return texts.map((row, index) => ({
    index,
    text: row.text,
    paragraphs: row.text.split(/\n\n/).map((item) => item.trim()).filter(Boolean),
    sceneStart: row.sceneStart,
    chars: countChars(row.text),
  }));
}

/** 한국 시간 기준 달 'YYYY-MM' */
export function monthKey(now: Date): string {
  const kst = new Date(now.getTime() + 9 * 60 * 60_000);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** 미국 태평양 날짜 'YYYY-MM-DD'. 음성 요청의 하루 한도가 이 날짜로 끊긴다(한국 시간 오후 4~5시). */
export function pacificDay(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** 다음 달 1일 'YYYY-MM-DD'(한국 시간) */
export function nextMonthStart(now: Date): string {
  const kst = new Date(now.getTime() + 9 * 60 * 60_000);
  const year = kst.getUTCMonth() === 11 ? kst.getUTCFullYear() + 1 : kst.getUTCFullYear();
  const month = (kst.getUTCMonth() + 1) % 12;
  return `${year}-${String(month + 1).padStart(2, "0")}-01`;
}
