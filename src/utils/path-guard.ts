import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * Reject output directories pointing at well-known sensitive system roots.
 * The LLM calling our tools could otherwise direct image writes at places
 * like /etc, /System, or ~/.ssh — low-severity in practice (the content
 * is a PNG and filenames are random) but worth bounding.
 *
 * Opt out entirely with GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR=1.
 */

const DENY_PREFIXES_UNIX = [
  "/etc",
  "/bin",
  "/sbin",
  "/usr/bin",
  "/usr/sbin",
  "/System",
  "/var/root",
  "/boot",
  "/dev",
  "/proc",
  "/sys",
];

const DENY_SUFFIXES = [
  ".ssh",
  ".gnupg",
  ".aws",
  ".config/gcloud",
  ".kube",
  ".docker",
];

const DENY_PREFIXES_WIN = [
  "C:\\Windows",
  "C:\\Program Files",
  "C:\\Program Files (x86)",
  "C:\\ProgramData",
];

export function assertSafeOutputDir(resolvedAbsPath: string): void {
  if (process.env.GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR === "1") return;

  const norm = path.normalize(resolvedAbsPath);
  for (const candidate of canonicalCandidates(norm)) {
    checkCandidate(candidate, norm);
  }
}

/**
 * The guard string-compares paths, so both sides must be canonicalized:
 * the candidate path (normalized input + its symlink-resolved form via the
 * deepest existing ancestor — the leaf may not exist yet) AND the deny
 * anchors (on macOS, /etc is a symlink to /private/etc, so the canonical
 * spelling of a denied root differs from its listed spelling).
 */
function canonicalCandidates(norm: string): string[] {
  const out = new Set<string>([norm]);
  const real = resolveExistingPrefix(norm);
  if (real) out.add(real);
  return [...out];
}

/** Deny anchors plus their realpath'd spellings, computed once. */
let expandedUnixDenies: string[] | null = null;
function unixDenyPrefixes(): string[] {
  if (!expandedUnixDenies) {
    const set = new Set<string>();
    for (const deny of DENY_PREFIXES_UNIX) {
      set.add(deny);
      try {
        set.add(fs.realpathSync(deny));
      } catch {
        /* not present on this platform */
      }
    }
    expandedUnixDenies = [...set];
  }
  return expandedUnixDenies;
}

let expandedHomeDenies: string[] | null = null;
function homeDenyDirs(): string[] {
  if (!expandedHomeDenies) {
    const home = os.homedir();
    const set = new Set<string>();
    for (const suffix of DENY_SUFFIXES) {
      const hit = path.join(home, suffix);
      set.add(hit);
      try {
        set.add(fs.realpathSync(hit));
      } catch {
        /* directory doesn't exist for this user */
      }
    }
    expandedHomeDenies = [...set];
  }
  return expandedHomeDenies;
}

/** realpath() the deepest existing ancestor of `p`, re-joining the rest. */
function resolveExistingPrefix(p: string): string | null {
  let dir = p;
  let rest = "";
  for (;;) {
    try {
      const real = fs.realpathSync(dir);
      return rest ? path.join(real, rest) : real;
    } catch {
      const parent = path.dirname(dir);
      if (parent === dir) return null;
      rest = rest ? path.join(path.basename(dir), rest) : path.basename(dir);
      dir = parent;
    }
  }
}

function checkCandidate(candidate: string, displayPath: string): void {
  // Lowercased comparisons throughout: macOS's default APFS volume is
  // case-insensitive, so "/ETC" or "~/.SSH" address the denied directories.
  // (On case-sensitive filesystems this can only over-block, never under-,
  // and the env override remains available.)
  const lower = candidate.toLowerCase();

  for (const deny of unixDenyPrefixes()) {
    if (lower === deny.toLowerCase() || lower.startsWith(deny.toLowerCase() + path.sep)) {
      throw new Error(
        `Refusing to write to sensitive system directory "${displayPath}". ` +
          `If you really mean it, set GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR=1.`,
      );
    }
  }

  if (process.platform === "win32") {
    for (const deny of DENY_PREFIXES_WIN) {
      if (lower.startsWith(deny.toLowerCase())) {
        throw new Error(
          `Refusing to write to sensitive Windows directory "${displayPath}". ` +
            `If you really mean it, set GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR=1.`,
        );
      }
    }
  }

  for (const deny of homeDenyDirs()) {
    const denyLower = deny.toLowerCase();
    if (lower === denyLower || lower.startsWith(denyLower + path.sep)) {
      throw new Error(
        `Refusing to write to sensitive user directory "${displayPath}". ` +
          `If you really mean it, set GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR=1.`,
      );
    }
  }
}
