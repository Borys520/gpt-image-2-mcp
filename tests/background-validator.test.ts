import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { validateBackground } from "../src/utils/background-validator.js";

describe("validateBackground", () => {
  it("allows transparent on the alpha-capable formats", () => {
    for (const fmt of ["png", "webp"] as const) {
      const r = validateBackground({ background: "transparent", effectiveFormat: fmt });
      assert.equal(r.ok, true, `transparent + ${fmt} should pass`);
    }
  });

  it("rejects transparent on jpeg and says which formats to use", () => {
    // The API answers this combination with
    // 400 invalid_transparent_background_output_format; catching it here
    // turns a raw HTTP error into an actionable tool error.
    const r = validateBackground({ background: "transparent", effectiveFormat: "jpeg" });
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.match(r.error, /png or webp/);
      assert.match(r.error, /jpeg/);
    }
  });

  it("ignores the format when the background is not transparent", () => {
    for (const bg of ["auto", "opaque"] as const) {
      for (const fmt of ["png", "jpeg", "webp"] as const) {
        const r = validateBackground({ background: bg, effectiveFormat: fmt });
        assert.equal(r.ok, true, `${bg} + ${fmt} should pass`);
      }
    }
  });
});
