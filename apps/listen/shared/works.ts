// 작업 내역(만든 글과 소리)의 모양. 화면과 서버가 함께 쓴다.
import { firstSentence, normalizeText, splitParts, type Part } from "./text.ts";
import type { Recipe } from "./voices.ts";

/** 링크 하나에 둘 수 있는 작업 수 */
export const WORK_MAX = 500;

/** 목록의 한 줄 */
export type WorkSummary = {
  id: string;
  title: string;
  recipe: Recipe;
  chars: number;
  partCount: number;
  /** 보관한 부분 수, 그 글자 수, 소리 크기 합 */
  madeCount: number;
  madeChars: number;
  bytes: number;
  createdAt: string;
};

export type MadePart = { index: number; recipe: Recipe; bytes: number };

export type WorkDetail = {
  id: string;
  title: string;
  text: string;
  parts: Array<{ text: string; sceneStart: boolean; chars: number }>;
  recipe: Recipe;
  createdAt: string;
  made: MadePart[];
};

const TITLE_MAX = 80;

/** 제목은 글의 첫 문장. 장면 표시(⁂)만 있는 줄은 건너뛴다. */
export function workTitle(text: string): string {
  return firstSentence(text.replace(/^[ \t]*⁂[⁂ \t]*$/gmu, ""), TITLE_MAX) || "제목 없는 글";
}

/** 저장할 글과 나눈 부분들. 읽을 글자가 없으면 null */
export function draftWork(input: string): { title: string; text: string; parts: Part[]; chars: number } | null {
  const text = normalizeText(input);
  const parts = splitParts(text);
  if (parts.length === 0) return null;
  // 장면 표시(⁂)는 읽지 않으므로 세지 않는다. 부분들의 합이라, 다 만들면 만든 글자 수와 같아진다.
  return { title: workTitle(text), text, parts, chars: parts.reduce((sum, part) => sum + part.chars, 0) };
}

/** 저장해 둔 부분을 화면이 쓰는 모양으로 */
export function partOf(row: WorkDetail["parts"][number], index: number): Part {
  return { ...row, index, paragraphs: row.text.split(/\n\n/).map((item) => item.trim()).filter(Boolean) };
}

/** 받는 파일 이름. 파일 이름에 못 쓰는 글자는 뺀다. */
export function fileName(title: string, extension: "mp3" | "txt"): string {
  const clean = title
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const base = [...clean].slice(0, 40).join("").replace(/[.\s…]+$/u, "");
  return `${base || "해온 듣기"}.${extension}`;
}
