# LocalChatArchive

![Latest V3 yearbook: 21 interactive chapters, using fictional data](docs/showcase/v3-cover.webp)

Turn an extracted ChatGPT export into a **searchable offline archive**. Open `index.html` to jump from a keyword to the original conversation and read code, formulas, images and branches. Missing resources are marked in place.

By default, you get the reader only. Add `--analysis` for a local report on your questions and learning habits, with links back to the messages behind each observation. **Both modes work without an API key and fully offline.**

V2 adds an **optional AI deep analysis** command (`analyze-ai.mjs`): you configure your own OpenAI-compatible HTTPS endpoint, model name and service-specific API key; you preview the selection, redacted text, batches and cost estimate locally; data is sent only after you type the exact confirmation phrase in an interactive terminal; the resulting AI report is readable offline and links every observation back to the original messages.

> **Unofficial project.** Not affiliated with, sponsored by, or endorsed by OpenAI. "ChatGPT" is used only to describe the export format this tool reads.

[中文 README](README.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Changelog](CHANGELOG.md) · [V1 verification](docs/VERIFICATION.md) · [V2 verification](docs/V2_VERIFICATION.md)

## V3 · Your year in ChatGPT

The opening screenshot and previews below are regenerated from the current V3 fictional walkthrough with **21 interactive chapters**. Unofficial character art by ZipZipPipe; see [art credits](THIRD_PARTY_NOTICES.md) and [screenshot provenance](docs/showcase/README.md).

| A year of writing | Conversation depth |
|---|---|
| ![Writing volume](docs/showcase/v3-reading.webp) | ![Conversation depth](docs/showcase/v3-depth.webp) |
| Activity by hour | Topics across the year |
| ![Night activity](docs/showcase/v3-clock.webp) | ![Topic fragments](docs/showcase/v3-fragments.webp) |
| Six observable question habits | Personal records |
| ![Interactive radar](docs/showcase/v3-radar.webp) | ![Annual gallery](docs/showcase/v3-gallery.webp) |

Run `npm run demo:annual` after dependency installation for a fictional three-year walkthrough and a simulated letter. In the launcher, enter `demo` at the first prompt or `a` at the third prompt to include the yearbook with your own archive. The interface is in Chinese.

**v3.0.1** adds portrait/landscape sharing, badges off by default, download retries and navigation/playback fixes. Rebuild from the original export into a new output directory after upgrading: existing offline HTML embeds the older code. See the [changelog](CHANGELOG.md) and [patch review](docs/V3_0_1_VERIFICATION.md).

