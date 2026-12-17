// 목소리 조합(번호) → TTS 목소리 이름과 읽기 지시문. 서버에만 둔다.
// 화면은 번호만 보내므로, 지시문 자리에 아무 글이나 끼워 넣을 수 없다.
//
// 목소리 이름은 Gemini TTS의 기본 목소리 30개 가운데 성별·나이 느낌에 맞춰 처음 고른 값이다.
// 한국어로 들어 보고 바꿀 곳은 여기 VOICES 한 곳뿐이다. 바꾸면 SAMPLE_VERSION을 올려 맛보기 캐시를 새로 만든다.
// '더 ○○하게'는 새 목소리를 만들지 않고 같은 목소리에 말로 하는 지시(speech_metadata style)만 더한다.
import { type Recipe } from "../shared/voices.ts";

export const TTS_MODEL = "gemini-3.8-flash-tts";
/** 목소리·지시문을 바꾸면 올린다. 맛보기 캐시 열쇠에 들어간다. */
export const SAMPLE_VERSION = 1;

const VOICES: Record<string, { voice: string; speaker: string }> = {
  "0-0": { voice: "Leda", speaker: "a Korean woman in her twenties" },
  "0-1": { voice: "Sulafat", speaker: "a Korean woman in her thirties or forties" },
  "0-2": { voice: "Gacrux", speaker: "a Korean woman in her fifties or sixties, a mature voice" },
  "0-3": { voice: "Vindemiatrix", speaker: "a Korean woman in her seventies, an elderly, gentle voice" },
  "1-0": { voice: "Achird", speaker: "a Korean man in his twenties" },
  "1-1": { voice: "Iapetus", speaker: "a Korean man in his thirties or forties" },
  "1-2": { voice: "Sadaltager", speaker: "a Korean man in his fifties or sixties, a mature voice" },
  "1-3": { voice: "Algenib", speaker: "a Korean man in his seventies, an elderly, slightly husky voice" },
};

const STYLE_TEXT = [
  "calm, even audiobook narration; composed and matter-of-fact, at a steady pace",
  "warm, gentle storytelling, as if reading aloud to someone sitting close by",
  "clear, well-articulated explanatory reading of informational text; steady and easy to follow",
  "soft, quiet bedtime reading; low and slow, soothing",
];

/** [많이 아래, 조금 아래, (그대로), 조금 위, 많이 위] */
const ADJUST_TEXT: Array<[string, string, string, string]> = [
  ["a noticeably lower pitch", "a slightly lower pitch", "a slightly higher pitch", "a noticeably higher pitch"],
  ["much more neutral and detached", "a little more neutral and detached", "a little warmer", "much warmer and more affectionate"],
  ["much more relaxed, casual articulation", "slightly more relaxed articulation", "slightly crisper articulation", "very crisp, precise articulation of every syllable"],
  ["much shorter pauses between sentences", "slightly shorter pauses between sentences", "slightly longer pauses between sentences", "long, generous pauses between sentences"],
];

function adjustText(index: number, value: number): string | null {
  if (!value) return null;
  const row = ADJUST_TEXT[index];
  if (!row) return null;
  return row[value < 0 ? value + 2 : value + 1] ?? null;
}

export function voiceFor(recipe: Recipe): { voice: string; style: string } {
  const picked = VOICES[`${recipe.g}-${recipe.a}`] ?? VOICES["0-1"]!;
  const adjustments = recipe.adj.map((value, index) => adjustText(index, value)).filter((item): item is string => Boolean(item));
  const style = [
    `Korean audiobook narration read by ${picked.speaker}.`,
    `Delivery: ${STYLE_TEXT[recipe.s] ?? STYLE_TEXT[0]}.`,
    adjustments.length > 0 ? `Compared with the usual delivery, use ${adjustments.join("; ")}.` : "",
    "Read the text exactly as written, in natural standard Korean.",
  ]
    .filter(Boolean)
    .join(" ");
  return { voice: picked.voice, style };
}

export type InteractionBody = {
  model: string;
  input: Array<{
    type: "user_input";
    content: Array<{ type: "text"; text: string; annotations: Array<{ type: "speech_metadata"; style: string }> }>;
  }>;
  response_format: { type: "audio" };
  generation_config: { speech_config: Array<{ voice: string }> };
};

/** 소리 앱(server/content/tts-single.ts)이 운영에서 쓰는 것과 같은 Interactions 요청 모양 */
export function buildInteractionBody(text: string, recipe: Recipe): InteractionBody {
  const { voice, style } = voiceFor(recipe);
  return {
    model: TTS_MODEL,
    input: [{ type: "user_input", content: [{ type: "text", text, annotations: [{ type: "speech_metadata", style }] }] }],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice }] },
  };
}
