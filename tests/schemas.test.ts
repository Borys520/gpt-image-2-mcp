import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { outputFormatField } from "../src/tools/schemas.js";

describe("outputFormatField", () => {
  it("stays undefined when omitted, so continue_edit_session can inherit the session format", () => {
    // The MCP SDK parses args through the zod shape before invoking handlers.
    // A .default("png") here would make an omitted output_format
    // indistinguishable from an explicit "png" request (regression guard).
    const parsed = z.object({ output_format: outputFormatField }).parse({});
    assert.equal(parsed.output_format, undefined);
  });

  it("still accepts explicit formats", () => {
    const parsed = z.object({ output_format: outputFormatField }).parse({ output_format: "webp" });
    assert.equal(parsed.output_format, "webp");
  });
});
