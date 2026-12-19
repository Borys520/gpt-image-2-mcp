import { z } from "zod";
import {
  BACKGROUNDS,
  COMPLEXITY_LEVELS,
  DEFAULT_MODEL,
  DEFAULT_SVG_AUTHOR_MODEL,
  EDIT_ROUTES,
  GIF_MAX_FRAMES,
  GIF_MIN_FRAMES,
  IMAGE_MODELS,
  MAX_EDIT_IMAGES,
  MAX_N,
  MAX_PROMPT_CHARS,
  MODERATION_LEVELS,
  OUTPUT_FORMATS,
  QUALITY_LEVELS,
  RASTER_OUTPUT_FORMATS,
  SVG_REASONING_EFFORTS,
} from "../constants.js";

/**
 * Shared Zod fragments used by multiple tools. These are raw shapes (not
 * wrapped in z.object()) so the MCP SDK can treat each key as a discrete
 * tool argument for schema introspection.
 */

const MODEL_GUIDE =
  '"gpt-image-2.5-sunburst" (default): best overall quality. ' +
  '"gpt-image-2.5-flare": faster. ' +
  '"gpt-image-2.6-sunburst": newest, fine detail, can also return GIF and SVG. ' +
  '"gpt-image-2.6-flare": fastest (about 6 s), also GIF and SVG. All four cost the same per token.';

export const modelField = z
  .enum(IMAGE_MODELS)
  .default(DEFAULT_MODEL)
  .describe(`Image model. ${MODEL_GUIDE}`);

// Optional (no default) so continue_edit_session can tell "omitted" from an
// explicit choice and keep the session's model; see outputFormatField below.
export const sessionModelField = z
  .enum(IMAGE_MODELS)
  .optional()
  .describe(`Image model for this turn. When omitted, the session keeps the model it started with. ${MODEL_GUIDE}`);

export const complexityField = z
  .enum(COMPLEXITY_LEVELS)
  .optional()
  .describe(
    'How much the model plans the image before rendering, separate from quality: "low", "medium" or "high" ' +
      "(the API default when omitted). Lower is faster for simple images; no extra fee.",
  );

export const frameCountField = z
  .number()
  .int()
  .min(GIF_MIN_FRAMES)
  .max(GIF_MAX_FRAMES)
  .optional()
  .describe(`GIF only: number of frames, ${GIF_MIN_FRAMES}–${GIF_MAX_FRAMES} (default 9).`);

export const frameDurationField = z
  .number()
  .int()
  .min(10)
  .optional()
  .describe("GIF only: delay per frame in milliseconds (default 200; rounded to 10 ms).");

export const svgModelField = z
  .string()
  .min(1)
  .optional()
  .describe(
    `SVG only: the GPT text model that writes the SVG markup from the image model's reference image (default "${DEFAULT_SVG_AUTHOR_MODEL}"). ` +
      "Its tokens are billed separately and reported as svg_usage.",
  );

export const svgReasoningEffortField = z
  .enum(SVG_REASONING_EFFORTS)
  .optional()
  .describe("SVG only: reasoning effort of the SVG author model (its default when omitted).");

export const markupField = z
  .string()
  .optional()
  .describe(
    "Optional transparent PNG drawn over the FIRST input image to show what to change (arrows, circles, scribbles, notes). " +
      "Must have the same width and height as that image and contain transparent pixels; do not flatten it onto the image. " +
      "Works on the 2.5 and 2.6 models; cannot be combined with mask. Accepts the same source types as `images`.",
  );

export const promptField = z
  .string()
  .min(1, "prompt is required")
  .max(MAX_PROMPT_CHARS, `prompt must be ≤ ${MAX_PROMPT_CHARS} characters`)
  .describe(
    "Image description. The GPT Image models handle very detailed prompts; use ALL CAPS or quote literal text you want rendered verbatim.",
  );

export const sizeField = z
  .string()
  .default("auto")
  .describe(
    'Output dimensions. "auto" (default), one of the presets "1024x1024", "1536x1024", "1024x1536", or a custom "WxH" where both edges are multiples of 16, max edge ≤ 3840px, aspect ratio within 1:3–3:1, and total pixels 655,360–8,294,400. Outputs above 2560x1440 are experimental.',
  );

export const qualityField = z
  .enum(QUALITY_LEVELS)
  .default("auto")
  .describe(
    'Rendering quality. "low" for fast drafts, "medium" balanced, "high" for dense layouts and text, ' +
      '"xhigh" and "max" for the finest detail (slower, more output tokens), "auto" (default) lets the model choose.',
  );

export const nField = z
  .number()
  .int()
  .min(1)
  .max(MAX_N)
  .default(1)
  .describe(`How many images to generate (1–${MAX_N}). Each counts toward rate limits and cost.`);

export const backgroundField = z
  .enum(BACKGROUNDS)
  .default("auto")
  .describe(
    'Background behavior. "auto" (default) lets the model pick; "opaque" forces a filled background; ' +
      '"transparent" produces an alpha channel and needs output_format "png" or "webp" ("jpeg" is rejected).',
  );

