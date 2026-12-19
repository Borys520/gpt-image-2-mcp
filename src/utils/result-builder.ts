import fs from "node:fs";
import path from "node:path";
import type { ImagesResponse } from "openai/resources/images";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { type EditRoute, type ImageModelId, type OutputFormat } from "../constants.js";
import { mimeTypeFor } from "./model-options.js";
import { ensureDir } from "./output-dir.js";
import { makeFilename } from "./filename.js";
import { estimateCostFromUsage, formatUsd, type Usage } from "./cost.js";

export interface SavedImage {
  filePath: string;
  filename: string;
  base64: string;
  mimeType: string;
  format: OutputFormat;
  sizeBytes: number;
}

export interface BuildResultOptions {
  response: ImagesResponse;
  /** The model the request asked for; the response's own `model` (often a dated snapshot) wins when present. */
  model: ImageModelId;
  outputDir: string;
  filenamePrefix: "image" | "edit" | "session";
  filenameExtra?: string | null;
  requestedSize: string;
  requestedQuality: string;
  requestedN: number;
  requestedFormat: OutputFormat;
  prompt: string;
  /** When present, overrides the primary-summary label (e.g. "edit turn 3"). */
  label?: string;
  /** Include full-image base64 as inline ImageContent blocks in the result. */
  includeInlineImages?: boolean;
  /** Which API route served an edit ("direct" /v1/images/edits vs "responses" fallback). */
  route?: EditRoute;
  /** Caveats surfaced to the caller in both the text summary and structuredContent. */
  notes?: string[];
}

export interface BuiltResult {
  result: CallToolResult;
  saved: SavedImage[];
  usage?: Usage;
  costUsd: number | null;
}

/**
 * Shared routine that takes an ImagesResponse, writes every image to disk
 * under `outputDir`, and assembles a CallToolResult that mixes inline
 * ImageContent (so the LLM sees the result) with a TextContent summary
 * and structuredContent carrying paths / usage / cost for downstream use.
 */
export function buildImageResult(opts: BuildResultOptions): BuiltResult {
  const { response } = opts;
  if (!response.data || response.data.length === 0) {
    throw new Error("OpenAI response contained no image data.");
  }
  ensureDir(opts.outputDir);

  const outputFormat: OutputFormat = (response.output_format ?? opts.requestedFormat) as OutputFormat;
  const mimeType = mimeTypeFor(outputFormat);
  const model = response.model ?? opts.model;

  // Suffix variants by what actually came back, not requestedN — a fallback
  // route may return fewer images than requested.
  const multi = response.data.length > 1;
  const saved: SavedImage[] = response.data.map((img, idx) => {
    if (!img.b64_json) {
      throw new Error(
        `OpenAI response item ${idx} had no b64_json. GPT Image models always return base64 — this is unexpected.`,
      );
    }
    const base64 = img.b64_json;
    const buf = Buffer.from(base64, "base64");
    const filename = makeFilename(
      opts.filenamePrefix,
      outputFormat,
      multi ? `${opts.filenameExtra ?? "n"}-${idx + 1}` : (opts.filenameExtra ?? null),
    );
    const filePath = path.join(opts.outputDir, filename);
    fs.writeFileSync(filePath, buf);
    return {
      filePath,
      filename,
      base64,
      mimeType,
      format: outputFormat,
      sizeBytes: buf.length,
    };
  });

  const usage = (response.usage ?? undefined) as Usage | undefined;
  const costUsd = estimateCostFromUsage(usage);

  // Route-derived caveats live here so every consumer (text + structured)
  // gets the same story; callers only add call-specific notes.
  const notes = [...(opts.notes ?? [])];
  const svgUsage = response.svg_usage;
  if (svgUsage) {
    notes.push(
      `SVG author ${svgUsage.model} used ${svgUsage.total_tokens} tokens (billed at that model's rates, not included in the estimate).`,
    );
  }
  if (opts.route === "responses") {
    notes.push(
      "Cost estimate is undercounted — the Responses-API fallback bills the image tool separately from the reported host-model tokens.",
    );
  }

  const inline = opts.includeInlineImages !== false;
  const content: CallToolResult["content"] = [];
  // SVG is markup, not an image block the client can render inline: return its path only.
  if (inline && outputFormat !== "svg") {
    for (const s of saved) {
      content.push({ type: "image", data: s.base64, mimeType: s.mimeType });
    }
  }
  content.push({ type: "text", text: summarize(opts, model, saved, usage, costUsd, notes) });

  return {
    result: {
      content,
      structuredContent: {
        model,
        prompt: opts.prompt,
        requested: {
          size: opts.requestedSize,
          quality: opts.requestedQuality,
          n: opts.requestedN,
          format: opts.requestedFormat,
        },
        applied: {
          size: response.size ?? opts.requestedSize,
          quality: response.quality ?? opts.requestedQuality,
          background: response.background ?? null,
          output_format: outputFormat,
        },
        images: saved.map((s) => ({
          file_path: s.filePath,
          filename: s.filename,
          size_bytes: s.sizeBytes,
          mime_type: s.mimeType,
        })),
        usage: usage ?? null,
        ...(svgUsage ? { svg_usage: svgUsage } : {}),
        cost_usd_estimated: costUsd,
        ...(opts.route ? { route: opts.route } : {}),
        ...(notes.length ? { notes } : {}),
      },
    },
    saved,
    usage,
    costUsd,
  };
}

function summarize(
  opts: BuildResultOptions,
  model: string,
  saved: SavedImage[],
  usage: Usage | undefined,
  costUsd: number | null,
  notes: string[],
): string {
  const header = opts.label ?? (saved.length === 1 ? "Generated 1 image" : `Generated ${saved.length} images`);
  const lines: string[] = [`${header} with ${model}.`];
  lines.push(
    `• Applied: size=${opts.requestedSize}, quality=${opts.requestedQuality}, format=${opts.requestedFormat}`,
  );
  lines.push(`• Saved to: ${opts.outputDir}`);
  for (const s of saved) {
    lines.push(`  - ${s.filename} (${kb(s.sizeBytes)})`);
  }
  if (usage) {
    lines.push(
      `• Tokens: input=${usage.input_tokens} (text=${usage.input_tokens_details?.text_tokens ?? "?"}, image=${usage.input_tokens_details?.image_tokens ?? 0})` +
        `, output=${usage.output_tokens}`,
    );
  }
  if (costUsd != null) {
    lines.push(`• Estimated cost: ${formatUsd(costUsd)}`);
  }
  for (const note of notes) {
    lines.push(`• ${note}`);
  }
  return lines.join("\n");
}

function kb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}
