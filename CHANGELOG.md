# Changelog

All notable changes to this project are documented here. This project follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.5.0] — 2026-12-19

### Added

- **Model choice per call.** `generate_image`, `edit_image` and `start_edit_session` take `model`:
  `gpt-image-2.5-sunburst` (default, best quality), `gpt-image-2.5-flare`, `gpt-image-2.6-sunburst`,
  `gpt-image-2.6-flare` (fastest). `continue_edit_session` keeps the session's model unless given one.
  The result's `model` now reports what OpenAI actually served (often a dated snapshot).
- `quality` values `xhigh` and `max`.
- `complexity` (`low` / `medium` / `high`): planning effort, separate from quality.
- GIF output on the 2.6 models (`output_format: "gif"`, `frame_count`, `frame_duration_ms`).
- SVG output on the 2.6 models (`output_format: "svg"`, `svg_model` default `gpt-5.5`, `svg_reasoning_effort`).
  The author model's tokens are returned as `svg_usage` and noted in the result; SVG is not sent inline.
- `markup` on `edit_image`: a transparent PNG annotation layer over the first image (2.5 and 2.6).
- Client-side checks with clear errors for the combinations the API refuses (GIF/SVG on 2.5 models,
  compression on GIF/SVG, `n` > 1 for SVG, mask with GIF or with markup, GIF/SVG-only options on other formats).

### Changed

- `openai` bumped to `~7.77.0` (typed `complexity`, `markup`, GIF/SVG fields and the 2.5 / 2.6 model ids). 7.79.0 was
  newer but still inside pnpm's minimum release age on 2026-12-19, so the lockfile stays on 7.77.0.
- `prepublishOnly` runs the checks with `npm run`, so publishing works under pnpm 12 (which stops `pnpm run` on
  ignored dependency build scripts).
- The Responses-API fallback now refuses, with a clear error, edits it cannot do (2.6 models, markup, GIF, SVG)
  instead of rerouting them.
- The "verify your org has access" hint only appears for real model-access errors, not for every 400 that
  mentions a model.
- Edit sessions only offer png / jpeg / webp output (each turn feeds the last output back in).

### Verified live on 2026-12-19

All four models via `/v1/images/generations` and `/v1/images/edits`; transparent png on 2.6-flare; a 4-frame GIF,
an SVG (author gpt-5.5), a markup edit and a two-turn session on 2.6-flare. Total test spend under $0.50.

## [0.4.0] — 2026-09-07

### Added

- **Transparent backgrounds.** OpenAI enabled them for `gpt-image-2` on
  2026-08-20 (still labelled preview); `background: "transparent"` is now a
  valid value on `generate_image`, `edit_image`, `start_edit_session` and
  `continue_edit_session`. Verified live on 2026-09-07 against both
  `/v1/images/generations` and `/v1/images/edits` — the response echoes
  `background: "transparent"` and the file comes back RGBA.
- A client-side check for the one combination the API refuses: transparency
  needs `png` or `webp`, and `jpeg` earns a
  `400 invalid_transparent_background_output_format`. The tool now returns a
  tool-level error naming the fix instead of surfacing a raw HTTP error. On
  `continue_edit_session` the check runs against the *effective* format, so a
  jpeg session that inherits its format is caught too.
- Sizes above 2560×1440 now carry a note in the result (text summary and
  `structuredContent.notes`) saying OpenAI considers that range experimental.
  They still generate — this is information, not a new restriction.
- Unit tests for the background/format rule, the experimental-size note, and
  the widened background enum.

### Changed

- **`openai` bumped to `^7.10.0`** (from `^6.42.0`). v7 requires Node ≥ 22, so
  `engines.node` is now `>=22` and CI runs Node 22 and 24 instead of 20 and 22
  (Node 20 is past end-of-life). No source change was needed: `toFile`,
  `Uploadable` and `APIError` are still root exports, and the
  `openai/resources/*` paths are unchanged.
- `@modelcontextprotocol/sdk` bumped to `^1.30.0` (from `^1.29.0`). No
  breaking changes; the separate `@modelcontextprotocol/server` v2 package is
  a different distribution and is not used here.
- Documentation corrected throughout — README, `RESEARCH.md`, the server
  instructions block and the tool descriptions all previously stated that
  gpt-image-2 could not do transparency, which stopped being true on
  2026-08-20. `RESEARCH.md` gained a "what changed after launch" section so
  the drift is legible.
- The "outputs above 2K are beta" wording became "above 2560×1440 are
  experimental", matching OpenAI's current guide.

### Notes

- **`zod` deliberately stays on v3**, even though both `@modelcontextprotocol/sdk`
  and `openai` declare `^3.25 || ^4.0`. Under zod 4 the SDK emits tool input
  schemas *without* `additionalProperties: false` — verified by diffing the
  `tools/list` output of an otherwise identical build. That silently loosens
  the published contract for every tool, with no benefit to this server, so
  v3 stays until the SDK's zod-4 conversion preserves it.
- TypeScript stays on 5.x: 7.0.2 cannot resolve `@types/node` under this
  project's `module: Node16` setup and fails the typecheck outright.
- The Images API `moderation` parameter stays the `"auto" | "low"` string —
  the moderation *scores* object added on 2026-06-04 belongs to the Responses
  and Chat Completions APIs, not to `/v1/images/*`.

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
