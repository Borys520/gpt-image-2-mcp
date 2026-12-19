import type OpenAI from "openai";
import { APIError } from "openai";
import type { Uploadable } from "openai";
import type { ImagesResponse } from "openai/resources/images";
import type {
  ResponseInputItem,
  Tool,
} from "openai/resources/responses/responses";
import {
  ANIMATED_VECTOR_MODELS,
  type EditRoute,
  type ImageModelId,
  type OutputFormat,
  type Quality,
} from "../constants.js";
import { log } from "./logger.js";
import { modelRequestFields, type ModelOptions } from "./model-options.js";

/** Narrowed view of the `image_generation` tool we pass to the Responses API. */
type ImageGenTool = Extract<Tool, { type: "image_generation" }>;

/**
 * Edits default to the canonical `/v1/images/edits` endpoint. At launch
 * (2026-04-21) that endpoint rejected gpt-image-2 with `400 Invalid value:
 * 'gpt-image-2'. Value must be 'dall-e-2'.`; OpenAI fixed it silently
 * between 2026-04-27 and 2026-05-09 (verified live 2026-06-11). The
 * Responses-API workaround below is kept as a fallback:
 *   - set OPENAI_FORCE_RESPONSES_EDITS=1 to pin the fallback route, or
 *   - it engages automatically if the direct endpoint ever regresses to
 *     the launch-era 400.
 * The legacy OPENAI_USE_DIRECT_EDITS toggle from 0.2.0 is ignored with a
 * warning — in 0.2.0 its only meaningful setting was "1" (opt INTO direct,
 * now the default), so no expressed preference is lost.
 */
let legacyToggleWarned = false;

export function editRoutePreference(): EditRoute {
  const legacy = process.env.OPENAI_USE_DIRECT_EDITS;
  if (legacy !== undefined && !legacyToggleWarned) {
    legacyToggleWarned = true;
    log.warn(
      "OPENAI_USE_DIRECT_EDITS is deprecated and ignored — the direct endpoint is the default since 0.3.0. " +
        "Use OPENAI_FORCE_RESPONSES_EDITS=1 if you want to pin the Responses fallback route.",
    );
  }
  return process.env.OPENAI_FORCE_RESPONSES_EDITS === "1" ? "responses" : "direct";
}

/**
 * The launch-era endpoint bug rejected gpt-image-* with this exact 400.
 * Matched narrowly so genuine validation errors (bad mask, oversized
 * image, …) still surface to the caller instead of being swallowed by
 * the fallback.
 */
export function isDirectEditModelRejection(
  status: number | undefined,
  message: string | undefined,
): boolean {
  return status === 400 && /value must be 'dall-e-2'/i.test(message ?? "");
}

// After a matching rejection we skip the doomed direct attempt for a while
// (so only the first call pays it), but re-probe periodically — MCP servers
// are long-lived and the condition is OpenAI-side and transient.
const DIRECT_RETRY_MS = 10 * 60 * 1000;
let directRejectedAt: number | null = null;

/**
 * Route an edit. Direct endpoint first (unless opted out); on the known
 * regression 400 we fall back to the Responses route. The returned `route`
 * lets callers re-clamp `n` and label the result — the Responses route
 * produces exactly one image per call.
 */
export async function performEdit(
  client: OpenAI,
  params: EditViaResponsesParams & { n?: number },
): Promise<{ response: ImagesResponse; route: EditRoute }> {
  const recentlyRejected =
    directRejectedAt !== null && Date.now() - directRejectedAt < DIRECT_RETRY_MS;
  if (editRoutePreference() === "direct" && !recentlyRejected) {
    try {
      const response = await editViaDirectEndpoint(client, params);
      directRejectedAt = null;
      return { response, route: "direct" };
    } catch (err) {
      if (err instanceof APIError && isDirectEditModelRejection(err.status, err.message)) {
        directRejectedAt = Date.now();
        log.warn(
          "/v1/images/edits rejected gpt-image-2 (launch-era regression resurfaced); " +
            `falling back to the Responses-API route; will re-try the direct endpoint in ${DIRECT_RETRY_MS / 60_000} minutes.`,
        );
      } else {
        throw err;
      }
    }
  }
  const unsupported = responsesRouteLimitation(params);
  if (unsupported) {
    throw new Error(
      `The Responses-API fallback route cannot do this edit: ${unsupported}. ` +
        "Use the direct route (unset OPENAI_FORCE_RESPONSES_EDITS) or drop that option.",
    );
  }
  return { response: await editViaResponses(client, params), route: "responses" };
}

