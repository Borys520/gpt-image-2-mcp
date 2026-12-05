import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_MODEL_ID, resolveModelId } from "../src/constants.js";

describe("resolveModelId", () => {
  it("defaults to gpt-image-2 when GPT_IMAGE_2_MODEL is unset", () => {
    assert.equal(resolveModelId({}), DEFAULT_MODEL_ID);
    assert.equal(DEFAULT_MODEL_ID, "gpt-image-2");
  });

  it("uses GPT_IMAGE_2_MODEL when set, trimmed", () => {
    assert.equal(resolveModelId({ GPT_IMAGE_2_MODEL: "  gpt-image-2.6-flare " }), "gpt-image-2.6-flare");
  });

  it("falls back to the default for an empty or blank value", () => {
    assert.equal(resolveModelId({ GPT_IMAGE_2_MODEL: "" }), DEFAULT_MODEL_ID);
    assert.equal(resolveModelId({ GPT_IMAGE_2_MODEL: "   " }), DEFAULT_MODEL_ID);
  });
});
