# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

The log starts on 2026-10-14; changes made before that are not backfilled.

## [Unreleased]

### Fixed

- Count tokens and cost from every tool step of a reply, not only the last one, in its stats and the chat's total.

### Changed

- Switch the scrape.do web_search backend to the light Google search endpoint (`/plugin/google/search/light`), which returns the top 10 results at 10 credits per request.

### Added

- Show the memory changelog in settings → memories (all changes) and on each memory's page, and record whether a change came from the assistant's `memory` tool call or from you in the UI (`source` on `memory_revisions` and `GET /api/memory-revisions`); run `pnpm db:migrate` to apply.
- Allow editing your messages in private chats; saving resends from that turn and drops the turns after it.
- Show the model's thinking process in private chats, as collapsible blocks above each reply, matching threads.
- Show time to first token and generation speed (tok/s) in a reply's stats tooltip.
- Add a Test microphone button to Settings → Speech to text that records, plays the take back and shows the transcript from the selected transcription model.
- Let chats be sorted arbitrarily by dragging them within the PINNED section, a folder, or a date group of unfiled chats (desktop and touch), saved per section as `chats.sort_order`.

### Removed

- Remove unused exports, three unused UI primitives (`badge-dot`, `pill`, `sec-label`), and unused `nanoid`, `lucide-react` and `@opentelemetry/instrumentation` dependencies, and add `knip` (`pnpm knip`) and `pnpm typecheck`.

### Added