/**
 * The Responses `image_generation` tool takes neither the 2.6 models nor
 * markup, GIF or SVG output (OpenAI docs, 2026-12). Say so instead of
 * silently rerouting to something the caller did not ask for.
 */
export function responsesRouteLimitation(params: EditViaResponsesParams): string | null {
  if (ANIMATED_VECTOR_MODELS.includes(params.model)) return `${params.model} is not available there`;
  if (params.markup) return "markup is not supported there (use a mask instead)";
  if (params.output_format === "gif" || params.output_format === "svg") {
    return `${params.output_format} output is not supported there`;
  }
  return null;
}

/** Direct `/v1/images/edits` call — the default route. */
async function editViaDirectEndpoint(
  client: OpenAI,
  params: EditViaResponsesParams & { n?: number },
): Promise<ImagesResponse> {
  const req: Parameters<typeof client.images.edit>[0] = {
    model: params.model,
    image: params.images.length === 1 ? params.images[0]! : params.images,
    prompt: params.prompt,
    ...(params.mask ? { mask: params.mask } : {}),
    ...(params.markup ? { markup: params.markup } : {}),
    ...(params.size && params.size !== "auto" ? { size: params.size } : {}),
    ...(params.quality && params.quality !== "auto"
      ? { quality: params.quality }
      : {}),
    ...(params.n && params.n > 1 ? { n: params.n } : {}),
    ...(params.background && params.background !== "auto"
      ? { background: params.background }
      : {}),
    ...(params.output_format ? { output_format: params.output_format } : {}),
    ...(params.output_compression != null
      ? { output_compression: params.output_compression }
      : {}),
    ...(params.user ? { user: params.user } : {}),
    ...(params.modelOptions ? modelRequestFields(params.modelOptions) : {}),
  };
  log.info(`editViaDirectEndpoint: calling /v1/images/edits with ${params.model}`);
  // `client.images.edit`'s return type is a union with a streaming variant;
  // we never set `stream: true`, so narrow to the non-streaming response.
  return (await client.images.edit(req)) as ImagesResponse;
}

/**
 * Fallback: route image edits through the Responses API's
 * `image_generation` tool instead of `/v1/images/edits`. This was the
 * default while the direct endpoint rejected gpt-image-2 (launch
 * regression, fixed by 2026-05-09); it stays available in case the
 * endpoint regresses again, or pinned via OPENAI_FORCE_RESPONSES_EDITS=1.
 *
 * Trade-offs versus the direct endpoint: one image per call (no n>1), and
 * `usage` only covers the host chat model's tokens — the image tool is
 * billed separately, so cost estimates undercount. The host model defaults
 * to `gpt-4.1-mini`, overridable via `OPENAI_RESPONSES_EDIT_MODEL`; we
 * force the tool via `tool_choice: { type: 'image_generation' }`.
 */

export interface EditViaResponsesParams {
  model: ImageModelId;
  prompt: string;
  images: Uploadable[];
  mask?: Uploadable;
  /** Transparent PNG annotation layer over the first image (2.5 / 2.6 models, direct route only). */
  markup?: Uploadable;
  /** complexity / GIF / SVG settings, already validated by validateModelOptions. */
  modelOptions?: ModelOptions;
  /** "auto", a preset, or a custom "WxH" already validated by validateSize. */
  size?: string;
  quality?: Quality;
  background?: "transparent" | "opaque" | "auto";
  output_format?: OutputFormat;
  output_compression?: number;
  user?: string;
}

const HOST_MODEL = process.env.OPENAI_RESPONSES_EDIT_MODEL || "gpt-4.1-mini";

