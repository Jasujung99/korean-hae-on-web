// 목소리 고르기의 단추 이름과 '목소리 조합(recipe)'. 화면과 서버가 함께 쓴다.
// 실제 TTS 목소리 이름과 읽기 지시문은 서버(server/voice-style.ts)에만 둔다. 화면은 번호만 보낸다.

export const GENDERS = ["여성", "남성"] as const;
export const AGES = ["20대", "30–40대", "50–60대", "70대 이상"] as const;
export const STYLES = [
  { label: "차분한 낭독", desc: "고르고 담담하게" },
  { label: "다정한 이야기", desc: "곁에서 읽어 주듯" },
  { label: "또렷한 설명", desc: "정보 글·공부용" },
  { label: "잔잔한 밤 낭독", desc: "잠들기 전, 낮고 느리게" },
] as const;

/**
 * 목소리 조정. 값은 -2 … 0(그대로) … 2. 화면에서는 세 단계(ADJUST_STEPS)만 고른다.
 * '조금 ○○'(±1)와 따뜻함은 이제 고를 수 없지만, 전에 저장한 목소리와 작업 내역이 그대로 읽히게 이름과 자리를 남겨 둔다.
 */
export const ADJUSTMENTS = [
  { name: "높이", words: ["낮게", "조금 낮게", "그대로", "조금 높게", "높게"] },
  { name: "따뜻함", words: ["담담하게", "조금 담담하게", "그대로", "조금 따뜻하게", "따뜻하게"] },
  { name: "발음", words: ["편하게", "조금 편하게", "그대로", "조금 또박또박", "또박또박"] },
  { name: "쉼", words: ["짧게", "조금 짧게", "그대로", "조금 넉넉히", "넉넉히"] },
] as const;
/** 화면에서 고를 수 있는 조정(ADJUSTMENTS의 자리)과 단계 */
export const ADJUST_SHOWN = [0, 2, 3] as const;
export const ADJUST_STEPS = [-2, 0, 2] as const;

export type Adjust = [number, number, number, number];

export type Recipe = {
  /** 0 여성, 1 남성 */
  g: number;
  /** 0 20대 … 3 70대 이상 */
  a: number;
  /** 0 차분한 낭독 … 3 잔잔한 밤 낭독 */
  s: number;
  adj: Adjust;
};

/** 처음 온 사람에게 고른 목소리: 다정한 이야기 · 여성 · 30–40대 */
export const DEFAULT_RECIPE: Recipe = { g: 0, a: 1, s: 1, adj: [0, 0, 0, 0] };

const isInt = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;

/** 밖에서 온 값을 조합으로 읽는다. 하나라도 범위를 벗어나면 null. */
export function parseRecipe(value: unknown): Recipe | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (!isInt(row.g, 0, GENDERS.length - 1) || !isInt(row.a, 0, AGES.length - 1) || !isInt(row.s, 0, STYLES.length - 1)) return null;
  if (!Array.isArray(row.adj) || row.adj.length !== ADJUSTMENTS.length) return null;
  if (!row.adj.every((item) => isInt(item, -2, 2))) return null;
  const [p, w, r, q] = row.adj as number[];
  return { g: row.g, a: row.a, s: row.s, adj: [p!, w!, r!, q!] };
}

export function sameRecipe(left: Recipe, right: Recipe): boolean {
  return recipeKey(left) === recipeKey(right);
}

export function recipeKey(recipe: Recipe): string {
  return `${recipe.g}.${recipe.a}.${recipe.s}.${recipe.adj.join(",")}`;
}

export function hasAdjust(recipe: Recipe): boolean {
  return recipe.adj.some((value) => value !== 0);
}

export function baseOf(recipe: Recipe): Recipe {
  return { g: recipe.g, a: recipe.a, s: recipe.s, adj: [0, 0, 0, 0] };
}

/** 바꾼 것만 적는다. 쉼은 '쉼 조금 넉넉히'처럼 앞에 이름을 붙인다. */
export function adjustWords(recipe: Recipe): string[] {
  return ADJUSTMENTS.flatMap((row, index) => {
    const value = recipe.adj[index] ?? 0;
    if (!value) return [];
    const word = row.words[value + 2] ?? "";
    return [index === 3 ? `쉼 ${word}` : word];
  });
}

/** '다정한 이야기 · 여성 · 30–40대 · 조금 낮게' */
export function describeRecipe(recipe: Recipe): string {
  return [STYLES[recipe.s]?.label ?? "", GENDERS[recipe.g] ?? "", AGES[recipe.a] ?? "", ...adjustWords(recipe)].filter(Boolean).join(" · ");
}

export const SAVED_VOICE_MAX = 20;
export const VOICE_NAME_MAX = 30;

export type SavedVoice = { id: string; name: string; recipe: Recipe };
