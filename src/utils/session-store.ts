import { randomBytes } from "node:crypto";
import type { ImageModelId, OutputFormat } from "../constants.js";
import { log } from "./logger.js";

/**
 * In-memory edit sessions. An edit session is a chain of iterative edits
 * against the same base image — the last generated image becomes the input
 * for the next turn.
 *
 * State is lost on server restart; that's intentional and matches the
 * Gemini MCP pattern. To keep memory bounded even for long-lived servers:
 *   - a soft cap on total sessions (LRU eviction on overflow), and
 *   - a per-session idle TTL after which the session is dropped.
 *
 * Caps can be tuned via env vars (0 disables the respective limit):
 *   - GPT_IMAGE_2_SESSION_MAX      (default 20)
 *   - GPT_IMAGE_2_SESSION_TTL_MS   (default 3_600_000 = 1 hour)
 */

export interface EditSession {
  id: string;
  createdAt: number;
  updatedAt: number;
  turnCount: number;
  lastImageBase64: string;
  lastImageMime: string;
  lastImagePath: string;
  lastPrompt: string;
  outputDir: string;
  outputFormat: OutputFormat;
  /** The model later turns reuse unless the caller picks another; unset means the server default. */
  model?: ImageModelId;
  history: Array<{
    turn: number;
    prompt: string;
    filePath: string;
    at: number;
  }>;
}

const DEFAULT_MAX = 20;
const DEFAULT_TTL_MS = 60 * 60 * 1000;

/**
 * Parse a numeric cap from the environment. An explicit "0" maps to
 * `zeroValue` (the "disabled" sentinel); unset, empty, or garbage values
 * fall back to the safe default — `Number("") === 0`, so an env key left
 * blank must NOT silently disable a limit.
 */
function parseCapEnv(name: string, defaultValue: number, zeroValue: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return defaultValue;
  const v = Number(raw);
  if (!Number.isFinite(v) || v < 0) return defaultValue;
  return v === 0 ? zeroValue : v;
}

const MAX_SESSIONS = parseCapEnv("GPT_IMAGE_2_SESSION_MAX", DEFAULT_MAX, Number.POSITIVE_INFINITY);
const TTL_MS = parseCapEnv("GPT_IMAGE_2_SESSION_TTL_MS", DEFAULT_TTL_MS, 0); // 0 = never expire

const sessions = new Map<string, EditSession>();

// Explicitly ended session ids, so an in-flight continue_edit_session that
// finishes after end_edit_session doesn't resurrect the session via the
// updateSession upsert. Bounded — ids are never reused, this is only a
// short-horizon tombstone.
const endedSessions = new Set<string>();
const ENDED_TOMBSTONE_MAX = 256;

export function createSession(
  init: Omit<EditSession, "id" | "createdAt" | "updatedAt" | "turnCount" | "history">,
): EditSession {
  sweepExpired();
  evictToCap(MAX_SESSIONS - 1);

  const id = `edit-${Date.now()}-${randomBytes(4).toString("hex")}`;
  const now = Date.now();
  const session: EditSession = {
    ...init,
    id,
    createdAt: now,
    updatedAt: now,
    turnCount: 1,
    history: [
      {
        turn: 1,
        prompt: init.lastPrompt,
        filePath: init.lastImagePath,
        at: now,
      },
    ],
  };
  sessions.set(id, session);
  return session;
}

export function getSession(id: string): EditSession | undefined {
  sweepExpired();
  const s = sessions.get(id);
  if (s) {
    // Touch LRU position so a session that's actively being read (e.g. an
    // edit in flight) isn't the first evicted when the cap is hit.
    sessions.delete(id);
    sessions.set(id, s);
  }
  return s;
}

export function updateSession(
  session: EditSession,
  patch: {
    prompt: string;
    base64: string;
    mime: string;
    filePath: string;
    outputFormat?: OutputFormat;
    model?: ImageModelId;
  },
): EditSession {
  sweepExpired();
  const s = session;
  s.turnCount += 1;
  s.updatedAt = Date.now();
  s.lastPrompt = patch.prompt;
  s.lastImageBase64 = patch.base64;
  s.lastImageMime = patch.mime;
  s.lastImagePath = patch.filePath;
  if (patch.outputFormat) s.outputFormat = patch.outputFormat;
  if (patch.model) s.model = patch.model;
  s.history.push({
    turn: s.turnCount,
    prompt: patch.prompt,
    filePath: patch.filePath,
    at: s.updatedAt,
  });
  // Upsert rather than throw: the OpenAI call between getSession() and here
  // can take 30–60s, during which the TTL sweep or LRU eviction may have
  // dropped this session. The caller holds a fully valid session object and
  // the edit has already been paid for — re-inserting loses nothing.
  // Exception: a session the user explicitly ended stays ended.
  // (Re-setting also refreshes the LRU position; Map preserves insertion order.)
  if (!endedSessions.has(s.id)) {
    sessions.delete(s.id);
    sessions.set(s.id, s);
    evictToCap(MAX_SESSIONS);
  }
  return s;
}

export function endSession(id: string): boolean {
  const existed = sessions.delete(id);
  if (existed) {
    endedSessions.add(id);
    while (endedSessions.size > ENDED_TOMBSTONE_MAX) {
      const eldest = endedSessions.values().next().value;
      if (eldest === undefined) break;
      endedSessions.delete(eldest);
    }
  }
  return existed;
}

export function listSessions(): EditSession[] {
  sweepExpired();
  return [...sessions.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

function sweepExpired(now = Date.now()): void {
  if (TTL_MS <= 0) return;
  const cutoff = now - TTL_MS;
  for (const [id, s] of sessions) {
    if (s.updatedAt < cutoff) {
      sessions.delete(id);
      log.debug("session expired (idle > TTL)", id);
    }
  }
}

function evictToCap(cap: number): void {
  // Map preserves insertion/access order; eldest is at the front.
  while (sessions.size > cap) {
    const eldest = sessions.keys().next().value;
    if (!eldest) break;
    sessions.delete(eldest);
    log.debug("session evicted (LRU cap)", eldest);
  }
}
