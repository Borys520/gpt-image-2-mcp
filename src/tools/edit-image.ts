import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { DEFAULT_MODEL, type OutputFormat } from "../constants.js";
import { describeOpenAIError, getClient } from "../openai-client.js";
import { validateBackground } from "../utils/background-validator.js";
import { performEdit } from "../utils/edit-via-responses.js";
import { loadImage, loadMask, validateEditImageCount } from "../utils/file-input.js";
import { log } from "../utils/logger.js";
import { validateModelOptions } from "../utils/model-options.js";
import { resolveOutputDir } from "../utils/output-dir.js";
import { buildImageResult } from "../utils/result-builder.js";
import { validateSize } from "../utils/size-validator.js";
import { toolError } from "./tool-error.js";
import {
  backgroundField,
  complexityField,
  editQualityField,
  filenamePrefixField,
  frameCountField,
  frameDurationField,
  imageResultOutput,
  imagesArrayField,
  markupField,
  maskField,
  modelField,
  nField,
  outputCompressionField,
  outputDirField,
  outputFormatField,
  promptField,
  sizeField,
  svgModelField,
  svgReasoningEffortField,
  userField,
} from "./schemas.js";

const inputSchema = {
  prompt: promptField,
  model: modelField,
  images: imagesArrayField,
  mask: maskField,
  markup: markupField,
  size: sizeField,
  quality: editQualityField,
  complexity: complexityField,
  n: nField,
  background: backgroundField,
  output_format: outputFormatField,
  output_compression: outputCompressionField,
  frame_count: frameCountField,
  frame_duration_ms: frameDurationField,
  svg_model: svgModelField,
  svg_reasoning_effort: svgReasoningEffortField,
  output_dir: outputDirField,
  filename_prefix: filenamePrefixField,
  user: userField,
};

export function registerEditImage(server: McpServer): void {
  server.registerTool(
    "edit_image",
    {
      title: "Edit Image",
      description:
        "Edit or compose images with OpenAI's GPT Image models (pick one with `model`; default gpt-image-2.5-sunburst). " +
        "Give 1–8 input images plus a text prompt; optionally include a PNG mask whose transparent regions mark " +
        "what to change, or a `markup` PNG with arrows, circles or notes drawn over the first image to show the change " +
        "(mask and markup both apply to the first image and cannot be combined). Great for: swap backgrounds, retouch products, " +
        "combine multiple reference images into one composition, maintain a character across scenes. " +
        "Inputs are always processed at high fidelity (no input_fidelity knob needed). " +
        'Pass background: "transparent" (with png/webp output) to cut the subject out onto alpha. ' +
        "The edited image is saved to disk and returned inline.",
      inputSchema,
      outputSchema: imageResultOutput,
      annotations: {
        title: "Edit Image",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args): Promise<CallToolResult> => {
      try {
        validateEditImageCount(args.images.length);
        const sizeCheck = validateSize(args.size ?? "auto");
        if (!sizeCheck.ok) return toolError(sizeCheck.error);

        const outputDir = resolveOutputDir(args.output_dir);
        const outputFormat = (args.output_format ?? "png") as OutputFormat;
        const quality = args.quality ?? "auto";
        const background = args.background ?? "auto";
        const requestedN = args.n ?? 1;
        const model = args.model ?? DEFAULT_MODEL;
        const modelOptions = {
          model,
          outputFormat,
          n: requestedN,
          complexity: args.complexity,
          frameCount: args.frame_count,
          frameDurationMs: args.frame_duration_ms,
          svgModel: args.svg_model,
          svgReasoningEffort: args.svg_reasoning_effort,
          outputCompression: args.output_compression,
          hasMask: !!args.mask,
          hasMarkup: !!args.markup,
        };
        const optionsCheck = validateModelOptions(modelOptions);
        if (!optionsCheck.ok) return toolError(optionsCheck.error);

        const bgCheck = validateBackground({ background, effectiveFormat: outputFormat });
        if (!bgCheck.ok) return toolError(bgCheck.error);

        log.info("edit_image call", {
          promptPreview: args.prompt.slice(0, 80),
          model,
          inputCount: args.images.length,
          hasMask: !!args.mask,
          hasMarkup: !!args.markup,
          size: sizeCheck.canonical,
          quality,
          background,
          n: requestedN,
        });

        const [uploadables, mask, markup] = await Promise.all([
          Promise.all(args.images.map((s) => loadImage(s))),
          args.mask ? loadMask(args.mask) : undefined,
          args.markup ? loadImage(args.markup) : undefined,
        ]);

        const client = getClient();
        const { response: res, route } = await performEdit(client, {
          model,
          modelOptions,
          prompt: args.prompt,
          images: uploadables,
          mask,
          markup,
          size: sizeCheck.canonical,
          quality,
          background,
          output_format: args.output_format,
          output_compression: args.output_compression,
          user: args.user,
          n: requestedN,
        });

        const clampNote =
          route === "responses" && requestedN > 1
            ? `Requested n=${requestedN}, but the Responses-API fallback returns one image per call — produced 1. Re-run the tool for more variants.`
            : undefined;
        if (clampNote) log.warn(`edit_image: ${clampNote}`);
        const notes = [sizeCheck.note, clampNote].filter((x): x is string => !!x);

        const built = buildImageResult({
          response: res,
          model,
          outputDir,
          filenamePrefix: "edit",
          filenameExtra: args.filename_prefix,
          requestedSize: sizeCheck.canonical,
          requestedQuality: String(quality),
          requestedN,
          requestedFormat: outputFormat,
          prompt: args.prompt,
          route,
          ...(notes.length ? { notes } : {}),
          label:
            route === "direct"
              ? requestedN === 1
                ? "Edited 1 image"
                : `Edited → ${requestedN} variants`
              : "Edited 1 image (via Responses API fallback)",
        });
        return built.result;
      } catch (err) {
        const msg = describeOpenAIError(err);
        log.error("edit_image failed", msg);
        return toolError(msg);
      }
    },
  );
}
