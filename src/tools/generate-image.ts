import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { DEFAULT_MODEL, type OutputFormat } from "../constants.js";
import { describeOpenAIError, getClient } from "../openai-client.js";
import { validateBackground } from "../utils/background-validator.js";
import { approximateCost, formatUsd } from "../utils/cost.js";
import { log } from "../utils/logger.js";
import { modelRequestFields, validateModelOptions } from "../utils/model-options.js";
import { resolveOutputDir } from "../utils/output-dir.js";
import { buildImageResult } from "../utils/result-builder.js";
import { validateSize } from "../utils/size-validator.js";
import {
  backgroundField,
  complexityField,
  filenamePrefixField,
  frameCountField,
  frameDurationField,
  imageResultOutput,
  modelField,
  moderationField,
  nField,
  outputCompressionField,
  outputDirField,
  outputFormatField,
  promptField,
  qualityField,
  sizeField,
  svgModelField,
  svgReasoningEffortField,
  userField,
} from "./schemas.js";
import { toolError } from "./tool-error.js";

const inputSchema = {
  prompt: promptField,
  model: modelField,
  size: sizeField,
  quality: qualityField,
  complexity: complexityField,
  n: nField,
  background: backgroundField,
  output_format: outputFormatField,
  output_compression: outputCompressionField,
  frame_count: frameCountField,
  frame_duration_ms: frameDurationField,
  svg_model: svgModelField,
  svg_reasoning_effort: svgReasoningEffortField,
  moderation: moderationField,
  output_dir: outputDirField,
  filename_prefix: filenamePrefixField,
  user: userField,
};

export function registerGenerateImage(server: McpServer): void {
  server.registerTool(
    "generate_image",
    {
      title: "Generate Image",
      description:
        "Generate an image from a text prompt with OpenAI's GPT Image models (pick one with `model`; " +
        "default gpt-image-2.5-sunburst, the best quality). The image is written to disk and also returned inline so you can see it. " +
        "Handles photoreal, illustrations, infographics, multilingual text (incl. CJK) and complex structured visuals. " +
        'Transparent backgrounds via background: "transparent" (png/webp output only). ' +
        'The 2.6 models can also return an animated GIF (output_format "gif") or vector SVG (output_format "svg"). ' +
        'Sizes accept presets or any custom "WxH" where edges are multiples of 16, max edge 3840px, ' +
        "aspect ratio within 1:3–3:1, total pixels 655K–8.29M.",
      inputSchema,
      outputSchema: imageResultOutput,
      annotations: {
        title: "Generate Image",
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    async (args): Promise<CallToolResult> => {
      try {
        const sizeCheck = validateSize(args.size ?? "auto");
        if (!sizeCheck.ok) {
          return toolError(sizeCheck.error);
        }
        const outputDir = resolveOutputDir(args.output_dir);
        const outputFormat = (args.output_format ?? "png") as OutputFormat;
        const quality = args.quality ?? "auto";
        const n = args.n ?? 1;
        const background = args.background ?? "auto";
        const model = args.model ?? DEFAULT_MODEL;
        const modelOptions = {
          model,
          outputFormat,
          n,
          complexity: args.complexity,
          frameCount: args.frame_count,
          frameDurationMs: args.frame_duration_ms,
          svgModel: args.svg_model,
          svgReasoningEffort: args.svg_reasoning_effort,
          outputCompression: args.output_compression,
        };
        const optionsCheck = validateModelOptions(modelOptions);
        if (!optionsCheck.ok) {
          return toolError(optionsCheck.error);
        }

        const bgCheck = validateBackground({ background, effectiveFormat: outputFormat });
        if (!bgCheck.ok) {
          return toolError(bgCheck.error);
        }
        const notes = sizeCheck.note ? [sizeCheck.note] : undefined;

        const priceHint = approximateCost({ quality, size: sizeCheck.canonical, n });
        log.info("generate_image call", {
          promptPreview: args.prompt.slice(0, 80),
          model,
          size: sizeCheck.canonical,
          quality,
          complexity: args.complexity,
          n,
          outputFormat,
          background,
          priceHint: formatUsd(priceHint),
        });

        const client = getClient();
        const res = await client.images.generate({
          model,
          prompt: args.prompt,
          size: sizeCheck.canonical,
          quality,
          n,
          background,
          output_format: outputFormat,
          ...(args.output_compression != null ? { output_compression: args.output_compression } : {}),
          moderation: args.moderation ?? "auto",
          ...(args.user ? { user: args.user } : {}),
          ...modelRequestFields(modelOptions),
        });

        const built = buildImageResult({
          response: res,
          model,
          outputDir,
          filenamePrefix: "image",
          filenameExtra: args.filename_prefix,
          requestedSize: sizeCheck.canonical,
          requestedQuality: String(quality),
          requestedN: n,
          requestedFormat: outputFormat,
          prompt: args.prompt,
          ...(notes ? { notes } : {}),
        });
        return built.result;
      } catch (err) {
        const msg = describeOpenAIError(err);
        log.error("generate_image failed", msg);
        return toolError(msg);
      }
    },
  );
}