- Trace voice input: each transcription is a `transcription <model>` OpenTelemetry span with audio attributes (`talkative.audio.format`, `size_bytes`, `duration_s`, `sample_rate_hz`, …), language, transcript length and the provider's usage, plus the GenAI duration metric and exception event.
- Add the microphone to the message edit box (sent and queued messages): the transcript is appended to the edited text, and saving waits until it lands.
- Add voice input to the composer: a microphone button records, re-encodes the take as 16 kHz mono WAV, posts it as `file` to the new `POST /api/transcriptions`, and appends the transcript to the draft; it transcribes with the chosen transcription model (disabled until one is picked). Supports openai, openrouter, bifrost and ollama `/audio/transcriptions` (lm studio has none); ollama is best effort.
- Add a "Spoken language" setting to Speech to text (account preference, auto-detect by default) that is sent with each recording as `language` (`languages[]` for openai's `gpt-transcribe`).
- Add a "Microphone" setting to Speech to text that picks the input device voice input records from (per browser), falling back to the system default with a warning when it is unplugged.
- Add a "Transcription model" setting under Speech to text in Providers & models, chosen separately from the chat model in the same searchable model menu as the composer, listing transcription models only. Run `pnpm db:migrate`.
- Add a dismiss button to the model catalog and provider model-load error banners; the dismissed error stays hidden until it changes or the catalog loads cleanly.
- Add collapsible provider groups to the model picker list; a group header toggles its models, collapsed rows are skipped by arrow keys and Enter, and a search still shows every match.
- Add embedding models to the catalog: ollama embedding-only models and openrouter's `/api/v1/embeddings/models` are listed as `embedding` (badged in settings, kept out of the chat and decision pickers), and openai-compatible ids containing "embed" are classified the same way.
- Add `embedding` as a model kind in the model override form so a provider's model can be marked as an embedding model by hand.
- Add a regenerate button to the newest reply in the private chat (`/p`); it drops that reply and answers the same user turn again with the selected model.

### Changed

- Change the model picker button's loading label from "Loading…" to "Loading models…" while the model list request is in progress.

### Fixed

- Fix the auth pages and auth guard using the removed `unstable_redirect` from Waku 1.0.0-rc.6: they now call `requestRedirect` and return, so `pnpm typecheck` passes.
- Fix bifrost routing details (provider, requested and deployed model) going missing now that upstream reports them under `extra_fields.routing_info`.
- Fix find-in-chat not highlighting its matches: every match of the needle is lit again with the focused one in the stronger colour, a search result's words stay lit alongside them, and stand-ins for hits inside closed reasoning/tool cards no longer wipe the visible highlights or pile up in the DOM.
- Fix the private chat (`/p`) loading without a model when it is the first page opened: boot now picks the new-chat default model there too, so the model picker appears.
- Fix the model picker disappearing from the composer when no model is selected (a chat whose model is no longer in the catalog, a missing default, or a failed catalog load): the button now always shows, reading "Select model" or "Models unavailable", and the menu shows the load error with a Retry.
- Fix the model picker list showing "No models loaded." before the catalog request starts; it now shows a "Loading…" label in the picker button until models arrive.

## [0.4.0] - 2026-11-22

### Added

- Add loading indicators across the model picker button, popover search bar, and empty states while the model catalog is syncing or refreshing.
- Add a GitHub Actions release workflow (`.github/workflows/release.yml`) that publishes a GitHub Release from `CHANGELOG.md` and pushes a multi-arch (`linux/amd64`, `linux/arm64`) Docker image to `ghcr.io/fatihky/talkative` when a `v*` tag is pushed or dispatched manually.
- Add a batch decisions editor and results table on `/decisions` and `/decisions/[slug]` with editable input rows, bulk paste and CSV/TSV/JSON/JSONL import, starter sample batches, concurrent stateless evaluation (`POST /api/decisions` with `stateless: true`), per-question aggregate summary cards, sortable/filterable results tables, probability distribution inspection, and CSV/JSON/TSV export.
- Add `max` as a thinking effort level in the composer, the model settings and the model overrides, sent to models that list it (e.g. via bifrost's reported efforts or an override).
- Add a "Tool calls" list to the right panel's Chat context tab showing the open chat's tool calls on the current branch; clicking one scrolls to and flashes its card in the thread.
- Add "Find in chat" to the thread header's ⋯ menu, opening the same FindBar as the search button and mod+F.
- Add "Find in chat" to the sidebar chat row's ⋯ menu, opening the chat with its FindBar already up.
- Add a memory changelog: every create, update, append and delete of a memory, from the `memory` tool or the settings UI, is recorded in a new `memory_revisions` table (old and new value) and listed newest first at `GET /api/memory-revisions` (optional `?key=`); run `pnpm db:migrate` to apply.
- Add OpenTelemetry GenAI tracing (`src/server/telemetry.ts`): each reply is an `invoke_agent talkative` trace root linked to its request, with a `chat <model>` span per completion round-trip (provider, response model, finish reasons, token usage, cost, time to first chunk) and an `execute_tool <name>` span per tool call; classification, decisions and System One requests get their own spans.
- Add the `gen_ai.client.token.usage`, `gen_ai.client.operation.duration`, `gen_ai.client.operation.time_to_first_chunk` and `talkative.tool.duration` metrics.
- Add opt-in recording of prompt, completion, reasoning and tool argument/result text via `OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT` (`true`/`SPAN_ONLY` on span attributes, `EVENT_ONLY` on a `gen_ai.client.inference.operation.details` log event, `SPAN_AND_EVENT` on both); images are never recorded.
- Send logs to OpenTelemetry: every `console.*` line becomes a log record correlated with the active span, and the app emits `gen_ai.client.operation.exception`, `talkative.tool.error` and per-reply `talkative.agent.run` events.
- Add `talkative.prepare` and `talkative.finalize` spans around a reply's model lookup and final writes, and the `gen_ai.client.operation.time_per_output_chunk`, `talkative.agent.runs` and `talkative.agent.runs.active` metrics.
- Name incoming HTTP spans `<METHOD> <route>` with ids collapsed to `:id`, and set `http.route` on them and on `http.server.request.duration`.

### Changed

- Reduce the home-screen example prompt suggestions to three starters ("Explain a concept", "Debug an error", and "Summarize a topic").
- Let users know across provider warning banners, the model picker popover, the provider settings screen, and the send failure error card that they can continue chatting with operational providers even if a model provider crashes or becomes unreachable.
- Persist the sidebar's section collapse state (PINNED and the TODAY…OLDER groups) in `localStorage` so a group you folded stays folded after a reload.
- Match the width of the `/decisions` list page to the detail page card width (`min(1060px, 100%)`).
- Report `service.version` from `package.json` with telemetry, skip static assets and the compose healthcheck in HTTP traces, record only Postgres statement text (never bound parameters), and turn off the `fs`/`dns`/`net` and unused `openai` and `pino` auto-instrumentations.
- Flush buffered telemetry on SIGTERM/SIGINT and when the process runs out of work, and honor `OTEL_SDK_DISABLED=true`.
- Stop tracing a streaming reply's once-a-second progress writes, and keep the request body logged on a provider error out of OTel logs (local console only).

- Bump Docker actions (setup-qemu to v4, setup-buildx to v4, login to v4, metadata to v6, build-push to v7) in the release workflow to run natively on Node 24.
- Build Docker images using `--platform=$BUILDPLATFORM` for the build and production-deps stages so multi-arch images (ARM64) install dependencies and compile natively instead of running under slow QEMU emulation.
- Separate the "Start from an example" section on `/decisions` into its own card below the stored runs list.
- Redesign `/decisions` and `/decisions/[slug]` around a neo-brutalist card with `BUILD` / `RESULTS` tabs, a scrollable question rail, up/down choice and level reordering, two-step question delete and draft reset/revert, inline field validation, and per-option probability inspection in both light and dark themes.
- Slim the Docker image (about 1.15 GB to about 0.65 GB): the runtime stage installs production dependencies only, drops pnpm, and runs migrations from the bundled `dist/cli/migrate.js`; `@streamdown/mermaid` and `lucide-react` moved to `devDependencies` since they are bundled into `dist`; maintenance commands in the container now run as `node bin/talkative.mjs admin grant <email>` instead of `pnpm`.
- Scope the composer's Enter-key preference to mobile: desktop always sends with Enter (Shift+Enter breaks the line), while phones and tablets keep the send-or-newline choice.
- Edit several models' overrides at once on `/settings/providers`: each row keeps its own open editor, and the form moved to `components/model-override-form.tsx`.
- Saving, resetting or hiding a model override on `/settings/providers` patches the list from the write's answer instead of refetching the whole catalog.
- List override rows whose connection is gone or disabled under "Unmatched overrides" at the top of `/settings/providers`, with a delete action.
- Group hidden models by provider under "Hidden" on `/settings/providers`, showing each remote id without its `<connectionId>:` database prefix.

### Fixed

- Surface hanging and unreachable providers clearly with explicit timeout errors, provider name mapping in warning banners, and per-provider status tags in the model picker.
- Hide the chat composer on the `/decisions` list route, matching the decision detail editor.
- Register the OpenTelemetry ESM loader hook for real: `instrumentation.mjs` passed a specifier to `module.registerHooks()`, which ignores it, and `@opentelemetry/instrumentation` wasn't a direct dependency. It now uses `import-in-the-middle`'s synchronous hooks, falling back to `module.register()` on older Node versions.
- Keep `ioredis` and `@opentelemetry/api` out of the server bundle so Redis commands get traced in production (the bundled copy of `ioredis` was never patched) and app spans share the preloaded SDK.
- Send the composer's thinking effort with regenerate and tool-call retry; both left it out, so the server always used `medium`.
- Log the upstream's response body and the request body (each up to 4,000 characters) to the server console when a chat or completion request fails, instead of keeping only the first 300 characters of the response in the error.
- Clamp the reasoning effort to the model's listed levels on every provider compatibility, not just bifrost, so an overridden model listing e.g. only `off`/`low`/`high` no longer gets the default `medium` and a 400 from the upstream.
- Let a model's override be edited while another model's save is still in flight; the finished save no longer closes the newly opened editor, and Save is no longer disabled by an unrelated row's save.
- Apply a folder's system prompt to the first reply of a chat started inside it; the chat was filed by a PATCH after the send, so the first run's system turn was built without the folder.

## [0.3.0] - 2026-11-03

### Added

- Add an `append` action to the `memory` tool: it adds a line to an existing fact (creating the key when it doesn't exist yet) instead of replacing it, so accumulating facts like a list of decisions no longer need a full rewrite; memory cards label the call `APPENDED` (`SAVED`/`LISTED`/`FORGOT` for the other actions) instead of always `SAVED`.
- Open a turn's reasoning and tool cards when a search hit (or the find bar's current match) lands inside one, and mark a match that stays in a closed card on its head, so a search never hides behind a collapsed block.
- Let a queued message be edited in place in the thread's queue list: it keeps its spot in the send order and is restamped with the composer's current model and params.
- Lead the model list on `/settings/providers` with the last 5 models used across chats as a "Recent" group of the same editable rows; opening one clears the search and provider filters.
- Render GitHub `github_repo_search`, `github_issue_search`, `github_pr_search` and `github_discussion_search` results in the thread as clickable title/URL/detail links, like `web_search`, with the raw API response behind the "inspect raw results" disclosure.

- Show the provider connection's name above the model name in each assistant message header, so replies to a model served by several connections stay distinguishable.
- Add a Fork button to assistant replies: it copies the branch up to that reply into a new chat titled `copy of <title>`, toasts the new title and opens it, leaving the original untouched.
- Add a per-user Enter-key preference for the composer: Enter can send the message or start a new line (Shift+Enter always breaks, ⌘/Ctrl+Enter always sends). Set it on `/settings/appearance` or by clicking the send hint in the composer footer; it is stored server-side and follows the account across devices.
- OpenTelemetry: `instrumentation.mjs` is preloaded with `node --import` by `pnpm dev`, `pnpm start`, the packaged `talkative` CLI and the Docker image, and reports a service name (new `OTEL_SERVICE_NAME`, default `talkative`). Configure the exporter with the standard `OTEL_*` variables.

### Changed

- Default the app container to OTLP over gRPC at `http://localhost:4317` (`OTEL_EXPORTER_OTLP_ENDPOINT` / `OTEL_EXPORTER_OTLP_PROTOCOL` in `compose.yml`), still overridable from the environment.
- Show each model's capabilities on `/settings/providers` as icon badges (thinking, vision, tools, audio, JSON, fast, decisions) with tooltips instead of a `vision:yes · tools:no` text readout.
- Spell out what each capability flag does in the tooltips on `/settings/providers`: the row badges and the edit form's `Supports` checkboxes now explain tools, JSON, fast and the rest instead of just naming them.
- Key model overrides by provider connection and the model id string from the provider's `/models` endpoint (`(user_id, connection_id, model_id)` primary key, `remote_id` column dropped) instead of a concatenated `model_id` string; every model — user-added ones included — is now addressed by the catalog id `${connectionId}:${modelId}`, so the `custom:` id prefix is no longer minted for new saves and user-added models no longer fall back to canned demo replies. Old chats carrying `custom:`-prefixed (or percent-encoded) ids still resolve. The migration re-keys existing rows: it percent-decodes ids, splits connection ids out of the old strings, strips the `custom:` prefix, and drops rows it can't map, keeping the newest save when a pair ends up twice.
- Show a "Model override saved" / "Model override reset" toast when an override is saved from the dialog, hidden, unhidden or reset on `/settings/providers`.
- Show a "Tool settings saved" toast once a tool-preference edit is persisted, so a grant, provider, result-count or concurrency change no longer saves silently.
- Filter the capability-overrides list on `/settings/providers` by provider in the browser, over the list already loaded, instead of refetching it with `?provider=<name>`; hidden models now carry their provider name so they filter too.

### Fixed

- Keep a chat's queued messages across a page refresh: the send queue is mirrored to localStorage (cleared when its last turn is sent, removed or the chat is deleted) and restored when the thread loads, so turns queued behind a running reply are no longer lost and still send once it finishes.
- Decode the model id that `PUT/GET/DELETE /api/model-overrides/:id` receives: Waku hands api route params through percent-encoded, so every save was stored under an id like `3%3Adeepseek%2Fdeepseek-flash` that the merged catalog never matches — overrides, hides and resets silently did nothing (custom models kept working only because their ids round-trip consistently). Rows saved before this fix under encoded catalog ids can be normalized with `UPDATE model_overrides SET model_id = replace(replace(model_id, '%3A', ':'), '%2F', '/') WHERE model_id ~ '^[0-9]+%3A';`
- Stop model override saves from dropping already saved overrides: the form prefilled from the merged row and compared against it, so a second save omitted every field the first one had overridden (context window, max output, thinking levels, capabilities, pricing) and the PUT cleared them. Fields now compare against the catalog and are always re-sent while overridden.
- Keep a custom model's connection when it is hidden or unhidden: hide/unhide no longer nulls its `connectionId`/`remoteId`/`baseUrl` (which made the model vanish from every list), hidden entries now carry the stored override so Unhide restores the row as it was, and a PUT that clears everything finally drops the row instead of leaving a blank one with the "overridden" badge.
- Accept `0` for a model override's context window or max output, which `parseInput` previously treated as unset.
- Let the model-override dialog turn a capability off, not just on: the form now sends only the `Supports` checkboxes that differ from the catalog row (the old body only ever sent `true` values, so unticking a tool-capable model did nothing), and the PUT drops a block that merely restates the provider's flags so it can't pin today's catalog.
- Unwrap Google's `google.com/goto` and `/url?q=` redirect links in scrape.do search results: the backend now asks for `resolveGoto=true` and any redirect left in `link` is resolved locally, so the model and the tool card see the publisher URL.
- Give every outside link `rel="noopener noreferrer"`, including markdown and artifact links, which previously only had `noreferrer`, and the search results in tool calls, which had neither `noopener`.
- Stop sending `reasoning_effort` to models whose reasoning capability is unknown — `GET /v1/models` exposes none for openai and ollama, so every request carried a guessed `medium` that models without the parameter reject with a 400; a model with `thinkingLevels: []` still gets no effort on any compatibility.
- Skip System One/decision models when background jobs like chat classification pick a model, so an ollama connection whose first model is a decision model no longer fails with `"<model>" does not support chat`.
- Show each provider's models on `/settings/providers` as one group instead of splitting them into many small groups that followed the alphabetical order across providers.
- Keep every provider chip on `/settings/providers` while one is selected, so you can switch providers directly, and offer every connection to Add model while a filter is on.
- List hidden custom models on `/settings/providers` so they can be unhidden.
- Stop the page's slow first catalog refresh on `/settings/providers` from overwriting a newer model list.
- Stop saving a capability override from writing back the catalog values the form was prefilled with: only ticked supports are sent, and an untouched thinking list is no longer saved as "takes no effort", so saving one field no longer wipes the provider's thinking levels and disables the composer's effort picker.
- Let the composer span the full width of the chat column on phones: below 640px the dock drops its side gutter (and the stage, folder screen and banner stack drop theirs too), so the input, tool bar and footer run edge to edge instead of sitting in an 8px margin.

## [0.2.2] - 2026-10-29

> 🇹🇷 Cumhuriyetimizin 103. yılı kutlu olsun!

### Added

- Make the model list on `/settings/providers` editable: correct a model's name, context window, thinking levels/default and other capabilities, set its USD-per-million pricing, hide models from every picker, and add models the provider doesn't list (with their own upstream name and optional base URL) — with Reset returning a model to what the provider reports. Overrides are stored per user in a new `model_overrides` table and applied wherever the catalog is read: the composer, decisions runs, settings, and the server's reasoning-effort lookup.
- Show local model sizes (and quantization) in the composer's model selector, replacing the $0/M pricing line for lm studio and ollama models.
- Filter the model catalog on `/settings/providers` when a provider name is clicked, and show the active provider as a clearable badge above the list.

### Changed

- Make the sidebar's "New chat" buttons links to `/`, so cmd/ctrl/shift-click (or middle-click) opens a fresh chat in a new tab.

### Fixed

- Send the running app's real version in the `talkative/<version>` user-agent (read from `package.json` instead of a stale hardcoded `0.1.0`), and give the `http_fetch` tool's own requests the same version instead of a hardcoded `1.0`.
- Omit the reasoning effort entirely for a model that reports no selectable level (`thinking: unknown`), instead of sending an empty `reasoning: {}` to bifrost or a guessed `reasoning_effort` elsewhere.
- Send the opened provider API key with the `/models` lookup that resolves bifrost reasoning effort, so the request is no longer rejected for a missing virtual key.
- Filter the capability-overrides list on `/settings/providers` by the focused provider server-side (`?provider=<name>`), so the row count, rows and hidden models all match that provider — including a provider whose every model is hidden — and the clearable provider chips now come from the configured connections instead of the visible rows.

## [0.2.1] - 2026-10-28

### Changed

- Stop snapping the sidebar width to fixed presets on resize release; keep it exactly where the pointer is dropped.

### Fixed

- Resolve the reasoning effort against the model's reported levels before sending it upstream (bifrost forwards `reasoning.effort` verbatim, so an unlisted level was a 400), omit the parameter entirely for models with no selectable effort instead of guessing one, never send `none` for "off", and stop the composer displaying a level a model can't take when the model reports none. A clamped level is noted in the transcript.
- Stop the chat behind the mobile drawer from scrolling when a touch drag starts on the drawer scrim (or on the chat list once it has reached its end).

### Added

- Show the hover action row (copy, provider stats, delete) under private chat message bubbles.
- Retry `web_search` and `http_fetch` upstream calls that answer 429, backing off on the provider's own `Retry-After`/`X-RateLimit-*` hints and sharing a per-provider cooldown across concurrent calls.

## [0.2.0] - 2026-10-24

### Added

- Let `ask_user` ask multi-select questions: the model can set `multi_select` (globally or per question) and the card's options toggle instead of replacing each other, sending the picked labels joined by ", ", while typing a free-text answer still overrides the picks.
- Backdate a send by opening it with a `[yyyy/mm/dd HH:mm]` prefix: the turn (and its reply) are timestamped to that local wall-clock time and the prefix is dropped from the stored text, so long-running chats can slot historical entries into the transcript.
- Add a composer clock toggle that, for one send, prefixes every history turn sent to the model with its `[yyyy/mm/dd HH:mm]` timestamp so a long conversation carries its timeline into context.
- Store the timestamp-prefix toggle on the user turn (`messages.timestamp_prefix`) and mark such turns with a clock icon in the transcript; regenerating or retrying their reply re-sends the history timestamped too.
- Add ranked full-text message search on Postgres GIN indexes (`simple` config, expression indexes over message text and, optionally, reasoning and tool-call output) plus `pg_trgm` indexes for substring matches; queries support prefix words, `"phrases"`, `-exclusions` and `or` (migrations `add_pg_trgm_extension` and `add_message_search_indexes`).
- Add a `/search` page (sidebar and palette "See all results") with author, time range, folder, model, reasoning/tool-output and sort filters, highlighted snippets grouped by chat, and infinite scroll.
- Add find-in-chat (⌘F / Ctrl+F or the thread header's search button) that highlights matches on the visible branch and steps through them.
- Open a search hit at its message: `/c/<chat>?m=<message>&q=<query>` switches to the hit's branch, centers and flashes the message and highlights the matched words.

### Changed

- Give a streaming reply up to 10 minutes to send its first chunk (so a local backend like LM Studio can finish prefilling a long prompt) and raise the between-chunk idle timeout from 2 to 5 minutes before reporting "<provider> stopped responding".
- Count the effective system prompt (folder chain plus the chat's own, or the pending folder and prompt on home) in the composer's context meter, and break its hover tooltip down into folder and chat tokens.
- Remove the 20,000-character cap on chat and folder system prompts: `parseSystemPrompt`, the two prompt editors, and the home-draft prompt box no longer truncate or reject long prompts.
- Let the right panel be resized on the overlay sheet too (768px and up): it now carries the same drag handle, double-click reset and keyboard resize as the docked layout, sharing one stored width, while a full-screen phone sheet stays fixed.
- Rank `chat_search` tool results with the same full-text search as the UI and accept its query syntax.
- Extend `GET /api/search` with filters (`role`, `chat`, `folder`, `model`, `after`, `before`, `extra`), `sort`, paging (`limit`/`offset`/`next`) and highlight-marked snippets; the palette's message hits are now ranked and come only from the server.
- Slow note auto-save from a 500ms to a 1500ms debounce so continuous typing sends fewer PATCH requests (leaving the editor still flushes immediately).

### Fixed

- Make the sidebar rows' ⋯ menus open on phones again: the menus portal at z 40, under the mobile drawer's z-50 scrim, so a tap hit the scrim instead of the menu — they now paint at z 55, above the drawer, and a press on a row's own ⋯ trigger (or folder chevron) no longer arms the touch drag that was swallowing the click.
- Drop the `REASONING` pill from a thought block once thinking has settled, so the header reports only the duration instead of still labeling finished reasoning as reasoning.
- Keep the right panel's width drag anchored to the panel's right edge (it measured `clientX` from the left of the viewport, so any drag on the docked panel snapped to 720px), widen the handle's grab area, and capture the pointer with a drag overlay so dragging across an artifact or preview iframe no longer freezes the panel mid-resize.
- Keep the new-chat default model from leaking into existing chats: reloading on a chat page no longer overwrites that chat (and the persisted draft) with the default, picking a model inside a chat only re-selects it for that chat instead of also becoming the default, and a chat whose thread hasn't loaded yet shows no model rather than the default it never used.
- Fix upward scrolling while a reply is streaming: the auto-scroll's own scroll events no longer re-pin the view to the bottom, so scrolling up mid-stream now sticks instead of being yanked back down by each token.
- Reset the composer's "last reply cost" to the ~estimate while a reply is regenerated or a tool call is retried, instead of showing the replaced reply's cost: the cost now reads from the visible branch, so the replaced sibling's cost drops out as soon as the new branch starts.

## [0.1.2] - 2026-10-20

### Added

- Give the thread header's ⋯ menu the same chat actions as the sidebar row (rename, pin, system prompt, move to folder, export, delete) and add "Move to…" to it, built from one shared list so the two menus can't drift.
- Show the app's real version in the status bar footer (it was hard-coded to `v0.4.1`), inlined from `package.json` at build time so only the version number ends up in the bundled client javascript.
- Mark chats that carry their own system prompt with a small sliders icon in the sidebar, and show how many folder prompts apply ahead of the chat's own in the system prompt editor.
- Show the signed-in user's name and email in the topbar account menu and their initials in the avatar chip, driven by the live session instead of hard-coded stubs.
- Show the provider name on each model option in the composer's model picker, so it stays visible even when a search query flattens the provider-grouped list.

### Changed

- Make the user-message Edit and Copy actions icon-only, dropping their text labels (tooltips and accessible names are unchanged).
- Make moving chats and folders between folders work on phones and tablets: mobile never fires HTML5 drag & drop, so sidebar rows now also start a pointer drag with a lifted ghost copy under the finger and auto-scroll when held near the list's edges.
- Keep the sidebar rows' ⋯ menu visible on small screens (it was hover-only, so it couldn't be opened on touch) and label "Move to…" as "Move to… (or drag)" on phones so the gesture is discoverable.
- Narrow the composer's side padding on small screens (from `px-4` to `px-2`) so it uses more of the width on phones.
- List `get_current_timestamp` first in the Tools grants popover so the clock tool sits at the top of the list.
- Ask for confirmation before deleting a folder from the sidebar, noting that its subfolders and chats move up a level instead of being removed.
- Let the right panel's chat-scope system prompt box be used on home, before a chat exists: the prompt is kept on the composer draft and stored on the new chat by its first send, so that first reply already runs with it.
- Move a decision's run stats (tokens, cost, latency, model, last run time) from the page footer to just under the title, and put "Run again" beside the results summary at the top instead of below it.
- Cap tool-call cards at 80% of the assistant column width on medium screens and up, so they read as narrower annotations under the prose instead of spanning the full message body.
- Drop recent chats from the home-screen suggestions so only the fixed pinned + static prompts show, keeping previous conversations' instructions out of the "new chat" starters.

### Fixed

- Match the mobile drawer's close bar to the sidebar's stored width (it was pinned to `w-64`) and to the topbar height, so the two pieces no longer show a step where the upper strip is narrower than the list below it.
- Edit message box now auto-grows to fit the text instead of collapsing to a tiny box on long single-line messages.
- Wire the right panel's chat-scope system prompt box to the active chat (it was an unwired stub), with Save, Discard and a saved/unsaved label so a stored prompt edit is always visible.
- Copy `pnpm-workspace.yaml` into the Docker runtime stage so pnpm settings (build allowlist, release-age excludes) still apply to the container's `pnpm db:migrate` command.

## [0.1.1] - 2026-10-15

### Added

- Identify the app to providers: send a `talkative/<version>` user-agent on every outbound provider request and OpenRouter app-attribution headers (`HTTP-Referer`, `X-OpenRouter-Title`, `X-OpenRouter-Categories`) so Talkative shows up in OpenRouter rankings and analytics.
- Link the composer's "not reported by this provider" thinking note to Settings → Models, deep-linking to the model via a `?model=` search prefill on /settings/providers.
- Show a compact "Results" summary at the top of a decision editor once it has answers, so the headline value and confidence for every question are visible at a glance without scrolling past the form.

### Changed

- Widen the thread/composer/stage column from 760px to 880px.
- Lighten the user message bubble background in dark theme so it reads more clearly against the dark stage.
- Render `web_search` tool results as clickable title/URL/snippet links in the thread and tuck the raw provider JSON behind a collapsible "inspect raw results" disclosure instead of dumping it inline.
- Show `used / —` in the composer's context meter when the model window is unknown (previously only the used count appeared), and expose the full, locale-formatted context size in the meter's `title` tooltip.
- Adopt the "clean layout" design system: a green OKLCH accent, 14px type scale with a `clamp()` H1, 8/12px radii, a 48px topbar with green brand mark and capitalized wordmark, and OKLCH light/dark tokens throughout.
- Redesign the UI to the handoff: chat turns, tool cards, the `ask_user`/reasoning views, and the composer's model/tool pickers, plus a new `Pill` primitive and ripple animation.

[0.1.1]: https://github.com/fatihky/talkative/releases/tag/v0.1.1
[0.1.2]: https://github.com/fatihky/talkative/releases/tag/v0.1.2
[0.2.0]: https://github.com/fatihky/talkative/releases/tag/v0.2.0
[0.4.0]: https://github.com/fatihky/talkative/releases/tag/v0.4.0
[Unreleased]: https://github.com/fatihky/talkative/compare/v0.4.0...HEAD