The five themes include the [original illustration by ZipZipPipe](https://www.pixiv.net/artworks/148186519), a fan illustration set, a cinema, a fantasy expedition and a space journey. See [art credits](THIRD_PARTY_NOTICES.md) and [V3 checks](docs/V3_VERIFICATION.md).

**First run on Windows** — Extract the export and install Node.js as described below. Double-click `start-windows.cmd`, select the extracted folder and a new output directory, then press Enter at the analysis prompt.

## Usage modes

| Mode | How to enable | API key? | Output |
|---|---|---|---|
| **Default: restore chats only** | Just build, or press Enter in the launcher | Not needed; no network | `index.html`, `pages/`, `assets/`, `vendor/`, `catalog.js`, `search-text.js`, `validation.json`, `第三方许可.txt` |
| **Optional: five local insights** | Add `--analysis` to the build, or answer `y` to question 3 in the launcher | Not needed; no network | Adds `insights/index.html`, `report.md`, `summary.json`, `daily.csv`, `labels.csv` |
| **Yearbook (V3)** | Use `--annual` | Offline, no key | Includes the reader, local insights and `annual/index.html`, `report.md`, `summary.json` |
| **Optional: AI deep analysis (V2)** | Separate command `analyze-ai.mjs`: `--list` / `--preview` locally, then `--send` with an interactive confirmation phrase | Your own service-specific key (`LOCALCHAT_API_KEY` + `LOCALCHAT_KEY_FOR`); only sent to your HTTPS endpoint | New output dir with `index.html`, `report.md`, `summary.json`, `coverage.json`, plus sibling private `.ai-state` dir |

- **Reader**: conversation list, full-text search with jump + highlight, table of contents, main line and folded branches, Markdown, syntax highlighting, KaTeX math, tables, images, attachments, citation chips, SVG diagrams and supported local interactive widgets. Missing resources are shown as placeholders.
- **Five local analyses** (all deterministic local rules; **no model, no API key, no network**):
  1. Chat frequency: main-line user messages by day / week / month / hour / weekday, zero-filled, active days, longest streak, two means.
  2. Two-axis classification: every independent user message gets one domain and one purpose, with rule IDs and unknown rate.
  3. Thinking-style signals: asking for principles, asking for verification/counterexamples, comparing options.
  4. Learning-habit signals: requesting practice, requesting review, describing an attempt and asking for feedback.
  5. Personal report: offline HTML + Obsidian-friendly Markdown + JSON + CSV, with numbers, short verbatim quotes, clickable back-links, limits and verifiable suggestions.
- **V2 AI deep analysis (optional, off by default)**: independent `analyze-ai.mjs` with custom OpenAI-compatible HTTPS root URL, model and dedicated key; local selection, redaction, batch/budget/cost preview; sends only after an explicit confirmation phrase in an interactive terminal; round 1 classifies and extracts per batch, round 2 synthesises only from verified candidates and local metrics (confirmed separately); resumable without resending succeeded or reconciliation-pending batches; script-free, remote-free offline HTML/Markdown/JSON report with locally verified quotes and back-links. The two V1 modes stay fully offline; `build-archive.mjs --ai` is still rejected.

## Requirements

- **Node.js 20+** (required by `marked` 18 and `highlight.js` 11).
- Tested: Windows 11 (10.0.26200), Node.js 22.23.4, npm 10.9.9; browser checks with Chrome 159 headless via Playwright-core 1.66.1.
- Independent acceptance also passed on Windows with Node.js 24.15.0; see the [fix verification record](docs/ACCEPTANCE-FIXES-2026-12-21.md). Linux/macOS start scripts have not been tested on real Linux/macOS hosts. Support for other environments depends on actual verification.
- Installing dependencies needs network once (`npm ci`); building and reading archives work fully offline. V2 list/preview/redaction/budget estimation and report reading are also offline; only the AI send step contacts your HTTPS endpoint.
- Real HTTPS services have **not been tested online**; automated tests use fictional data, fake keys and an injected transport (reports are marked as simulated-test reports).

Content verification reconstructs expected pages from the original export with the current renderer, without writing files. It compares complete pages while allowing LF/CRLF differences, preserving checks on code, operators, task state, links and added text. Use compatible tool versions, dependencies, templates and the original export. This checks this tool's output and cannot recover content missing from the export. Run `npm run test:acceptance` for the independent acceptance cases.

V2 adds `npm test` AI suites, `npm run test:ai` (independent end-to-end simulation with fake transport and a clearly marked simulated report) and optional `npm run test:browser:ai -- --report <dir> --archive <dir>`. No real or paid API is called in tests.

## Quick start

Run these commands in the project root. They use [fictional test data](examples/README.md). For your own chats, replace `./examples/demo-export` in both commands with the same extracted directory and choose a fresh private output directory.

```bash
npm ci --ignore-scripts --no-audit --no-fund
npm test

# Mode 1: reader only (default; no report is created)
node build-archive.mjs --source ./examples/demo-export --output ./local-output/reader
node verify-archive.mjs --source ./examples/demo-export --output ./local-output/reader

# Mode 2: reader + five local insights (offline, key-free)
node build-archive.mjs --source ./examples/demo-export --output ./local-output/full --analysis --timezone Asia/Shanghai
node verify-archive.mjs --source ./examples/demo-export --output ./local-output/full --require-analysis
```

Open `local-output/reader/index.html` or `local-output/full/index.html` in a browser. In Mode 2 the sidebar shows a link to `insights/index.html`.

- `--source` and `--output` are required; `--output` **must not exist**. Existing directories are never overwritten or deleted.
- Unknown flags (including `--ai`), typos, empty values and invalid timezones are rejected with a non-zero exit code.
- `--timezone` accepts IANA names such as `Asia/Shanghai`, `UTC`, `America/New_York`; the default is the system timezone.
- Launchers: `start-windows.cmd` (double-click) and `./start.sh`. Every launch defaults to reader-only; the choice is not persisted.

## Annual stories

```bash
node build-archive.mjs --source ./export --output ./local-output/my-year --annual --timezone Asia/Shanghai
node verify-archive.mjs --source ./export --output ./local-output/my-year --require-annual
node analyze-ai.mjs --source ./export --archive ./local-output/my-year --annual-year 2026 --preview
```

Use an existing year in the last command. Open `annual/index.html`, choose a year, and swipe or use arrow keys. Up to 21 chapters cover first messages, activity, streaks, revisits, language and annual comparisons. Local timestamps determine calendar years. Undated messages are counted separately. The latest year is compared through its last recorded date.

Both the offline and optional AI editions include an animated book (500 characters per page), conversation depth rings, a 24-hour clock, interest tiles, a six-axis radar chart and a collection of personal records. Select a tile or radar label to see counts and active days. The chart uses square-root scaling and local phrase matches. These views work without an API or an internet connection.

Keep the source report private. Privacy display only hides text on screen. Use Share to export a portrait (1080 × 1920) or landscape (1920 × 1080) PNG, or a separate offline HTML story that can save the same poster. Badges, categories and peak hours are opt-in each time.

For an optional AI letter, configure a provider as described below. Replace `--preview` with `--send --base-url https://gateway.example/v1 --model your-model --output ./local-output/my-letter` using your actual provider and model. Use a fresh sibling folder on the same drive. Confirm only after reviewing the full-year aggregates and up to 12 redacted excerpts of at most 80 characters each. Exclusions affect excerpts only. Open the new offline report or import its `annual-ai.json` through the original report’s info dialog.

## Input format

`--source` must be an **extracted** export directory (ZIP is not read directly):

1. With `export_manifest.json`, shards listed in `logical_files["conversations.json"].files` are read in order; if absent, `export_files[].path` entries matching `conversations*.json` are used. Missing/invalid listed shards fail explicitly.
2. Without a usable manifest, top-level `conversations.json` or all `conversations-*.json` shards are read. Having both is rejected as ambiguous.
3. UTF-8 BOM, `id` and `conversation_id` are supported. Identical duplicate conversations are processed once; conflicting duplicate conversation IDs and corrupt JSON fail with a clear error that never echoes chat text.
4. Attachments (optional): top-level regular `*.dat` files matched through `conversation_asset_file_names.json`, `library_files.json`, IDs and file signatures. Missing metadata files are allowed (plain-text export). `sandbox:` references become local links only on a unique trusted match; otherwise an in-place placeholder is shown. Symlinks and path traversal are rejected.

## V2: AI deep analysis (bring your own key)

```bash
# 1) Local selection and preview (no key read, no network, no body-containing files written)
node analyze-ai.mjs --source ./examples/demo-export --archive ./local-output/reader --list
node analyze-ai.mjs --source ./examples/demo-export --archive ./local-output/reader --preview --conversation demo-algo --from 2026-11-02 --to 2026-11-02 --base-url https://gateway.example/v1 --model demo-model

# 2) Configure a service-specific key (read only after send confirmation; never put it in the repo or CLI)
export LOCALCHAT_API_KEY='YOUR_KEY'
export LOCALCHAT_KEY_FOR='https://gateway.example/v1'   # must equal the normalized service root, including path

# 3) Send from an interactive terminal and type the exact confirmation phrase shown
node analyze-ai.mjs --source ./examples/demo-export --archive ./local-output/reader --send --output ./local-output/insights-ai/run-01 --conversation demo-algo --from 2026-11-02 --to 2026-11-02 --base-url https://gateway.example/v1 --model demo-model

# Resume after timeout/interrupt (re-validates state and asks for a fresh confirmation)
node analyze-ai.mjs --resume ./local-output/insights-ai/.run-01.ai-state --send
```

- **Selection**: `--conversation` uses explicit `code:C1` (local code) or `id:<conversation id>`; non-conflicting bare `C1` / real id still works, but a bare token that collides with another conversation id (including case differences) is rejected with a hint to use the explicit form. `--list` prints copyable `--conversation code:C1` / `--conversation id:<id>` syntax and previews show the selected local code and date range (not the real id). `--exclude` accepts `U01`, `U01.2`, `code:C1#m0`, `id:<id>#m0`. Conditions intersect; comma lists union; empty by default, only explicit `--all` selects everything; invalid filters fail and are never widened.
- **Preview**: non-interactive output is a safe summary only (counts, exclusions, batches, token/cost estimates, phrase); interactive commands: `v U01` / `v B01` view final redacted text or exact request body, `x U01` exclude and recompute, `r`, `q`. No key needed.
- **URL/key rules**: HTTPS only; the endpoint is the normalized root + `/chat/completions` exactly once (no auto `/v1`, port/sub-path kept, full endpoint path rejected); no credentials/query/fragment/backslash/control/ambiguous paths; TLS verification kept; redirects refused; `LOCALCHAT_KEY_FOR` must match the normalized root; no fallback to other key variables or `.env`.
- **Requests**: non-streaming Chat Completions with only `model`, `messages`, `stream:false` and exactly one output-limit field (`max_completion_tokens` default, `--limit-field max_tokens` optional). No tools, files or browsing. Data is passed as JSON marked as untrusted data, separate from system instructions. `--timeout-ms` (default 60000) applies to initial calls, 429 retries, synthesis and resume, is bound into the confirmation phrase and cannot be changed on resume. Responses with `refusal: null` / `tool_calls: null` are accepted; real refusals, truncation and real tool calls are rejected.
- **Limits and cost**: `--max-requests 4`, `--max-input-bytes 12000`, `--max-output-tokens 2048`, `--max-total-tokens 24000`; pre-reserve before each request, reconcile with trusted `usage`, keep reservation when usage is absent; 401/403 stop immediately; 429 retried at most once within budget; timeout/network/5xx marked `needs_reconciliation` and never silently resent. Costs show a currency estimate only with verified per-million input/output prices and currency; otherwise “费用未知” (never 0); `--max-cost` without prices refuses to send.
- **State and partial reports**: output must be new and not overlap source/archive; state is a sibling `.<name>.ai-state` dir (schema v2) with hashes, batch states, validated results, per-attempt records (reserved/actual tokens, estimated cost, outcome) and a budget ledger (no key, headers, full requests or raw responses). Resume only accepts the state plus matching source/archive/base-url/model; any scope, exclusion, budget, pricing, cost, timeout or model change is rejected with zero requests and leaves state untouched. Resume re-shows the normalized full URL, model, scope code/date, pending batches with `v B01`/`v U01` view, used/remaining budget, cost or “费用未知” and the data-policy “政策未核实” notice, then asks for a fresh confirmation phrase. Ledger inconsistencies, tampered state, wrong state/output correspondence, overlapping paths, old schema versions, changed source/archive, existing output or a held lock are rejected with zero requests; only the current process lock is ever released. Cancel the synthesis round to get a clearly marked partial report.
- **Report**: `index.html` (no scripts, CSP `connect-src 'none'`, no remote resources), `report.md`, `summary.json`, `coverage.json`; coverage obeys `selected = excluded + classified + pending + failed + unprocessed`; every quote is ≤80 chars, verbatim from approved redacted text **for the specific batch that produced the observation** (split messages cannot quote another batch’s text) and links to the archive anchor; observations rejected by local evidence/multi-day checks never reach the synthesis request; cross-batch label conflicts are pending, any failed split makes the message failed. Synthesis receives only minimal previewed relative-period metrics (no absolute dates/ids, no zero-filled calendar). Unsupported multi-day claims and diagnosis-like claims are rejected.
- Exit codes: 0 success; 2 usage/config; 3 validation/state; 4 cancelled/not confirmed/missing or wrong key (zero requests); 5 partial or needs reconciliation.

## Output layout

```text
<output>/
  index.html                 offline reader entry; report link only when insights were generated
  pages/<page>.html          one page per conversation; anchors m0,m1,… (main) and b0,b1,… (branches)
  assets/  vendor/           local scripts, styles, media, KaTeX fonts and marked
  catalog.js  search-text.js conversation index and searchable text (private data)
  validation.json            counts, missing resources, degradations, errors
  第三方许可.txt              full third-party license texts shipped with the archive
  annual/                    only with --annual (private interactive HTML, Markdown, JSON)
  insights/                  with --analysis or --annual
    index.html               offline report (SVG charts, no scripts)
    report.md                same-source Markdown report
    summary.json             schemaVersion 1: timezone, stats, quality, labels, observations, evidence
    daily.csv                daily independent user message counts
    labels.csv               per-message two-axis labels and rule IDs (no message bodies)
```

## Metrics and classification

- **Denominator**: main-line (`current_node` → `parent` reversed) user messages with content type `text` / `multimodal_text` that are not hidden. Assistant/system/tool/thought/reasoning-recap messages and other branches are excluded from the user denominator (branches remain readable and are counted separately as `branchUsers`).
- **Deduplication**: identical conversations once; a node ID shared across conversations is counted once only when message ID, role, timestamp, content and attachment identity match (evidence belongs to the first page in conversation-ID order). Conflicting content for the same node ID stops analysis with an error. Identical text under different IDs is never merged.
- **Time**: message `create_time` (Unix seconds) bucketed by local calendar in the chosen IANA timezone. `null`, empty, non-numeric or 0 timestamps are `unknownTime`: counted in totals and labels, excluded from date charts, never turned into 1970. Monday is the week start; DST, month and year boundaries use calendar arithmetic.
- **Invariants** (recomputed independently by `verify-archive.mjs`): `grossUsers = uniqueUsers + duplicateUsers`; `sum(daily) + unknownTime = uniqueUsers`; domain sum = purpose sum = `uniqueUsers`; each message counts at most once per signal; every quote is verbatim in that build's main-line user text and its anchor resolves to the right `data-node-id`.
- **Rules**: domain `code / math / study / career / writing / life / unknown`; purpose `explain / debug / practice / verify / make / plan / unknown`; rule version `lc-rules-1.0` in `src/insights/classify.mjs`. Code fences, quote lines, transcripts and long pasted material are removed before matching; a single `C` is not code; ties, image-only messages and bare "continue" become `unknown`. **Rule-based first pass — may be wrong.**
- **Signals**: `ask_principle`, `ask_check`, `compare_options` (thinking); `ask_practice`, `request_review`, `attempt_feedback` (learning). "Appears on multiple dates" requires at least 2 independently attributed conversations and 2 known dates with hits; otherwise it is shown as a one-off or insufficient evidence. Quotes are short contiguous slices (≤ 80 chars) and skip secret-like strings, emails, phone numbers and private keys. Counter-requests ("just the conclusion, don't explain") are listed separately.
- **Not done**: no personality judgments, psychological diagnosis, ability scores or course-progress changes; chat logs over-represent help-seeking situations.

## Support and degradation

Markdown, code, tables and KaTeX math render offline; raw HTML is escaped. Supported DIL widgets and SVG diagrams render with a zoom dialog and local state updates; unsupported online components (AsyncImage, LearningQuiz, LearningViz, Chart, MapWidgetV2, DisplayAutomation, …) degrade to static placeholders or tables and are listed in `validation.json`. Missing, remote or ambiguous attachments become placeholders. Active content (HTML/SVG attachments) is **not copied, linked or opened**. No 100% fidelity is promised.

## Privacy and safety

- The source directory is read-only; attachments are copied independently with SHA-256 verification (never hard-linked).
- V2 reads no key and makes no network call before send confirmation; after confirmation only `LOCALCHAT_API_KEY`/`LOCALCHAT_KEY_FOR` are read and `Authorization: Bearer …` is sent only to the chosen HTTPS endpoint. Errors and state never include keys, headers, full requests or raw responses; echoed keys are redacted before persistence/reporting. Redaction removes Markdown images (nested brackets/parentheses, reference-style links/definitions), attachment names, quoted/space/CJK paths, short file names and cross-line credential values; sensitive-only messages send zero requests. State schema v2 stores per-attempt reserved/actual tokens, estimated cost and outcome; resume rejects any scope/budget/pricing/timeout/model change, ledger inconsistency or mismatched state/output directory before reading the key.
- Output must be new; the archive is built and self-verified in an exclusive sibling staging directory, then atomically renamed. Failures clean up the staging directory and never touch existing data.
- Output/input equality, containment, symlinks/junctions and drive roots are rejected. Paths with Chinese characters and spaces work.
- Everything under the output directory is private. `.gitignore` excludes local outputs, real exports, `*.dat`, `insights/`, etc., but **`.gitignore` cannot protect files that were already committed** — check `git status` / `git ls-files` before pushing. Only `examples/demo-export/` (explicitly fictional) is tracked.
- Keep original screenshots, real exports, reports and keys out of Git. Only redacted screenshots approved for publication may appear in the project showcase. Keep using fictional data for tests and issue reports. See the [release checklist](docs/RELEASE_CHECKLIST.md), [privacy notes](PRIVACY.md) and [security notes](SECURITY.md).

## Disk space and removing personal output

Output size ≈ exported attachments + a few KB–tens of KB HTML per conversation + local KaTeX fonts (~0.3 MB) + search index. The 3-conversation demo is ~0.9 MB (reader) / ~0.97 MB (with insights). To remove personal output, delete the output directory you chose (e.g. `local-output/reader`); the original export is untouched. The tool writes no cache or logs outside the output directory.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `输出目录已存在` (output exists) | Choose a new `--output` path; existing directories are never overwritten |
| `未找到 conversations.json` | Point `--source` at the extracted export directory, not the ZIP or a parent folder |
| Missing shard / ambiguous sources | Complete the export or keep only one conversation source |
| Conversation/node ID conflict | Fix the duplicate export; node conflicts only block `--analysis`, reader-only still works |
| Invalid timezone | Use an IANA name such as `Asia/Shanghai` or `UTC`, not `+08:00` |
| `--ai` rejected | V1 build stays offline; use the separate `analyze-ai.mjs` command for V2 AI analysis |
| V2: HTTPS-only / ambiguous URL | Provide the full HTTPS service root (e.g. `https://host/v1`), not the full `/chat/completions`, query or credentials |
| V2: `LOCALCHAT_KEY_FOR` mismatch | Make it exactly equal to the normalized `--base-url` (including port and sub-path) and confirm again |
| V2: non-interactive / cancelled / missing key | Exit code 4 with zero requests; run `--send` in a real interactive terminal |
| V2: cost shows “费用未知” | Provide `--price-input`, `--price-output` and `--currency`; `--max-cost` requires all three |
| V2: batch `needs_reconciliation` | Billing is unknown and it is not resent automatically; resume with `--resume <state> --send` to continue remaining batches and publish a scoped partial report |
| `缺少 insights/ 目录` | `--require-analysis` was used on a reader-only archive; rebuild with `--analysis` or drop the flag |
| Blank page / missing math | Use a modern browser and keep the whole output directory together |
| `npm ci` fails | Network to the npm registry is needed once; building and reading remain offline |

## Tests and verification

```bash
npm test
npm run test:acceptance
npm run test:browser -- --reader ./local-output/reader --full ./local-output/full
```

[The V1 contract tests](test/handoff.test.mjs) run as part of `npm test`. The browser check is optional: it needs `playwright-core` and Chrome/Chromium/Edge; set `LCA_PLAYWRIGHT` to a directory containing `node_modules/playwright-core` (and optionally `LCA_CHROMIUM`). Without it the script exits with code 2 and says SKIP instead of pretending to pass. See [docs/VERIFICATION.md](docs/VERIFICATION.md) for commands, exit codes, environment versions, screenshots and untested items.

## Screenshots

### V1 offline reader and local insights

The original screenshots use fictional test data from this repository.

| Local insights report | Mobile reader |
|---|---|
| ![V1 key-free local insights report](docs/screenshots/insights-report.png) | <img src="docs/screenshots/reader-mobile.png" alt="V1 mobile reader" width="260"> |

### V2 personal analysis showcase

Six images are shown. The overview is unchanged at the owner's request. The other five charts were edited directly from the supplied SVGs, with different category names, time labels and data distributions. Their layout, colors and chart types are preserved. Charts are labeled as anonymized examples and do not represent personal statistics or correspond to the overview totals. The report layout may differ from the public version's default output.

![Personal review overview, unchanged at the owner's request](docs/showcase/v2-report-overview.png)

| Topics — anonymized example | Purposes — anonymized example |
|---|---|
| ![Topic chart with modified labels and distribution](docs/showcase/v2-domain.png) | ![Purpose chart with modified labels and distribution](docs/showcase/v2-aim.png) |

| Daily activity — anonymized example | Topics by period — anonymized example |
|---|---|
| ![Daily chart with modified time labels and frequencies](docs/showcase/v2-daily.png) | ![Heatmap with modified periods, topics and percentages](docs/showcase/v2-monthly.png) |

![Weekday and hour activity with modified data, anonymized example](docs/showcase/v2-hours.png)

The supplied assets were edited locally without a generative image model.

## Known limitations

- Only ChatGPT-style exports (`conversations.json` / shards + optional `.dat` attachments); no ZIP reading and no other platforms.
- Online components, maps, online images and some interactive charts cannot be fully restored offline.
- Classification and observations are keyword rules, not semantic understanding; long text, sarcasm, other languages and elliptical phrases often become `unknown`.
- No end-to-end encryption; archive security depends on your local disk and access controls.
- V1 has no AI analysis; V2 AI analysis is a separate optional command that needs your own compatible service and key, and has not been tested against a real service.
- V2 supports only non-streaming Chat Completions with the specified JSON schema; token and cost figures are local estimates, not bill caps; model output can be wrong and is labelled as AI interpretation with limits and counter-evidence scope.
- Redaction is rule-based and cannot guarantee anonymity.

## License

Original code and docs are released under the [MIT License](LICENSE) (copyright holder currently recorded as `LocalChatArchive contributors`; the repository owner may confirm or adjust before publishing). Third-party components keep their own licenses — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and `第三方许可.txt` in each generated archive.
