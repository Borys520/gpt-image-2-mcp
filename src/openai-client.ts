import OpenAI, { APIError } from "openai";
import { log } from "./utils/logger.js";

let cached: OpenAI | undefined;

/**
 * Lazy singleton — the API key is only required when a tool is actually
 * invoked. This lets the server start cleanly even without a key set,
 * useful for `--help` / tool listing via MCP Inspector.
 */
export function getClient(): OpenAI {
  if (cached) return cached;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new ConfigError(
      "OPENAI_API_KEY is not set. Add it to the MCP server's `env` block in your client config.",
    );
  }
  const base = process.env.OPENAI_BASE_URL?.trim();
  const organization = process.env.OPENAI_ORG_ID?.trim();
  const project = process.env.OPENAI_PROJECT_ID?.trim();
  cached = new OpenAI({
    apiKey,
    ...(base ? { baseURL: base } : {}),
    ...(organization ? { organization } : {}),
    ...(project ? { project } : {}),
  });
  log.info("OpenAI client initialized", {
    baseURL: base ?? "default",
    hasOrg: !!organization,
    hasProject: !!project,
  });
  return cached;
}

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

/**
 * Translate an OpenAI SDK error into a short, user-facing string for a
 * tool-level error. Keeps internal details (traces, request IDs) in stderr
 * logs rather than the model-visible response.
 */
export function describeOpenAIError(err: unknown): string {
  if (err instanceof ConfigError) return err.message;
  if (err instanceof APIError) {
    const parts = [`OpenAI API error ${err.status ?? "?"}`];
    if (err.code) parts.push(`code=${err.code}`);
    if (err.message) parts.push(err.message);
    if (err.status === 400 && /value must be 'dall-e-2'/i.test(err.message ?? "")) {
      // The launch-era /v1/images/edits regression (fixed 2026-05; matched
      // narrowly in case it ever resurfaces). performEdit normally swallows
      // this and falls back, so if it reaches the user the fallback itself
      // is unavailable — don't claim it will happen.
      parts.push(
        "(/v1/images/edits rejected gpt-image-2 — an OpenAI-side endpoint regression; " +
          "set OPENAI_FORCE_RESPONSES_EDITS=1 to pin the Responses-API fallback route.)",
      );
    } else if (
      err.code === "model_not_found" ||
      ((err.status === 400 || err.status === 403 || err.status === 404) &&
        /does not exist|do not have access|organization.*verif/i.test(err.message ?? ""))
    ) {
      parts.push("(check that your OpenAI org has access to this model — GPT Image models may require Organization Verification)");
    }
    if (err.status === 401) parts.push("(check OPENAI_API_KEY)");
    if (err.status === 429) parts.push("(rate limit or quota — retry or reduce n/quality)");
    return parts.join(" — ");
  }
  if (err instanceof Error) return err.message;
  return String(err);
}
