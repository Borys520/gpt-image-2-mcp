import {
  TRANSPARENCY_CAPABLE_FORMATS,
  type Background,
  type OutputFormat,
} from "../constants.js";

export type BackgroundCheck = { ok: true } | { ok: false; error: string };

const ALPHA_FORMATS = new Set<string>(TRANSPARENCY_CAPABLE_FORMATS);

/**
 * gpt-image-2 gained transparent backgrounds on 2026-08-20 (still labelled
 * preview by OpenAI). The one hard rule is the output format: alpha needs
 * `png` or `webp`. Asking for `jpeg` instead earns a
 * `400 invalid_transparent_background_output_format`, so we check it here
 * and return a message that says how to fix it.
 *
 * `effectiveFormat` must be the format the request will actually use — the
 * caller's `output_format` if given, otherwise the default or, for
 * continue_edit_session, the format inherited from the session.
 */
export function validateBackground(params: {
  background: Background;
  effectiveFormat: OutputFormat;
}): BackgroundCheck {
  const { background, effectiveFormat } = params;
  if (background !== "transparent") return { ok: true };
  if (ALPHA_FORMATS.has(effectiveFormat)) return { ok: true };
  return {
    ok: false,
    error:
      `background: "transparent" cannot be combined with output_format: "${effectiveFormat}" — ` +
      `${effectiveFormat} has no alpha channel. Use ${TRANSPARENCY_CAPABLE_FORMATS.join(" or ")}, ` +
      `or set background to "auto" / "opaque".`,
  };
}
