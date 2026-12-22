import { describe, expect, it } from "vitest";
import { countChars, cutToChars, firstSentence, LONE_SURROGATE, monthKey, nextMonthStart, PART_MAX, splitParts } from "./text.ts";
import { adjustWords, describeRecipe, parseRecipe } from "./voices.ts";

const sentence = (n: number) => `${n}번째 문장은 이렇게 조금 길게 써서 나누기를 시험해 보는 글이에요.`;
const paragraph = (from: number, count: number) => Array.from({ length: count }, (_, i) => sentence(from + i)).join(" ");

describe("countChars", () => {
  it("counts without spaces and line breaks", () => {
    expect(countChars("가 나\n다\t라  ")).toBe(4);
    expect(countChars("")).toBe(0);
  });
});

describe("splitParts", () => {
  const text = [paragraph(1, 12), paragraph(20, 30), paragraph(60, 4), "⁂", paragraph(80, 40)].join("\n\n");
  const parts = splitParts(text);

  it("keeps every character in order", () => {
    expect(parts.map((part) => part.text).join("").replace(/\s/g, "")).toBe(text.replace(/[\s⁂]/g, ""));
    expect(parts.reduce((sum, part) => sum + part.chars, 0)).toBe(countChars(text.replace(/⁂/g, "")));
  });

  it("starts with a short first part and keeps the rest under the part limit", () => {
    expect(parts[0]!.text.length).toBeGreaterThanOrEqual(150);
    expect(parts[0]!.text.length).toBeLessThanOrEqual(480);
    for (const part of parts) expect(part.text.length).toBeLessThanOrEqual(PART_MAX);
  });

  it("always breaks at a scene mark and flags it", () => {
    const flagged = parts.filter((part) => part.sceneStart);
    expect(flagged).toHaveLength(1);
    expect(flagged[0]!.text.startsWith("80번째")).toBe(true);
  });

  it("ends parts at sentence ends", () => {
    for (const part of parts) expect(part.text.trim().endsWith(".")).toBe(true);
  });

  it("handles short text and text without punctuation", () => {
    expect(splitParts("짧은 글.")).toHaveLength(1);
    const long = "가나다라마바사 ".repeat(600);
    const rows = splitParts(long);
    for (const part of rows) expect(part.text.length).toBeLessThanOrEqual(PART_MAX);
    expect(rows.map((part) => part.text).join("").replace(/\s/g, "")).toBe(long.replace(/\s/g, ""));
  });

  it("returns nothing for empty text", () => {
    expect(splitParts("   \n\n ")).toEqual([]);
  });
});

describe("cutToChars", () => {
  it("cuts at the last sentence end before the limit", () => {
    const text = paragraph(1, 400);
    const cut = cutToChars(text, 10_000);
    expect(countChars(cut)).toBeLessThanOrEqual(10_000);
    expect(countChars(cut)).toBeGreaterThan(9_000);
    expect(cut.endsWith(".")).toBe(true);
  });

  it("leaves short text alone", () => {
    expect(cutToChars("짧은 글.", 10)).toBe("짧은 글.");
  });
});

describe("firstSentence", () => {
  it("takes the first sentence of the first paragraph", () => {
    expect(firstSentence("첫 문장이에요. 둘째 문장.\n\n다음 문단.")).toBe("첫 문장이에요.");
    expect(firstSentence("가".repeat(500)).length).toBeLessThanOrEqual(200);
  });
});

describe("months in Korean time", () => {
  it("rolls over at midnight in Seoul", () => {
    expect(monthKey(new Date("2026-12-31T14:59:00Z"))).toBe("2026-12");
    expect(monthKey(new Date("2026-12-31T15:00:00Z"))).toBe("2027-01");
    expect(nextMonthStart(new Date("2026-12-17T00:00:00Z"))).toBe("2027-01-01");
    expect(nextMonthStart(new Date("2027-02-10T00:00:00Z"))).toBe("2027-03-01");
  });
});

describe("recipes", () => {
  it("accepts only whole numbers in range", () => {
    expect(parseRecipe({ g: 0, a: 1, s: 1, adj: [0, 0, 0, 0] })).not.toBeNull();
    expect(parseRecipe({ g: 0, a: 1, s: 1, adj: [0, 0, 0] })).toBeNull();
    expect(parseRecipe({ g: 0.5, a: 1, s: 1, adj: [0, 0, 0, 0] })).toBeNull();
    expect(parseRecipe({ g: 0, a: 4, s: 1, adj: [0, 0, 0, 0] })).toBeNull();
    expect(parseRecipe("x")).toBeNull();
  });

  it("keeps naming the finer steps and warmth saved before they left the screen", () => {
    const recipe = { g: 0, a: 1, s: 1, adj: [-1, 1, 0, 1] as [number, number, number, number] };
    expect(adjustWords(recipe)).toEqual(["조금 낮게", "조금 따뜻하게", "쉼 조금 넉넉히"]);
    expect(describeRecipe(recipe)).toBe("다정한 이야기 · 여성 · 30–40대 · 조금 낮게 · 조금 따뜻하게 · 쉼 조금 넉넉히");
    expect(adjustWords({ ...recipe, adj: [-2, 0, 2, 2] })).toEqual(["낮게", "또박또박", "쉼 넉넉히"]);
  });
});

describe("emoji at a cut", () => {
  it("never splits an emoji in two, wherever the cut falls", () => {
    for (const lead of ["", "가"]) {
      const text = lead + "\u{1F600}".repeat(1500);
      const parts = splitParts(text);
      expect(parts.length).toBeGreaterThan(1);
      expect(parts.map((part) => part.text).join("").replaceAll(" ", "") === text).toBe(true);
      for (const part of parts) expect(part.text.search(LONE_SURROGATE)).toBe(-1);
      for (const max of [80, 81]) {
        expect(firstSentence(text, max).search(LONE_SURROGATE)).toBe(-1);
        expect(cutToChars(text, max).search(LONE_SURROGATE)).toBe(-1);
      }
    }
  });
});
