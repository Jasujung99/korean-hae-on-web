// 길이·크기·날짜를 읽기 쉬운 말로. 이어 듣기와 작업 내역이 함께 쓴다.
import { mp3Seconds } from "../shared/mp3.ts";
import { CHARS_PER_MINUTE } from "../shared/text.ts";

export const number = (value: number) => value.toLocaleString("ko-KR");

/** '4분 56초', '1시간 2분' */
export function lengthText(seconds: number): string {
  const total = Math.max(1, Math.round(seconds));
  if (total >= 3600) {
    const minutes = Math.round(total / 60);
    return minutes % 60 ? `${Math.floor(minutes / 60)}시간 ${minutes % 60}분` : `${minutes / 60}시간`;
  }
  const [minutes, rest] = [Math.floor(total / 60), total % 60];
  return minutes === 0 ? `${rest}초` : rest === 0 ? `${minutes}분` : `${minutes}분 ${rest}초`;
}

/** 어림한 길이 '약 24분' */
export function roughText(seconds: number): string {
  return `약 ${lengthText(Math.max(1, Math.round(seconds / 60)) * 60)}`;
}

export function sizeText(bytes: number): string {
  const mb = bytes / 1_000_000;
  return mb >= 10 ? `${Math.round(mb)}MB` : `${Math.max(0.1, mb).toFixed(1)}MB`;
}

/** 만든 부분의 길이와, 나머지를 어림해 더한 전체 길이(초) */
export function workSeconds(row: { bytes: number; chars: number; madeChars: number }): { made: number; total: number } {
  const made = mp3Seconds(row.bytes);
  return { made, total: made + (Math.max(0, row.chars - row.madeChars) / CHARS_PER_MINUTE) * 60 };
}

/** 부분 하나를 만드는 데 걸리는 시간(초). 800자에 30~40초로 쟀다. */
const SECONDS_PER_PART = 40;
export const makingMinutes = (parts: number) => Math.max(1, Math.ceil((parts * SECONDS_PER_PART) / 60));

/** '오늘 오후 3:20', '12월 19일', '2025년 12월 19일' */
export function madeOn(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (date.toDateString() === now.toDateString()) {
    const hour = date.getHours();
    return `오늘 ${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
  const day = `${date.getMonth() + 1}월 ${date.getDate()}일`;
  return date.getFullYear() === now.getFullYear() ? day : `${date.getFullYear()}년 ${day}`;
}
