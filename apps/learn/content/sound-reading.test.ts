import { describe, expect, it } from "vitest";
import { MAX_READING_LENGTH, parseReading, parseSentenceReading, readingUsed } from "./sound-reading.ts";

describe("실제 발음 다듬기", () => {
  const reading = (raw: unknown, word = "신다") => {
    const parsed = parseReading(raw, word);
    return parsed.ok ? parsed.reading : "거절";
  };

  it("단어와 같거나 비우면 글자 그대로 읽는 것으로 본다", () => {
    expect(reading("신다")).toBeNull();
    expect(reading("  신다 ")).toBeNull();
    expect(reading("")).toBeNull();
    expect(reading("[ ]")).toBeNull();
    expect(reading("[신다]")).toBeNull();
    // 자모가 풀린 글자(맥에서 붙여 넣은 글)도 같은 글자로 본다.
    expect(reading("신다".normalize("NFD"))).toBeNull();
    // 한글이 아닌 글자가 든 단어도 기본값 그대로면 저장된다.
    expect(reading("1층", "1층")).toBeNull();
  });

  it("사전에서 복사한 발음의 대괄호는 빼고 쌍점은 긴소리표로 바꾼다", () => {
    expect(reading("신따")).toBe("신따");
    expect(reading("[신ː따]")).toBe("신ː따");
    expect(reading("[ 신:따 ]")).toBe("신ː따");
    expect(reading("신 :  따")).toBe("신 ː 따");
    expect(reading("신따".normalize("NFD"))).toBe("신따");
  });

  it("음성 모델이 쉬거나 지시로 알아들을 수 있는 글자는 받지 않는다", () => {
    for (const raw of ["신따, 신다", "신따/신다", "<long pause>", "신따.", "sinta", "ㅅㅣㄴ따", "ː신따", "가".repeat(MAX_READING_LENGTH + 1), null, 3]) {
      expect(reading(raw)).toBe("거절");
    }
  });
});

describe("예문의 실제 발음 다듬기", () => {
  const sentence = "여권에 붙일 증명사진을 새로 찍었어요.";
  it("문장 부호는 그대로 두고, 비우거나 예문과 같으면 예문 그대로 읽는다", () => {
    expect(parseSentenceReading("여꿔네 부칠 증명사지늘, 새로 찌거써요.", sentence)).toEqual({ ok: true, reading: "여꿔네 부칠 증명사지늘, 새로 찌거써요." });
    expect(parseSentenceReading(`  ${sentence}\n`, sentence)).toEqual({ ok: true, reading: null });
    expect(parseSentenceReading("", sentence)).toEqual({ ok: true, reading: null });
    expect(parseSentenceReading("[눈:이 와요.]", "눈이 와요.")).toEqual({ ok: true, reading: "눈ː이 와요." });
  });

  it("숫자·로마자·쌍점은 예문에 있는 것만 받는다", () => {
    expect(parseSentenceReading("A: 3시에 마나요.", "A: 3시에 만나요.")).toEqual({ ok: true, reading: "A: 3시에 마나요." });
    for (const bad of ["3시에 마나요.", "<long pause> 만나요", "...", "가".repeat(81), null]) {
      expect(parseSentenceReading(bad, "세 시에 만나요.")).toEqual({ ok: false });
    }
  });
});

it("음원에 남긴 실제 발음을 읽는다. 없거나 모양이 다르면 글자 그대로 만든 것으로 본다", () => {
  expect(readingUsed({ method: "per_content_group", reading: "신따" })).toBe("신따");
  for (const settings of [undefined, null, "신따", {}, { reading: "" }, { reading: 3 }]) expect(readingUsed(settings)).toBeNull();
});
