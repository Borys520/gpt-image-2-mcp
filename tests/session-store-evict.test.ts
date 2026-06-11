// Env must be set before the store module is imported — caps are parsed at
// module load, and each test file runs in its own process.
process.env.GPT_IMAGE_2_SESSION_MAX = "2";
delete process.env.GPT_IMAGE_2_SESSION_TTL_MS;

import { describe, it } from "node:test";
import assert from "node:assert/strict";

const { createSession, getSession, updateSession } = await import("../src/utils/session-store.js");

function makeSession(tag: string) {
  return createSession({
    lastImageBase64: "aGVsbG8=",
    lastImageMime: "image/png",
    lastImagePath: `/tmp/${tag}.png`,
    lastPrompt: `prompt-${tag}`,
    outputDir: "/tmp",
    outputFormat: "png",
  });
}

describe("updateSession after LRU eviction", () => {
  it("upserts a session that was evicted while its edit was in flight", () => {
    const victim = makeSession("victim");
    // Two more sessions push past MAX=2 and LRU-evict the victim — exactly
    // what concurrent start_edit_session calls do during a 30–60s edit.
    makeSession("filler-1");
    makeSession("filler-2");
    assert.equal(getSession(victim.id), undefined, "victim must be evicted (precondition)");

    const updated = updateSession(victim, {
      prompt: "turn 2",
      base64: "d29ybGQ=",
      mime: "image/png",
      filePath: "/tmp/victim-2.png",
      outputFormat: "png",
    });

    assert.equal(updated.turnCount, 2);
    assert.ok(getSession(victim.id), "evicted session must be re-inserted, not thrown away");
    assert.equal(getSession(victim.id)?.lastPrompt, "turn 2");
  });
});
