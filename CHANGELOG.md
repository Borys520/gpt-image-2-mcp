# Changelog

All notable changes to this project are documented here. This project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.3.0] — 2026-06-11

### Changed

- **Edits now call `POST /v1/images/edits` directly by default.** OpenAI
  fixed the launch-era bug that rejected gpt-image-2 on that endpoint
  (silently, between 2026-04-27 and 2026-05-09; verified live 2026-06-11).
  This restores `n > 1` on `edit_image` and accurate per-call usage/cost
  accounting. The Responses-API workaround remains as an automatic fallback
  if the endpoint ever regresses to the specific launch-era 400 (the
  rejection is remembered for 10 minutes, then the direct endpoint is
  re-probed), and can be pinned via the new `OPENAI_FORCE_RESPONSES_EDITS=1`
  env var. File-path inputs are now buffered instead of streamed so the
  same upload can be retried on the fallback path.
- Bumped `openai` to `^6.42.0` — the SDK now types `gpt-image-2` in its
  `ImageModel` union and accepts custom `WxH` size strings, removing the
  string casts we carried since launch.
- `continue_edit_session` now actually inherits the session's output format
  when `output_format` is omitted. Previously a zod `.default("png")` made
  the omission invisible to the handler, so webp/jpeg sessions silently
  reset to png on every continue.
- `updateSession` upserts instead of throwing when a session was TTL-swept
  or LRU-evicted while the 30–60s OpenAI call was in flight. Previously the
  billed, already-saved edit was discarded and reported as "session not
  found". Sessions ended explicitly via `end_edit_session` stay ended
  (tombstoned), and reading a session refreshes its LRU position.
- The path guard canonicalizes both sides before comparing: candidate paths
  get symlink resolution (deepest existing ancestor), deny anchors get
  realpath'd spellings (so `/private/etc` on macOS is caught), and all
  comparisons are case-insensitive (macOS volumes usually are). A symlink
  into `~/.ssh` or a case-variant spelling can no longer bypass the
  denylist.
- The Responses-fallback's file uploads run concurrently instead of
  sequentially (up to 9 round-trips before), and image+mask loading at the
  tool layer is parallelized too.

### Added

- `route` ("direct" | "responses") and `notes` fields in edit results'
  `structuredContent`, so MCP clients can detect the fallback and the n>1
  clamp programmatically. When the fallback clamps `n`, the result now says
  so in-band instead of only on stderr, and `requested.n` reports what the
  caller actually asked for.
- `GPT_IMAGE_2_SESSION_MAX=0` (no cap) and `GPT_IMAGE_2_SESSION_TTL_MS=0`
  (never expire) are now honored; previously both silently fell back to the
  defaults. Only an explicit `0` counts — set-but-empty env values still get
  the safe defaults.
- Unit tests for edit routing, the session store, schema defaults, and the
  path-guard alias bypasses.

### Deprecated

- `OPENAI_USE_DIRECT_EDITS` — the direct endpoint is the default now, so the
  toggle is ignored (with a one-time warning). Its only meaningful 0.2.0
  setting was `1`, which is the new default behavior. Use
  `OPENAI_FORCE_RESPONSES_EDITS=1` to pin the fallback route instead.

## [0.2.0] — 2026-04-23

### Added

- Unit tests (`tests/*.test.ts`) covering the pure utilities: size validator,
  cost estimator, filename builder, and output-dir path guard. Run with
  `pnpm run test`.
- GitHub Actions CI workflow (`.github/workflows/ci.yml`) — typecheck, build,
  and test on Node 20 and 22 for every push and PR on `main`.
- Output schemas on every tool, so MCP clients can validate
  `structuredContent` and introspect each result's shape.
- `OPENAI_USE_DIRECT_EDITS=1` env var to route edits through the canonical
  `/v1/images/edits` endpoint instead of the Responses-API workaround —
  useful for testing once OpenAI fixes that endpoint's gpt-image-2 support.
- Session TTL + LRU cap for `start/continue_edit_session`, configurable via
  `GPT_IMAGE_2_SESSION_MAX` (default 20) and `GPT_IMAGE_2_SESSION_TTL_MS`
  (default 1 hour). Prevents unbounded memory growth on long-lived servers.
- `output_dir` path-traversal guard that rejects a denylist of OS-sensitive
  directories (`/etc`, `/System`, `~/.ssh`, etc.). Override with
  `GPT_IMAGE_2_ALLOW_UNSAFE_OUTPUT_DIR=1`.
- `.env.example` documenting every supported environment variable.
- `CHANGELOG.md`.

### Changed

- `loadImage` now enforces a 15-second fetch timeout, a `Content-Length`
  pre-check, and a streaming size cap so a slow, lying, or missing-length
  remote response cannot OOM the server or enable SSRF against internal
  hosts.
- Pinned `@modelcontextprotocol/sdk` to `^1.29.0` and `openai` to `^6.34.0`
  (from unbounded `^1.0.0`/`^6.0.0`) so future major/minor bumps don't
  silently reach published installs.
- `continue_edit_session` uses the return value of `updateSession()`
  explicitly instead of relying on in-place mutation of the cached session
  reference.
- Replaced `as never` casts in the Responses-API edit path with proper
  typed SDK shapes (`ResponseInputItem`, `Tool`).
- `src/server.ts` reads `name` and `version` from `package.json` at
  startup instead of hardcoding them.
- `src/utils/file-input.ts` uses Node's built-in `url.fileURLToPath` for
  robust `file://` handling on Windows.
- Shared `toolError` helper replaces three copy-pasted implementations.

### Fixed

- Inconsistency where `edit_image`'s schema accepted `quality: "standard"`
  even though the Responses-API route can't forward it. The value is no
  longer accepted.

## [0.1.0] — 2026-04-22

### Added

- Initial release. MCP server wrapping OpenAI's gpt-image-2 with six tools:
  `generate_image`, `edit_image`, and `start/continue/end/list_edit_sessions`.
