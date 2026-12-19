import {
  ANIMATED_VECTOR_MODELS,
  DEFAULT_SVG_AUTHOR_MODEL,
  type Complexity,
  type ImageModelId,
  type OutputFormat,
  type SvgReasoningEffort,
} from "../constants.js";

/**
 * Per-model options added with the 2.5 / 2.6 models: complexity, GIF and SVG
 * output, markup-guided edits. Every rule here was checked against the live
 * API on 2026-12-19; catching them client-side turns a raw 400 into a tool
 * error that says how to fix the call.
 */
export interface ModelOptions {
  model: ImageModelId;
  outputFormat: OutputFormat;
  n?: number;
  complexity?: Complexity;
  frameCount?: number;
  frameDurationMs?: number;
  svgModel?: string;
  svgReasoningEffort?: SvgReasoningEffort;
  outputCompression?: number;
  hasMask?: boolean;
  hasMarkup?: boolean;
}

export type ModelOptionsCheck = { ok: true } | { ok: false; error: string };

export function validateModelOptions(o: ModelOptions): ModelOptionsCheck {
  const fail = (error: string): ModelOptionsCheck => ({ ok: false, error });
  const animatedVector = ANIMATED_VECTOR_MODELS.includes(o.model);
  const fmt = o.outputFormat;

  if ((fmt === "gif" || fmt === "svg") && !animatedVector) {
    return fail(
      `output_format "${fmt}" needs a 2.6 model (gpt-image-2.6-sunburst or gpt-image-2.6-flare); ` +
        `${o.model} only returns png, jpeg or webp.`,
    );
  }
  if ((o.frameCount != null || o.frameDurationMs != null) && fmt !== "gif") {
    return fail('frame_count and frame_duration_ms only apply to output_format "gif".');
  }
  if ((o.svgModel != null || o.svgReasoningEffort != null) && fmt !== "svg") {
    return fail('svg_model and svg_reasoning_effort only apply to output_format "svg".');
  }
  if ((fmt === "gif" || fmt === "svg") && o.outputCompression != null) {
    return fail(`output_compression is not supported for ${fmt} output.`);
  }
  if (fmt === "svg" && (o.n ?? 1) > 1) {
    return fail("SVG output makes one image per call (n must be 1).");
  }
  if (fmt === "gif" && o.hasMask) {
    return fail("GIF output cannot be combined with a mask.");
  }
  if (o.hasMarkup && o.hasMask) {
    return fail("markup and mask cannot be combined: use one or the other.");
  }
  return { ok: true };
}

/** The extra request fields for the options above, ready to spread into an Images API call. */
export function modelRequestFields(o: ModelOptions): Record<string, unknown> {
  return {
    ...(o.complexity ? { complexity: o.complexity } : {}),
    ...(o.outputFormat === "gif" && o.frameCount != null ? { frame_count: o.frameCount } : {}),
    ...(o.outputFormat === "gif" && o.frameDurationMs != null ? { frame_duration_ms: o.frameDurationMs } : {}),
    ...(o.outputFormat === "svg"
      ? {
          svg: {
            model: o.svgModel ?? DEFAULT_SVG_AUTHOR_MODEL,
            ...(o.svgReasoningEffort ? { reasoning: { effort: o.svgReasoningEffort } } : {}),
          },
        }
      : {}),
  };
}

export function mimeTypeFor(format: OutputFormat): string {
  return format === "svg" ? "image/svg+xml" : `image/${format}`;
}
