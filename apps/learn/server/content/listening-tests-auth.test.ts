import { expect, it } from "vitest";
import { createTestAccounts } from "../accounts/test-kit.ts";
import { createAssetsInventoryAudio } from "./runtime.ts";

it("needs a teacher login", async () => {
  const kit = await createTestAccounts({ audio: createAssetsInventoryAudio([]) });
  expect((await kit.app.request("/api/teacher/tests")).status).toBe(401);
  expect((await kit.app.request("/api/teacher/tests/jcj-dictation-01")).status).toBe(401);
  expect((await kit.app.request("/api/teacher/tests/jcj-dictation-01/audio/1-1")).status).toBe(401);
});
