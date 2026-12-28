# Changelog

All notable changes to `agentdocs-mcp` are documented here. Versions follow
[semver](https://semver.org/); the package is the stdio MCP server for
[AgentDocs](https://agentdocs.eu).

## 0.12.1 — 2026-12-28

### Fixed
- **`get_page` with `include_images` finds the images of a large page faster**, in
  one pass over the text. Which images it finds has not changed.

## 0.12.0 — 2026-12-11

### Added
- **`create_page` takes `parent_path`**, a folder path such as
  `"Reports/2026/12"`. Each part is matched to a page by title
  (case-insensitive) from the space's top level, or from `parent_page_id` when
  both are given, and missing folders are created, like `mkdir -p`. The
  response lists them in `created_folders`. A part still holding a
  `{placeholder}` is refused, so fill in a date template before sending it.
- **`list_pages` and `list_spaces` take `include_archived`.** Archived pages
  and spaces are left out of listings by default; with the option they are
  listed and marked `archived: true`.

## 0.11.0 — 2026-11-10

### Added
- **Page history tools.** `list_page_versions` lists a page's saved versions,
  newest first, with the date, the author, which app made each edit
  (`edited_via`, `token_name`) and the text length. It leaves the text out,
  because the REST route returns every version in full; `limit` (default 50,
  max 200) caps the list. `get_page_version` returns one version's text, and
  `restore_page_version` brings it back. The restore is a new version, and the
  text it replaces stays in the history.
- **`move_page`** moves a page and its children under another page
  (`parent_page`), to the top level of its space (`top_level: true`), or into
  another space of the same workspace (`space`). The server enforces the
  same-workspace rule, and space-scoped tokens stay inside their own space.
- **Trash tools.** `list_trash` lists the deleted pages in a space that can
  still be restored, with how many child pages went with each and how long the
  trash keeps them. `restore_page` brings one back by UUID (deleted pages can't
  be found by path) and reports a changed slug or a move to the top level.
- **`search_docs` and `semantic_search` take an optional `space`** to search one
  space of the workspace instead of all of it. The REST API already supported
  this.

### Changed
- `delete_page` no longer says deletion is permanent. AgentDocs moves deleted
  pages to the trash, and `restore_page` can bring them back.
- `update_page` points to the page history tools instead of saying every
  update creates a new version (saves within ten minutes are kept as one).
- `move_page`, `delete_page` and `restore_page` clear the cached page paths, so
  a long-running local session looks a path up again after it may have
  changed. Before, a path cached before a delete kept pointing at the trashed
  page; with moves, an old path could have reached the moved page even after a
  new page took that path.
- **README: setup leads with the hosted endpoint and OAuth sign-in.** Most apps
  (Claude, ChatGPT, Grok, Grok Bot, Cursor, VS Code, Claude Code, Codex, Gemini
  CLI, Zed, opencode, Devin Desktop) now connect to `https://agentdocs.eu/mcp`
  with no token: add the URL and sign in. The README gives the steps for each,
  then the token route, then this stdio package. It no longer says AgentDocs
  lacks OAuth, gives the hosted endpoint its real tool count (33 with this
  release: the 25 here plus eight collaboration tools), and describes space tokens by their current
  permissions (Read only, Read and propose edits, Read and edit directly).
  README only; no code change.
- README: ChatGPT and Grok are now listed as tested end to end, alongside
  Claude, Claude Code and Grok Bot.

## 0.10.5 — 2026-11-04

### Fixed
- **`upload_image` `path` checks the file before reading it.** The path was read
  whole with `readFile()` and only then compared to the 5 MB cap, so a path at a
  multi-gigabyte file was buffered in memory first, and `/dev/zero` (a device
  that never reaches end of file) was read until the process ran out of memory.
  The file is now opened non-blocking and `fstat`ed on the same descriptor: a
  directory, device or FIFO is refused as "not a regular file", a file over the
  cap is refused from its size, and the read is bounded to that size, so a file
  that grows during the read is refused rather than read past the cap. This only
  affects the stdio binary; the remote surface never reads paths.

### Changed
- CI and CodeQL checkouts set `persist-credentials: false`, so `GITHUB_TOKEN` is
  not left in the runner's git config for later steps (neither workflow pushes).
- CI runs the unit tests on Node 20, 22, 24 and 26 instead of 20 only. That
  surfaced a test that failed on 24 and 26: from Node 24, `node:http`'s server
  merges writes made in the same tick into one chunk, so the "one-byte HTTP
  chunks" test was no longer sending one-byte chunks. It now writes the chunked
  framing over raw TCP. `fetchImage` itself was unaffected: the client still
  emits one event per chunk on every version, so its event cap still applies.

## 0.10.4 — 2026-10-09

(0.10.3 is skipped deliberately — the Glama listing already consumed that number;
see `docs/PUBLISHING.md`.)

### Security
- **`upload_image` `source_url` no longer buffers an unbounded response.** The
  fetch read the whole body with `arrayBuffer()` and only then compared it to
  the 5 MB cap, so a URL pointing at a receiver that streams gigabytes was held
  entirely in memory first. On the remote surface this code runs *inside* the
  AgentDocs backend on `POST /mcp`, i.e. in the one process serving every
  tenant. The body is now read chunk by chunk and the connection is cut at the
  cap; a declared `Content-Length` over the cap is refused before any body is
  read. Bytes are copied into one preallocated buffer rather than kept as one
  Buffer per chunk — a 5 MB body sent as one-byte HTTP chunks had been measured
  at ~1 GB of heap — and a response fragmented beyond anything an image
  transfer produces is refused outright. A reply that ends without a response
  (a `101 Switching Protocols`, for instance) now fails promptly instead of
  leaving the tool call pending.
- **The private-address check now runs at connect time.** Previously the
  hostname was resolved and checked, and then global `fetch` resolved it again
  on its own — a TTL-0 record could answer public for the check and private for
  the connection (DNS rebinding). The request now goes through `http.request`
  with a guarded `lookup` that refuses the address the socket is actually about
  to use, and IP literals are checked directly since `lookup` is skipped for
  them. The range list moved to `net.BlockList` and now also covers
  IPv4-mapped IPv6 spellings (`::ffff:127.0.0.1`), carrier-grade NAT
  (100.64/10), `0.0.0.0/8`, `192.0.0.0/24`, `198.18.0.0/15`, multicast and
  reserved ranges, plus the IPv4-embedding IPv6 transition prefixes (NAT64,
  6to4, Teredo, IPv4-compatible), site-local and the discard prefix.
- **Ports outside HTTP and credentials in the URL are refused.** `fetch()` did
  both implicitly (its "bad port" list; it rejects `user:pass@`); the direct
  `http.request` path does neither, so they are checked explicitly. Connection
  errors are reported generically so the tool cannot be used to probe ports
  from the server's address.

Found by an external static scan of the AgentDocs backend on 2026-10-08, which
fixed the same two patterns in the backend's webhook delivery the same day.

### Changed
- Redirects on `source_url` still are not followed; the error now says so
  instead of surfacing fetch's generic `TypeError`.
- Dropped the pre-connect DNS round trip — the connect-time check supersedes it.
- Responses are requested uncompressed (`Accept-Encoding: identity`); an image a
  server will only serve gzip-encoded now fails the format check rather than
  being decompressed. Image formats are already compressed, so this is rare.

## 0.10.2 — 2026-09-05

Dependency-only release; no tool or behaviour changes.

### Security
- **fast-uri 3.1.5 → 3.1.7** (transitive, runtime) — clears four advisories:
  SSRF via malformed IPv6 and via repeated hostname, host confusion via
  percent-encoded scheme normalisation and via skipped IDN canonicalisation.
- **qs 6.15.2 → 6.16.0** (transitive, runtime) — array-limit bypass via
  bracket-key comma parsing.

### Changed
- zod 4.4.3 → 4.5.4, @types/node 26.2.0 → 26.4.1.

`npm audit` is clean (dev and runtime). Published so that clients running
`npx agentdocs-mcp` — and the AgentDocs backend, which imports this package for
its remote `/mcp` endpoint — stop carrying the vulnerable versions.

## 0.10.1 — 2026-08-22

Follow-ups from verifying 0.10.0 against production, and from watching an agent
actually try to use it.

### Fixed
- **`get_page include_images` could return an HTML page as an image.** A deleted
  or dangling `/api/uploads/` reference does not 404 — the app's catch-all answers
  `200 text/html` — so `response.ok` was true and a 22 KB HTML page was base64'd
  into the model's context under `mimeType: text/html`. The content type is now
  checked: anything that isn't `image/*` is skipped and explained in
  `image_notes`. This matters more since 0.10.0 shipped a delete endpoint, which
  makes dangling references routine rather than rare.
- **`data` now accepts a `data:image/png;base64,...` URI**, not only bare base64.
  Agents reach for the URI form naturally; previously the whole string was decoded,
  produced garbage, and failed with a misleading "unsupported format" error. That
  error message now also names the likely causes.
- **Dropped `absolute_url` from the upload result.** On the remote surface
  `client.baseUrl` is a synthetic self-base that nothing dials, so the field
  rendered as `http://127.0.0.1:3000/...` — a URL an agent would follow and fail
  on. The relative `url` and `markdown` are what belong in a page.

### Changed
- **`upload_image`'s description now explains how to supply an image**, because
  field reports showed agents getting stuck here. It states the accepted formats
  and size up front, describes each source and when it is usable, and names the
  trap directly: an image you have only *viewed* (a screenshot another tool
  returned) cannot be re-encoded from what you see — you saw pixels, not bytes, so
  you need the actual file. The stdio and remote surfaces give different advice,
  since `path` only exists on one of them.

## 0.10.0 — 2026-08-22

### Added
- **`upload_image` — agents can finally attach images.** Until now an agent could
  write a page *about* a screenshot but had no way to include it: the REST API had
  `POST /api/uploads`, and none of the 18 tools wrapped it. Takes `path` (stdio
  only — see below), `source_url`, or base64 `data`; returns the URL plus
  ready-to-paste Markdown. Format is identified from magic bytes rather than the
  filename, and SVG is refused because the server rejects it as a script-injection
  vector. Uploads count against the workspace's image storage quota, so an
  over-quota call surfaces the usual tier-limit message with the upgrade path.
- **`get_page` gained `include_images`.** The other half of the same problem:
  `get_page` returns Markdown, so an image on a page reached the reader as
  `![](/api/uploads/x.png)` — a string it could not see. With `include_images: true`
  the embedded images come back as MCP image content blocks (max 5). Off by default
  so ordinary reads stay cheap. Only AgentDocs-hosted `/api/uploads/` URLs are
  fetched; arbitrary URLs found in page content are deliberately left alone.

### Security
- **`ToolContext.capabilities.localFiles` gates local file access.** These tool
  definitions are shared with AgentDocs' backend, which registers them per request
  on `POST /mcp`. `upload_image`'s `path` argument reads the filesystem of whatever
  machine the server runs on — correct for stdio, arbitrary file read on the
  production host if honoured remotely. The stdio entry point sets it true; the
  remote endpoint sets it false; **an absent `capabilities` object defaults to
  refusing paths**, so a forgetful caller fails closed. Covered by tests on both
  sides of the boundary.
- `source_url` refuses URLs resolving to loopback, private, or link-local
  addresses (including the cloud metadata endpoint) — on the remote surface an
  unguarded fetch would be a server-side request forgery primitive inside
  AgentDocs' own network.

## 0.9.3 — 2026-08-09

### Security
- **Fixed a polynomial-time regular expression (ReDoS) in slug resolution.**
  `Resolver.workspaceId` / `spaceId` / `pageId` trimmed surrounding slashes with
  `ref.replace(/^\/+|\/+$/g, "")`. The unanchored `\/+$` branch retries at every
  start offset, so a slash run that does not reach the end of the string —
  `"a" + "/".repeat(n) + "b"` — costs O(n²): 20k slashes took 255ms, 80k took
  4.0s and 320k took 65s on Node 20. Trimming is now a linear character scan,
  and references longer than 1024 characters are rejected outright.

  These references are declared as bare `z.string()`, so the input is bounded
  only by the transport. That makes it reachable from a single authenticated
  tool call, and the hosted `agentdocs.eu/mcp` endpoint runs this same code
  in the process that serves the site, where a 1 MB argument would have stalled
  the event loop for minutes. Reported by CodeQL (`js/polynomial-redos`,
  alerts 1–3); no exploitation observed.

  Anyone running the hosted endpoint gets this automatically once the server is
  redeployed. Users of the stdio server should upgrade, though the exposure
  there is limited to whatever the local MCP client sends.

### Added
- `test/resolve.test.mjs` and an `npm run test:unit` script — the first tests in
  this repo that need no credentials and no network. Includes a timing-based
  regression guard for the ReDoS above (the pathological input finishes in
  under 1ms fixed; it does not finish within 120s unfixed).

## 0.9.2 — 2026-08-05

### Fixed
- **Registry metadata: the remote endpoint's `Authorization` header is now
  declared OPTIONAL**, not required. `agentdocs.eu/mcp` has run an OAuth 2.1
  authorization server with dynamic client registration since 2026-07-31 —
  Claude.ai, Claude Desktop and Claude mobile connect with no header at all.
  The old `isRequired: true` told every directory and client that consumes
  `server.json` to demand a token from users who don't need one, which is
  precisely backwards from the endpoint's main selling point. The header
  remains documented for clients without OAuth support.

## 0.9.1 — 2026-08-05

### Fixed
- **The server no longer refuses to start on an unverified credential.** It
  still probes `/api/auth/me` at boot to learn the credential's scope (a
  space-scoped token hides the workspace-level tools), but a 401 — or an
  unreachable API — now logs a warning and serves the full tool surface
  instead of `process.exit(1)`.

  This mattered more than it looked. The MCP handshake and `tools/list` carry
  no credential of their own, and automated clients rely on that: registry
  indexers (Glama, `docker/mcp-registry`'s `build --tools`) boot a server with
  a *placeholder* token purely to enumerate its tools. Exiting first made this
  server un-inspectable by every one of them — Glama reported it as "cannot be
  installed / quality: not tested", and the Docker catalog submission had to
  carry a hand-maintained `tools.json` to work around it.

  The diagnosis the old fail-fast gave up isn't lost, just deferred: the first
  tool call returns the same actionable 401 ("regenerate it at … and update
  AGENTDOCS_TOKEN"). Verified against Glama's exact placeholder token —
  18 tools listed, tool call reports the credential error.

## 0.9.0 — 2026-08-03

### Added
- **MCP tool annotations on all 18 tools** (`readOnlyHint`, `destructiveHint`,
  `idempotentHint`, `openWorldHint`). Read tools (`whoami`, `list_*`, `get_page`,
  `search_docs`, `semantic_search`, `list_comments`) declare `readOnlyHint: true`;
  `delete_page`, `delete_comment`, `update_page` and `update_comment` declare
  `destructiveHint: true`; additive writes (`create_page`, `append_to_page`,
  `add_comment`, `bulk_create_pages`, `share_page`) declare it `false`;
  `import_markdown` declares `idempotentHint: true` (it matches pages by source
  path by design). Every tool sets `openWorldHint: false` — they only ever talk
  to AgentDocs. Clients use these to calibrate permission prompts; Anthropic's
  connector directory expects them. Hosts embedding `registerAllTools()` (the
  hosted remote endpoint) inherit the annotations automatically.

### Changed
- README rewritten for the OAuth era: Claude.ai/Desktop/mobile connect to the
  hosted endpoint with **no token and no headers** — AgentDocs now runs a full
  OAuth 2.1 authorization server with dynamic client registration, so the
  request-header-beta guidance is obsolete. Token setup remains for the local
  stdio server and non-OAuth clients.

## 0.8.0 — 2026-07-26

### Added
- `Config.fetchImpl`: an injectable transport for API calls, defaulting to the
  global `fetch`.

  Motivated by a real production failure. AgentDocs' remote MCP endpoint runs
  *inside* the process that serves the REST API and originally reached it over
  loopback HTTP. On the production platform that process cannot reach itself —
  neither at `127.0.0.1:$PORT` nor on a second loopback listener it binds
  itself — so the transport worked (`initialize`, `tools/list`) while every
  actual tool call failed with "Could not reach http://127.0.0.1:3000".

  With `fetchImpl`, the host can dispatch requests straight into its own HTTP
  app in-process. Permissions, tier limits, provenance and usage metering still
  run in the real middleware, because it is the same app handling the request —
  but there is no network hop to fail.

### Changed
- No behavioural change for the stdio server or any existing consumer:
  `fetchImpl` is optional and the default remains the global `fetch`, including
  the existing cold-start retry.

## 0.7.0 — 2026-07-26

### Added
- The package is now importable as a **library**, not just runnable as a stdio
  binary. New `exports` map with `registerAllTools(server, ctx)` and
  `createMcpServer(ctx, version)` from `dist/lib.js`, plus `AgentDocsClient`,
  `Resolver` and the `ToolContext` / `Config` types. TypeScript declarations
  are now emitted.

  This exists so AgentDocs' backend can mount a **remote (Streamable HTTP)**
  MCP endpoint at `POST /mcp` that registers these exact tool definitions per
  request. Exporting them — rather than copying them into the backend — is what
  keeps the stdio and remote surfaces from drifting apart.
- `Config.authHeader`: a complete `Authorization` header value, used verbatim
  when set. The remote endpoint serves many callers, each with their own header,
  which may be `Bearer <jwt>` rather than `Token <api_token>`. `Config.token`
  is now optional, and unchanged for stdio (still sent as `Token <token>`).
- `"./package.json"` is included in the `exports` map, so tooling that reads it
  (a common pattern for version checks) doesn't hit `ERR_PACKAGE_PATH_NOT_EXPORTED`.

### Changed
- No behavioural change to the stdio server. `src/index.ts` now builds its
  server via the shared `createMcpServer()` instead of registering the four tool
  groups inline; the 18 tools, their schemas and descriptions are identical.

## 0.6.2 — 2026-07-11

### Fixed
- The server no longer reports a stale version. `VERSION` was a hardcoded
  `"0.5.2"` literal in `src/index.ts` that had not been updated since the 0.5.2
  release, so both the stdio startup banner and — more importantly — the
  `version` advertised to every client in the MCP `initialize` handshake were
  two releases behind the actual package. It is now read from `package.json` at
  runtime, so it cannot drift again.

## 0.6.1 — 2026-07-06

### Fixed
- `add_comment` tool description no longer claims that `@name` mentions notify
  the mentioned user. The backend only regex-extracts `@name` tokens and echoes
  them back in the `mentions` array (informational); it does not resolve them to
  users or send any notification. The old wording ("Mentioning a user with @name
  notifies them") misled agents into believing a mention would ping a teammate.
  Description-only change — no behaviour change. Actually notifying on mention is
  now a tracked backend feature (AgentDocs ROADMAP, v1.2).

## 0.6.0 — 2026-07-05

### Added
- Comment discovery — `list_pages` and `get_page` now surface `comment_count`,
  `unresolved_comment_count` and `last_comment_at` on every page (listing entries
  include them when non-zero). Comments don't bump a page's `updated_at`, so
  before this an agent syncing by page listings could never notice new replies
  without polling every page's thread — found via dogfooding when an agent
  missed replies posted as page comments. Requires an AgentDocs backend that
  returns the fields (agentdocs.eu does); older backends simply omit them.
- Tool descriptions for `list_pages` / `get_page` now tell the model to check
  `last_comment_at` for new replies and `include_comments` to read the thread.

## 0.5.2 — 2026-06-19

### Added
- `server.json` + `mcpName` in package.json so the server can be listed in the
  official MCP registry (`io.github.hoornet/agentdocs-mcp`). No functional change
  to the server itself.

## 0.5.1 — 2026-06-18

### Changed
- Upgraded `zod` 3 → 4 (dependency). No behavioural change — the MCP SDK
  (`@modelcontextprotocol/sdk` ≥1.29) supports `zod ^3.25 || ^4.0`, and the
  tool input schemas use only basic builders (`z.string/object/boolean` +
  `.optional/.min/.max/.describe/.array`) whose signatures are unchanged in
  Zod 4. Verified: `tsc` clean + full prod smoke suite (27 checks) green.

## 0.5.0 — 2026-06-16

### Added
- `get_page` gains an `include_children` option — returns a page's immediate child
  pages (id, title, slug; no content) alongside the page. Useful for "folder" pages
  whose own content is empty but which organise sub-pages: an agent reading one no
  longer hits a dead end with no hint that children exist. Composes with
  `include_comments` (both can be requested in one call).

## 0.4.0 — 2026-06-14

### Added
- Comment write tools — agents can now take part in the discussion thread, not
  just read it:
  - `add_comment` — post a comment on a page; set `parent_comment_id` to reply
    within a thread. `@mentions` notify users and are echoed back.
  - `update_comment` — edit a comment's body and/or mark its thread `resolved`
    (author or admin only).
  - `delete_comment` — permanently delete a comment (author or admin only).
  - `list_comments` — list a page's threaded comments standalone (handy for
    finding a comment's id before editing/deleting; `get_page` with
    `include_comments` returns the same thread alongside the page).
- Comments are addressed by UUID; the tools reject non-UUID ids with a clear hint.

18 tools total.

## 0.3.0 — 2026-06-14

### Added
- `import_markdown` is now **idempotent** and **anchorable**:
  - Re-running an import (or chunking a large vault across several calls) reuses
    existing pages instead of creating `-2` duplicates — matched by source path.
    The response reports `created` / `reused` / `updated` counts.
  - `parent_page` (UUID or slug path) nests the whole import under an existing page.
  - `overwrite_existing` (default false) re-syncs content of pages that already
    exist; off by default so re-import never clobbers in-app edits.

## 0.2.2 — 2026-06-13

### Added
- README: Opencode setup (`opencode.json` `mcp` block) alongside Claude Code / Cursor / Windsurf.

### Fixed
- Feature-gate 403 messages (e.g. `semantic_search` on a Free workspace) no longer
  render a double period before "Upgrade:" — the message now reads cleanly, e.g.
  `Semantic search requires a Pro subscription. Upgrade: https://agentdocs.eu/settings/billing`.

## 0.2.1 — 2026-06-13

### Docs
- Corrected the supported-client list: the stdio server runs in clients that
  launch a local process (Claude Code, Claude Desktop, Cursor, Windsurf, Zed).
  **Claude.ai web is not one of them** — it accepts only remote MCP connectors
  over a URL, so Claude.ai web users should add the hosted Skill
  (`https://agentdocs.eu/agentdocs-skill.md`) instead. A remote (HTTP/SSE) MCP
  endpoint for Claude.ai is on the AgentDocs roadmap.
- No code changes; tool behavior is identical to 0.2.0.

## 0.2.0 — 2026-06-13

### Added
- `semantic_search` — natural-language, meaning-ranked search over a workspace
  (Pro; degrades to a fulltext fallback when embeddings aren't configured).
- `import_markdown` — import a folder of `{ path, content }` Markdown files;
  the folder structure becomes the page hierarchy (an `index.md`/`README.md`
  inside a folder supplies that folder page's content).
- `get_page` gains an `include_comments` option that returns the page and its
  comment thread in a single call.

### Changed
- `search_docs` and `bulk_create_pages` descriptions clarified to disambiguate
  them from `semantic_search` and `import_markdown`.

14 tools total.

## 0.1.0 — 2026-06-09

### Added
- Initial release. Stdio MCP server exposing 12 tools: `whoami`,
  `list_workspaces`, `list_spaces`, `list_pages`, `search_docs`, `get_page`,
  `create_page`, `update_page`, `append_to_page`, `delete_page`, `share_page`,
  `bulk_create_pages`.
- Slug-or-UUID addressing; account tokens and space-scoped tokens (space tokens
  auto-scope the server to their space).
- Neon cold-start resilience (35s timeout + one retry); friendly error messages
  for 401/403/429.
