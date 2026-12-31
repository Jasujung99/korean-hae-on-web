// 실제 발음: 음성 모델에 글자 대신 보낼 글자(예: 신다 → 신따).
// 화면·사전·게시본의 글자는 바꾸지 않는다.
// 음원 이름(목소리 뺀 것, 예: word-pair-신다)마다 하나라서, 같은 음원을 쓰는 칸은 발음도 함께 쓴다.
// 예문은 음원 이름에 글자 해시를 붙인 이름(snapshot.ts sentenceReadingBase)으로 저장한다.

export const MAX_READING_LENGTH = 80;
export const READING_HINT = "실제 발음은 한글로만 써 주세요. 긴소리는 ː로 적어요.";

export const SENTENCE_READING_HINT = `예문의 실제 발음은 한글로 ${MAX_READING_LENGTH}자까지 써 주세요. 긴소리는 ː로 적어요.`;

/** 음원 이름 → 실제 발음. 글자 그대로 읽는 소리는 들어 있지 않다. */
export type SoundReadings = ReadonlyMap<string, string>;

export type ParsedReading = { ok: true; /** null이면 글자 그대로 */ reading: string | null } | { ok: false };

/**
 * 적은 발음을 다듬는다. 사전에서 복사한 대괄호는 빼고 쌍점은 긴소리표(ː)로 바꾼다.
 * 쉼표·꺾쇠 같은 기호는 받지 않는다. 음성 모델이 쉬거나 지시로 알아들을 수 있고, PC 묶음은 쉼에서 소리를 자른다.
 */
export function parseReading(raw: unknown, word: string): ParsedReading {
  if (typeof raw !== "string") return { ok: false };
  const spelling = word.normalize("NFC").trim();
  const typed = raw.normalize("NFC").trim();
  if (typed === spelling) return { ok: true, reading: null };
  const reading = typed
    .replace(/[[\]［］]/g, "")
    .replace(/[:：∶꞉]/g, "ː")
    .replace(/\s+/g, " ")
    .trim();
  if (!reading || reading === spelling) return { ok: true, reading: null };
  if (reading.length > MAX_READING_LENGTH || !/^[가-힣][가-힣ː ]*$/.test(reading)) return { ok: false };
  return { ok: true, reading };
}

/**
 * 예문의 발음을 다듬는다. 단어와 달리 문장 부호를 받는다(억양과 쉼이 달라지지 않게).
 * 숫자·로마자처럼 다른 글자는 예문에 이미 있는 것만 받는다. 대괄호와 쌍점은 예문에 없을 때만 사전 표기로 본다.
 */
export function parseSentenceReading(raw: unknown, sentence: string): ParsedReading {
  if (typeof raw !== "string") return { ok: false };
  const spelling = sentence.normalize("NFC").replace(/\s+/g, " ").trim();
  let reading = raw.normalize("NFC");
  if (!/[[\]［］]/.test(spelling)) reading = reading.replace(/[[\]［］]/g, "");
  if (!/[:：∶꞉]/.test(spelling)) reading = reading.replace(/[:：∶꞉]/g, "ː");
  reading = reading.replace(/\s+/g, " ").trim();
  if (!reading || reading === spelling) return { ok: true, reading: null };
  const usable = [...reading].every((char) => /[가-힣ː .,?!…~'"‘’“”]/.test(char) || spelling.includes(char));
  if (reading.length > MAX_READING_LENGTH || !usable || !/[가-힣]/.test(reading)) return { ok: false };
  return { ok: true, reading };
}

/** 음원 자산·로컬 meta의 settings에 남긴, 그 음원을 만들 때 쓴 실제 발음. 글자 그대로 만들었으면 null */
export function readingUsed(settings: unknown): string | null {
  const reading = settings && typeof settings === "object" ? (settings as { reading?: unknown }).reading : null;
  return typeof reading === "string" && reading ? reading : null;
}
