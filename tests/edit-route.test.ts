import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  editRoutePreference,
  isDirectEditModelRejection,
} from "../src/utils/edit-via-responses.js";

describe("editRoutePreference", () => {
  const saved = {
    force: process.env.OPENAI_FORCE_RESPONSES_EDITS,
    legacy: process.env.OPENAI_USE_DIRECT_EDITS,
  };

  afterEach(() => {
    if (saved.force === undefined) delete process.env.OPENAI_FORCE_RESPONSES_EDITS;
    else process.env.OPENAI_FORCE_RESPONSES_EDITS = saved.force;
    if (saved.legacy === undefined) delete process.env.OPENAI_USE_DIRECT_EDITS;
    else process.env.OPENAI_USE_DIRECT_EDITS = saved.legacy;
  });

  it("defaults to the direct endpoint", () => {
    delete process.env.OPENAI_FORCE_RESPONSES_EDITS;
    delete process.env.OPENAI_USE_DIRECT_EDITS;
    assert.equal(editRoutePreference(), "direct");
  });

  it("OPENAI_FORCE_RESPONSES_EDITS=1 pins the Responses fallback", () => {
    process.env.OPENAI_FORCE_RESPONSES_EDITS = "1";
    delete process.env.OPENAI_USE_DIRECT_EDITS;
    assert.equal(editRoutePreference(), "responses");
  });

  it("ignores the deprecated OPENAI_USE_DIRECT_EDITS entirely", () => {
    // In 0.2.0 the var's only meaningful setting was "1" (opt INTO direct,
    // now the default); honoring "0" would silently pin the degraded
    // fallback route for anyone who copied the old .env.example.
    delete process.env.OPENAI_FORCE_RESPONSES_EDITS;
    process.env.OPENAI_USE_DIRECT_EDITS = "0";
    assert.equal(editRoutePreference(), "direct");
    process.env.OPENAI_USE_DIRECT_EDITS = "1";
    assert.equal(editRoutePreference(), "direct");
  });
});

describe("isDirectEditModelRejection", () => {
  it("matches the launch-era endpoint regression", () => {
    assert.equal(
      isDirectEditModelRejection(400, "Invalid value: 'gpt-image-2'. Value must be 'dall-e-2'."),
      true,
    );
  });

  it("does not match other 400s — genuine validation errors must surface", () => {
    assert.equal(isDirectEditModelRejection(400, "Missing required parameter: 'image'."), false);
    assert.equal(
      isDirectEditModelRejection(400, "The model 'gpt-image-2' does not support the 'input_fidelity' parameter."),
      false,
    );
    assert.equal(isDirectEditModelRejection(400, undefined), false);
  });

  it("does not match non-400 statuses", () => {
    assert.equal(
      isDirectEditModelRejection(404, "Invalid value: 'gpt-image-2'. Value must be 'dall-e-2'."),
      false,
    );
    assert.equal(isDirectEditModelRejection(undefined, "Value must be 'dall-e-2'."), false);
  });
});
