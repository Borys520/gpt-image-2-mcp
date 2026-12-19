import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { mimeTypeFor, modelRequestFields, validateModelOptions } from "../src/utils/model-options.js";
import { responsesRouteLimitation } from "../src/utils/edit-via-responses.js";
import { approximateCost } from "../src/utils/cost.js";
import {
  modelField,
  qualityField,
  sessionModelField,
  sessionOutputFormatField,
} from "../src/tools/schemas.js";

describe("model choice", () => {
  it("defaults to gpt-image-2.5-sunburst and accepts the four models", () => {
    assert.equal(z.object({ model: modelField }).parse({}).model, "gpt-image-2.5-sunburst");
    for (const m of ["gpt-image-2.5-flare", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"]) {
      assert.equal(z.object({ model: modelField }).parse({ model: m }).model, m);
    }
    assert.throws(() => z.object({ model: modelField }).parse({ model: "gpt-image-2" }));
  });

  it("leaves the session model unset when omitted, so the session keeps its own", () => {
    assert.equal(z.object({ model: sessionModelField }).parse({}).model, undefined);
  });

  it("accepts xhigh and max quality", () => {
    for (const q of ["xhigh", "max"]) {
      assert.equal(z.object({ quality: qualityField }).parse({ quality: q }).quality, q);
    }
  });

  it("offers only raster formats to edit sessions", () => {
    assert.throws(() => z.object({ f: sessionOutputFormatField }).parse({ f: "gif" }));
    assert.throws(() => z.object({ f: sessionOutputFormatField }).parse({ f: "svg" }));
  });
});

describe("validateModelOptions", () => {
  const base = { model: "gpt-image-2.6-flare", outputFormat: "png" } as const;

  it("allows GIF and SVG only on the 2.6 models", () => {
    assert.equal(validateModelOptions({ ...base, outputFormat: "gif" }).ok, true);
    assert.equal(validateModelOptions({ ...base, model: "gpt-image-2.6-sunburst", outputFormat: "svg" }).ok, true);
    const r = validateModelOptions({ model: "gpt-image-2.5-sunburst", outputFormat: "gif" });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, /2\.6/);
  });

  it("rejects GIF/SVG-only options on other formats", () => {
    assert.equal(validateModelOptions({ ...base, frameCount: 4 }).ok, false);
    assert.equal(validateModelOptions({ ...base, svgModel: "gpt-5.5" }).ok, false);
  });

  it("rejects compression on GIF/SVG, n>1 on SVG, and mask with GIF or markup", () => {
    assert.equal(validateModelOptions({ ...base, outputFormat: "gif", outputCompression: 80 }).ok, false);
    assert.equal(validateModelOptions({ ...base, outputFormat: "svg", n: 2 }).ok, false);
    assert.equal(validateModelOptions({ ...base, outputFormat: "gif", hasMask: true }).ok, false);
    assert.equal(validateModelOptions({ ...base, hasMask: true, hasMarkup: true }).ok, false);
    assert.equal(validateModelOptions({ ...base, hasMarkup: true }).ok, true);
  });

  it("builds the request fields, with a default SVG author", () => {
    assert.deepEqual(modelRequestFields({ ...base, complexity: "low" }), { complexity: "low" });
    assert.deepEqual(modelRequestFields({ ...base, outputFormat: "gif", frameCount: 4, frameDurationMs: 120 }), {
      frame_count: 4,
      frame_duration_ms: 120,
    });
    assert.deepEqual(modelRequestFields({ ...base, outputFormat: "svg" }), { svg: { model: "gpt-5.5" } });
    assert.deepEqual(modelRequestFields({ ...base, outputFormat: "svg", svgModel: "gpt-5.4-mini", svgReasoningEffort: "low" }), {
      svg: { model: "gpt-5.4-mini", reasoning: { effort: "low" } },
    });
  });

  it("maps SVG to image/svg+xml", () => {
    assert.equal(mimeTypeFor("svg"), "image/svg+xml");
    assert.equal(mimeTypeFor("gif"), "image/gif");
  });
});

describe("Responses fallback limits", () => {
  const params = { model: "gpt-image-2.5-sunburst", prompt: "x", images: [] } as const;

  it("lets plain 2.5 edits through", () => {
    assert.equal(responsesRouteLimitation({ ...params, images: [] }), null);
  });

  it("names what the fallback cannot do", () => {
    assert.match(responsesRouteLimitation({ ...params, images: [], model: "gpt-image-2.6-flare" }) ?? "", /2\.6-flare/);
    assert.match(responsesRouteLimitation({ ...params, images: [], output_format: "gif" }) ?? "", /gif/);
  });
});

describe("approximateCost for the new quality levels", () => {
  it("returns null for xhigh and max (no published per-image table)", () => {
    assert.equal(approximateCost({ quality: "xhigh", size: "1024x1024", n: 1 }), null);
    assert.equal(approximateCost({ quality: "max", size: "1024x1024", n: 1 }), null);
  });
});
