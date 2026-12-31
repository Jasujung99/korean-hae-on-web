import { describe, expect, it } from "vitest";
import { createMemoryContentRepo } from "./memory-repo.ts";
import type { AudioAssetStatus, NewAudioAssetInput } from "./repo.ts";
import { createSupabaseContentRepo } from "./supabase-repo.ts";

const COLUMNS = [
  "audioId", "createdAt", "durationMs", "generatedAt", "id", "itemId", "kind", "reviewedAt", "source", "stale", "status", "voiceKey",
];

const input = (audioId: string, status: AudioAssetStatus): NewAudioAssetInput => ({
  audioId, itemId: null, kind: "word", voiceKey: "erinome", storage: "r2", objectKey: `${audioId}/${status}`, mime: "audio/mp4",
  bytes: 10, durationMs: 500, sha256: "s", status, stale: false, source: "ui_single", model: "m", stylePrompt: "긴 지시문",
  text: "모자", generatedAt: null,
});

describe("화면용 음원 목록(listActiveAudio)", () => {
  it("쓰지 않는 판(교체됨·제외)과 큰 칸을 뺀다", async () => {
    const repo = createMemoryContentRepo();
    for (const status of ["draft", "approved", "superseded", "rejected"] as const) await repo.insertAudioAsset(input(`word-${status}`, status));
    const rows = await repo.listActiveAudio();
    expect(rows.map((row) => row.status).sort()).toEqual(["approved", "draft"]);
    expect(Object.keys(rows[0]!).sort()).toEqual(COLUMNS);
  });

  it("DB에도 필요한 줄과 칸만 달라고 하고 1,000줄씩 이어 받는다", async () => {
    const asked: URLSearchParams[] = [];
    const row = {
      id: "a", audio_id: "word-1-모자--erinome", item_id: null, kind: "word", voice_key: "erinome", duration_ms: 500, status: "approved",
      stale: false, source: "import", generated_at: null, reviewed_at: "2026-12-31T00:00:00Z", created_at: "2026-12-30T00:00:00Z",
    };
    const fetcher = (async (url: string) => {
      const query = new URL(url).searchParams;
      asked.push(query);
      return Response.json(Array.from({ length: query.get("offset") === "0" ? 1000 : 1 }, () => row));
    }) as unknown as typeof fetch;
    const rows = await createSupabaseContentRepo({ url: "https://db.example.test", secretKey: "k" }, fetcher).listActiveAudio();
    expect(rows).toHaveLength(1001);
    expect(Object.keys(rows[0]!).sort()).toEqual(COLUMNS);
    expect(asked.map((query) => query.get("offset"))).toEqual(["0", "1000"]);
    expect(asked[0]!.get("status")).toBe("in.(draft,approved)");
    expect(asked[0]!.get("select")!.split(",")).toHaveLength(COLUMNS.length);
    for (const heavy of ["text", "style_prompt", "sha256", "object_key"]) expect(asked[0]!.get("select")).not.toContain(heavy);
  });
});