// Deliberately .optional() rather than .default("png"): the MCP SDK fills
// zod defaults before invoking handlers, which would make "caller omitted
// it" indistinguishable from "caller asked for png" — breaking
// continue_edit_session's inheritance of the session's current format.
export const outputFormatField = z
  .enum(OUTPUT_FORMATS)
  .optional()
  .describe(
    'File format. "png" (default, lossless), "jpeg" (smaller, lossy), "webp" (best compression), ' +
      '"gif" (animated, 2.6 models only; see frame_count) or "svg" (vector, 2.6 models only, one image per call). ' +
      'Only "png" and "webp" can carry a transparent background.',
  );

/** Edit sessions chain raster images only: each turn's output becomes the next turn's input. */
export const sessionOutputFormatField = z
  .enum(RASTER_OUTPUT_FORMATS)
  .optional()
  .describe(
    'File format: "png" (default), "jpeg" or "webp". Sessions feed each output back in as the next input, so GIF and SVG are not offered here. ' +
      "When omitted on continue_edit_session, the session's current format is kept.",
  );

export const outputCompressionField = z
  .number()
  .int()
  .min(0)
  .max(100)
  .optional()
  .describe("Compression level 0–100 for jpeg/webp outputs. Ignored for png; not allowed for gif/svg. Defaults to 100 (minimal compression).");

export const moderationField = z
  .enum(MODERATION_LEVELS)
  .default("auto")
  .describe(
    'Moderation strictness. "auto" (default) applies standard safety filtering; "low" is less restrictive (still subject to OpenAI policy).',
  );

export const outputDirField = z
  .string()
  .optional()
  .describe(
    "Absolute or relative directory where generated images should be written. Defaults to $GPT_IMAGE_2_OUTPUT_DIR or a per-project subfolder under the OS config dir. The directory is created if missing.",
  );

export const filenamePrefixField = z
  .string()
  .max(60)
  .optional()
  .describe(
    "Short label appended to the generated filename so you can find it later (e.g. \"hero-banner\"). Letters/digits/hyphens only; auto-sanitized.",
  );

export const userField = z
  .string()
  .max(256)
  .optional()
  .describe(
    "Optional end-user identifier forwarded to OpenAI for abuse monitoring. Pass a stable hashed user ID, not PII.",
  );

export const imagesArrayField = z
  .array(z.string().min(1))
  .min(1, "Provide at least one image.")
  .max(MAX_EDIT_IMAGES, `edit accepts up to ${MAX_EDIT_IMAGES} images per call.`)
  .describe(
    "Input images. Each entry can be: an absolute file path, a relative path (resolved from CWD), a file:// URL, an http(s):// URL, or a data:image/...;base64,... URL. PNG/WEBP/JPG, up to 50MB each.",
  );

export const maskField = z
  .string()
  .optional()
  .describe(
    "Optional PNG mask — fully transparent pixels mark the editable region. Must match the first input image's dimensions and be <4MB. Accepts the same source types as `images`.",
  );

export const editQualityField = z
  .enum(QUALITY_LEVELS)
  .default("auto")
  .describe("Edit quality — same levels as generate.");

const svgUsageSchema = z
  .object({
    model: z.string(),
    input_tokens: z.number(),
    output_tokens: z.number(),
    reasoning_tokens: z.number().optional(),
    total_tokens: z.number(),
  })
  .partial()
  .passthrough();

/* ------------------------------------------------------------------ */
/* Output schemas — describe the shape of each tool's structuredContent. */
/* ------------------------------------------------------------------ */

const imageMetaSchema = z.object({
  file_path: z.string(),
  filename: z.string(),
  size_bytes: z.number(),
  mime_type: z.string(),
});

const usageSchema = z
  .object({
    input_tokens: z.number(),
    output_tokens: z.number(),
    total_tokens: z.number(),
    input_tokens_details: z
      .object({
        text_tokens: z.number().optional(),
        image_tokens: z.number().optional(),
      })
      .partial()
      .optional(),
    output_tokens_details: z
      .object({
        image_tokens: z.number().optional(),
        text_tokens: z.number().optional(),
      })
      .partial()
      .optional(),
  })
  .nullable();

export const imageResultOutput = {
  model: z.string(),
  prompt: z.string(),
  requested: z.object({
    size: z.string(),
    quality: z.string(),
    n: z.number(),
    format: z.string(),
  }),
  applied: z.object({
    size: z.string().nullable().optional(),
    quality: z.string().nullable().optional(),
    background: z.string().nullable().optional(),
    output_format: z.string(),
  }),
  images: z.array(imageMetaSchema),
  usage: usageSchema,
  svg_usage: svgUsageSchema
    .optional()
    .describe("SVG only: tokens of the SVG author model, billed at that model's rates and not included in cost_usd_estimated."),
  cost_usd_estimated: z.number().nullable(),
  route: z
    .enum(EDIT_ROUTES)
    .optional()
    .describe(
      'Which API route served the request (edit tools only): "direct" = /v1/images/edits, "responses" = Responses-API fallback (one image per call, undercounted cost).',
    ),
  notes: z.array(z.string()).optional().describe("Caveats about how the request was served."),
};

export const sessionImageResultOutput = {
  ...imageResultOutput,
  session_id: z.string(),
  turn: z.number(),
};

export const endSessionOutput = {
  ended: z.boolean(),
  session_id: z.string(),
};

export const listSessionsOutput = {
  sessions: z.array(
    z.object({
      session_id: z.string(),
      created_at: z.string(),
      updated_at: z.string(),
      turns: z.number(),
      last_prompt: z.string(),
      last_image_path: z.string(),
    }),
  ),
};