async function editViaResponses(
  client: OpenAI,
  params: EditViaResponsesParams,
): Promise<ImagesResponse> {
  const uploadedFileIds: string[] = [];
  let maskFileId: string | undefined;

  try {
    log.info(
      `editViaResponses: uploading ${params.images.length} image(s)${params.mask ? " + mask" : ""} as files, host_model=${HOST_MODEL}`,
    );
    // Upload concurrently, but record every id that succeeded BEFORE
    // throwing on any failure — the finally block below deletes them, so a
    // partial failure doesn't orphan files on OpenAI's side.
    const uploads = await Promise.allSettled([
      ...params.images.map((img) => client.files.create({ file: img, purpose: "vision" })),
      ...(params.mask ? [client.files.create({ file: params.mask, purpose: "vision" })] : []),
    ]);
    uploads.forEach((r, i) => {
      if (r.status !== "fulfilled") return;
      if (params.mask && i === uploads.length - 1) maskFileId = r.value.id;
      else uploadedFileIds.push(r.value.id);
    });
    const failed = uploads.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;

    const messageItem: ResponseInputItem.Message = {
      role: "user",
      content: [
        { type: "input_text", text: params.prompt },
        ...uploadedFileIds.map(
          (fid) =>
            ({ type: "input_image", file_id: fid, detail: "auto" }) as const,
        ),
      ],
    };

    const imageTool: ImageGenTool = {
      type: "image_generation",
      model: params.model,
      action: "edit",
    };
    if (params.size && params.size !== "auto") imageTool.size = params.size;
    if (params.quality && params.quality !== "auto") imageTool.quality = params.quality;
    if (params.background && params.background !== "auto") imageTool.background = params.background;
    if (params.output_format) imageTool.output_format = params.output_format;
    if (params.output_compression != null) imageTool.output_compression = params.output_compression;
    if (maskFileId) imageTool.input_image_mask = { file_id: maskFileId };

    const resp = await client.responses.create({
      model: HOST_MODEL,
      input: [messageItem],
      tools: [imageTool],
      tool_choice: { type: "image_generation" },
      ...(params.user ? { user: params.user } : {}),
    });

    const call = resp.output?.find(
      (o): o is typeof o & { type: "image_generation_call"; result: string | null; status: string } =>
        o.type === "image_generation_call",
    );
    if (!call) {
      const outTypes = (resp.output ?? []).map((o) => o.type).join(", ") || "none";
      throw new Error(
        `Responses API did not return an image_generation_call output (got: ${outTypes}). The host model may have refused to invoke the tool.`,
      );
    }
    if (call.status !== "completed") {
      throw new Error(`Image edit did not complete: status=${call.status}.`);
    }
    if (!call.result) {
      throw new Error("Responses API returned image_generation_call with no base64 result.");
    }

    const usage = resp.usage
      ? {
          input_tokens: resp.usage.input_tokens ?? 0,
          output_tokens: resp.usage.output_tokens ?? 0,
          total_tokens: resp.usage.total_tokens ?? 0,
          input_tokens_details: {
            text_tokens:
              (resp.usage.input_tokens_details as { text_tokens?: number } | undefined)?.text_tokens ??
              resp.usage.input_tokens ??
              0,
            image_tokens:
              (resp.usage.input_tokens_details as { image_tokens?: number } | undefined)?.image_tokens ?? 0,
          },
          output_tokens_details: {
            image_tokens:
              (resp.usage.output_tokens_details as { image_tokens?: number } | undefined)?.image_tokens ??
              resp.usage.output_tokens ??
              0,
            text_tokens:
              (resp.usage.output_tokens_details as { text_tokens?: number } | undefined)?.text_tokens ?? 0,
          },
        }
      : undefined;

    // The whole literal is asserted: ImagesResponse.size is a closed preset
    // union, but gpt-image-2 accepts custom "WxH" strings we pass through.
    return {
      created: Math.floor(Date.now() / 1000),
      data: [{ b64_json: call.result }],
      ...(imageTool.size ? { size: imageTool.size } : {}),
      ...(imageTool.quality ? { quality: imageTool.quality } : {}),
      ...(imageTool.background ? { background: imageTool.background } : {}),
      ...(imageTool.output_format ? { output_format: imageTool.output_format } : {}),
      ...(usage ? { usage } : {}),
    } as ImagesResponse;
  } finally {
    await Promise.allSettled([
      ...uploadedFileIds.map((id) =>
        client.files.delete(id).catch((err) => log.debug("cleanup file delete failed", id, (err as Error).message)),
      ),
      ...(maskFileId
        ? [client.files.delete(maskFileId).catch((err) => log.debug("cleanup mask delete failed", (err as Error).message))]
        : []),
    ]);
  }
}
