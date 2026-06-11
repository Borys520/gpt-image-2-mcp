// Regression guard: an env key that is SET BUT EMPTY (common in .env files
// and MCP client env blocks) must fall back to the safe defaults — it must
// NOT be read as the "0 = disabled" sentinel (`Number("") === 0`).
process.env.GPT_IMAGE_2_SESSION_MAX = "";
process.env.GPT_IMAGE_2_SESSION_TTL_MS = "   ";

import { describe, it } from "node:test";
import assert from "node:assert/strict";

const { createSession, listSessions } = await import("../src/utils/session-store.js");

describe("session caps with empty env values", () => {
  it("an empty GPT_IMAGE_2_SESSION_MAX keeps the default cap instead of disabling it", () => {
    for (let i = 0; i < 25; i++) {
      createSession({
        lastImageBase64: "aGVsbG8=",
        lastImageMime: "image/png",
        lastImagePath: `/tmp/env-${i}.png`,
        lastPrompt: `prompt-${i}`,
        outputDir: "/tmp",
        outputFormat: "png",
      });
    }
    assert.ok(
      listSessions().length <= 20,
      `default cap of 20 must apply (got ${listSessions().length})`,
    );
  });
});
