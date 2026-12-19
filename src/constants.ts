/**
 * Canonical constants for the GPT Image models this server offers. Centralized so tools and validators
 * stay in sync with the model's published limits.
 */

/**
 * Image models a caller can pick per call (all four checked against the API on 2026-12-19; same token prices).
 *   - gpt-image-2.5-sunburst  default: highest quality, #1 on the arena text-to-image board in December 2026
 *   - gpt-image-2.5-flare     faster 2.5 tier
 *   - gpt-image-2.6-sunburst  newest (2026-11-04): adds GIF and SVG output; fine detail
 *   - gpt-image-2.6-flare     fastest (about 6 s per image); also GIF and SVG
 * gpt-image-2 itself is deprecated (shutdown 2027-02-10) and no longer offered.
 */
export const IMAGE_MODELS = [
  "gpt-image-2.5-sunburst",
  "gpt-image-2.5-flare",
  "gpt-image-2.6-sunburst",
  "gpt-image-2.6-flare",
] as const;
export type ImageModelId = (typeof IMAGE_MODELS)[number];
export const DEFAULT_MODEL: ImageModelId = "gpt-image-2.5-sunburst";

/** Models that accept output_format "gif" and "svg" (the API answers 400 for the 2.5 models). */
export const ANIMATED_VECTOR_MODELS: readonly ImageModelId[] = ["gpt-image-2.6-sunburst", "gpt-image-2.6-flare"];

/**
 * SVG output needs an author model (`svg.model`) on this account: the image model draws a reference image and the
 * author turns it into SVG markup. Any GPT text model the key can use is accepted; gpt-5.5 is a stable default.
 */
export const DEFAULT_SVG_AUTHOR_MODEL = "gpt-5.5";
export const SVG_REASONING_EFFORTS = ["none", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type SvgReasoningEffort = (typeof SVG_REASONING_EFFORTS)[number];

/** Planning effort, separate from rendering quality. The API default is "high". */
export const COMPLEXITY_LEVELS = ["low", "medium", "high"] as const;
export type Complexity = (typeof COMPLEXITY_LEVELS)[number];

export const GIF_MIN_FRAMES = 2;
export const GIF_MAX_FRAMES = 16;

export const PRESET_SIZES = [
  "auto",
  "1024x1024",
  "1536x1024",
  "1024x1536",
] as const;

export type PresetSize = (typeof PRESET_SIZES)[number];

/** "xhigh" and "max" are accepted by the 2.5 and 2.6 models (checked 2026-12-19); slower and costlier. */
export const QUALITY_LEVELS = ["auto", "low", "medium", "high", "xhigh", "max"] as const;
export type Quality = (typeof QUALITY_LEVELS)[number];

export const OUTPUT_FORMATS = ["png", "jpeg", "webp", "gif", "svg"] as const;
export type OutputFormat = (typeof OUTPUT_FORMATS)[number];

/** Formats an edit session can chain: each turn feeds the last output back in as an edit input. */
export const RASTER_OUTPUT_FORMATS = ["png", "jpeg", "webp"] as const;
export type RasterOutputFormat = (typeof RASTER_OUTPUT_FORMATS)[number];

export const BACKGROUNDS = ["auto", "opaque", "transparent"] as const;
export type Background = (typeof BACKGROUNDS)[number];

/**
 * Output formats that can carry an alpha channel. Asking for
 * `background: "transparent"` with `jpeg` is rejected by the API with
 * `invalid_transparent_background_output_format`; we catch it client-side
 * so the caller gets a clear, actionable message instead of a raw 400.
 */
export const TRANSPARENCY_CAPABLE_FORMATS = ["png", "webp"] as const;

export const MODERATION_LEVELS = ["auto", "low"] as const;
export type Moderation = (typeof MODERATION_LEVELS)[number];

/** Which API path served an edit: the canonical endpoint or the Responses-API fallback. */
export const EDIT_ROUTES = ["direct", "responses"] as const;
export type EditRoute = (typeof EDIT_ROUTES)[number];

export const MAX_EDGE_PX = 3840;
/** Above this pixel count OpenAI labels outputs "experimental" (guide, 2026-09). */
export const EXPERIMENTAL_ABOVE_PIXELS = 2560 * 1440;
export const MIN_TOTAL_PIXELS = 655_360;
export const MAX_TOTAL_PIXELS = 8_294_400;
export const EDGE_STEP = 16;
export const MAX_ASPECT_RATIO = 3;
export const MAX_PROMPT_CHARS = 32_000;
export const MAX_EDIT_IMAGES = 8;
export const MAX_MASK_BYTES = 4 * 1024 * 1024;
export const MAX_INPUT_IMAGE_BYTES = 50 * 1024 * 1024;
export const MAX_N = 10;

/**
 * Approximate per-image prices in USD. Sourced from OpenAI's published
 * image generation guide for gpt-image-2. Used for cost estimation only —
 * the authoritative cost comes back in the `usage` field of the response.
 */
export const APPROX_PRICE_PER_IMAGE: Record<
  "low" | "medium" | "high",
  { "1024x1024": number; "1024x1536": number; "1536x1024": number }
> = {
  low: { "1024x1024": 0.006, "1024x1536": 0.005, "1536x1024": 0.005 },
  medium: { "1024x1024": 0.053, "1024x1536": 0.041, "1536x1024": 0.041 },
  high: { "1024x1024": 0.211, "1024x1536": 0.165, "1536x1024": 0.165 },
};

/** $ per 1M tokens; the same for gpt-image-2 and every 2.5 / 2.6 model (OpenAI model pages, 2026-12-19). */
export const TOKEN_PRICES = {
  image: { input: 8.0, cachedInput: 2.0, output: 30.0 },
  text: { input: 5.0, cachedInput: 1.25, output: 10.0 },
} as const;
