import { describe, expect, it } from "vitest";
import {
  buildReleaseSnapshot,
  snapshotFromReferenceJson,
  snapshotWordAudioBase,
  type ReleaseCandidateAsset,
  type ReleaseCandidateItem,
} from "../../content/snapshot.ts";

// 같은 단어가 두 묶음에 있으면 단어 음원을 함께 쓴다(예: 친구 — ㅈ·ㅊ·ㅉ와 ㄱ·ㅋ·ㄲ).
function sharedPair(): [ReleaseCandidateItem, ReleaseCandidateItem] {
  const template = snapshotFromReferenceJson().items[0]!;
  const word = { ...template, entryId: 5278, word: "친구", status: "approved" as const };
  return [
    { ...word, id: "item-a", groupId: "j_ch_jj" },
    { ...word, id: "item-b", groupId: "g_k_kk" },
  ];
}

const asset = (audioId: string, itemId: string): ReleaseCandidateAsset =>
  ({
    id: `asset-${audioId}`,
    audioId,
    itemId,
    kind: "word",
    text: "친구",
    voiceKey: "charon",
    model: "m",
    storage: "r2",
    objectKey: `${audioId}.m4a`,
    mime: "audio/mp4",
    bytes: 10,
    durationMs: 100,
    sha256: "0".repeat(64),
    stylePrompt: null,
    status: "approved",
    stale: false,
    generatedAt: "2026-11-20T00:00:00Z",
    reviewedAt: "2026-11-20T00:00:00Z",
    createdAt: "2026-11-20T00:00:00Z",
  }) as ReleaseCandidateAsset;

describe("word audio shared by two groups", () => {
  it("stays in the release while any approved word uses it, whichever item it is linked to", () => {
    const [a, b] = sharedPair();
    const base = snapshotWordAudioBase(a);
    expect(snapshotWordAudioBase(b)).toBe(base);
    const audioId = `${base}--charon`;
    const build = (items: ReleaseCandidateItem[]) =>
      buildReleaseSnapshot(items, [], [asset(audioId, a.id)], 1, "2026-11-30T00:00:00Z").snapshot.audio[audioId];

    expect(build([{ ...a, status: "hidden" }, b])).toBeDefined();
    expect(build([b])).toBeDefined();
    expect(build([{ ...a, status: "hidden" }, { ...b, status: "hidden" }])).toBeUndefined();
  });
});
