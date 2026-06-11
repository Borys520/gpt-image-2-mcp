// Env must be set before the store module is imported — the caps are
// parsed at module load. Each test file runs in its own process, so this
// doesn't leak into other suites.
process.env.GPT_IMAGE_2_SESSION_TTL_MS = "0";
process.env.GPT_IMAGE_2_SESSION_MAX = "0";

import { describe, it } from "node:test";
import assert from "node:assert/strict";

const { createSession, getSession, updateSession, endSession, listSessions } = await import(
  "../src/utils/session-store.js"
);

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

describe("session store with TTL/cap disabled (0)", () => {
  it("TTL=0 disables expiry instead of sweeping everything immediately", () => {
    const s = makeSession("ttl");
    // A naive `cutoff = now - 0` sweep would delete this session at once.
    assert.ok(getSession(s.id), "session must survive with TTL disabled");
  });

  it("MAX=0 removes the session cap", () => {
    const before = listSessions().length;
    const made = Array.from({ length: 25 }, (_, i) => makeSession(`cap-${i}`));
    assert.equal(listSessions().length, before + made.length, "no LRU eviction with cap disabled");
    for (const s of made) endSession(s.id);
  });
});

describe("updateSession", () => {
  it("does NOT resurrect a session the user explicitly ended mid-edit", () => {
    const s = makeSession("tombstone");
    // end_edit_session lands while the 30–60s OpenAI call is in flight…
    endSession(s.id);
    assert.equal(getSession(s.id), undefined);

    // …the in-flight continue still completes and returns its result,
    const updated = updateSession(s, {
      prompt: "turn 2",
      base64: "d29ybGQ=",
      mime: "image/png",
      filePath: "/tmp/tombstone-2.png",
      outputFormat: "png",
    });
    assert.equal(updated.turnCount, 2, "the billed result is still built and returned");

    // …but the explicitly-ended session stays ended.
    assert.equal(getSession(s.id), undefined, "explicit end must not be undone by the upsert");
  });

  it("preserves the session format when the patch carries one", () => {
    const s = makeSession("fmt");
    updateSession(s, {
      prompt: "to webp",
      base64: "d2VicA==",
      mime: "image/webp",
      filePath: "/tmp/fmt-2.webp",
      outputFormat: "webp",
    });
    assert.equal(getSession(s.id)?.outputFormat, "webp");
    endSession(s.id);
  });
});
