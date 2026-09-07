import { z } from "zod";
import {
  BACKGROUNDS,
  EDIT_ROUTES,
  MAX_EDIT_IMAGES,
  MAX_N,
  MAX_PROMPT_CHARS,
  MODERATION_LEVELS,
  OUTPUT_FORMATS,
  QUALITY_LEVELS,
} from "../constants.js";

/**
 * Shared Zod fragments used by multiple tools. These are raw shapes (not
 * wrapped in z.object()) so the MCP SDK can treat each key as a discrete
 * tool argument for schema introspection.
 */

export const promptField = z
  .string()
  .min(1, "prompt is required")
  .max(MAX_PROMPT_CHARS, `prompt must be ≤ ${MAX_PROMPT_CHARS} characters`)
  .describe(
    "Image description. gpt-image-2 handles very detailed prompts; use ALL CAPS or quote literal text you want rendered verbatim.",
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
    'Generation quality. "low" for fast drafts, "medium" balanced (default when model picks), "high" for dense layouts and text, "auto" lets the model choose.',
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
      '"transparent" produces an alpha channel — supported on gpt-image-2 since 2026-08-20 (OpenAI still ' +
      'labels it preview) and requires output_format "png" or "webp" ("jpeg" is rejected).',
  );

// Deliberately .optional() rather than .default("png"): the MCP SDK fills
// zod defaults before invoking handlers, which would make "caller omitted
// it" indistinguishable from "caller asked for png" — breaking
// continue_edit_session's inheritance of the session's current format.
export const outputFormatField = z
  .enum(OUTPUT_FORMATS)
  .optional()
  .describe(
    'File format. "png" (default, lossless), "jpeg" (smaller, lossy), "webp" (best compression). ' +
      'Only "png" and "webp" can carry a transparent background. ' +
      "When omitted on continue_edit_session, the session's current format is kept.",
  );

export const outputCompressionField = z
  .number()
  .int()
  .min(0)
  .max(100)
  .optional()
  .describe("Compression level 0–100 for jpeg/webp outputs. Ignored for png. Defaults to 100 (minimal compression).");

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
  .max(MAX_EDIT_IMAGES, `gpt-image-2 edit accepts up to ${MAX_EDIT_IMAGES} images per call.`)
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
