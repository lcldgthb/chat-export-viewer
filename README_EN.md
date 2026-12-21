# LocalChatArchive

Turn an extracted ChatGPT export into a **searchable offline archive**. Open `index.html` to jump from a keyword to the original conversation and read code, formulas, images and branches. Missing resources are marked in place.

By default, you get the reader only. Add `--analysis` for a local report on your questions and learning habits, with links back to the messages behind each observation. **Both modes work without an API key.**

> **Unofficial project.** Not affiliated with, sponsored by, or endorsed by OpenAI. "ChatGPT" is used only to describe the export format this tool reads.

[中文 README](README.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Changelog](CHANGELOG.md) · [Verification record](docs/VERIFICATION.md)

**First run on Windows** — Extract the export and install Node.js as described below. Double-click `start-windows.cmd`, select the extracted folder and a new output directory, then press Enter at the analysis prompt.

## Two ways to use V1

| Mode | How to enable | API key? | Output |
|---|---|---|---|
| **Default: restore chats only** | Just build, or press Enter in the launcher | Not needed; no network | `index.html`, `pages/`, `assets/`, `vendor/`, `catalog.js`, `search-text.js`, `validation.json`, `第三方许可.txt` |
| **Optional: five local insights** | Add `--analysis` to the build, or answer `y` to question 3 in the launcher | Not needed; no network | Adds `insights/index.html`, `report.md`, `summary.json`, `daily.csv`, `labels.csv` |

- **Reader**: conversation list, full-text search with jump + highlight, table of contents, main line and folded branches, Markdown, syntax highlighting, KaTeX math, tables, images, attachments, citation chips, SVG diagrams and supported local interactive widgets. Missing resources are shown as placeholders.
- **Five local analyses** (all deterministic local rules; **no model, no API key, no network**):
  1. Chat frequency: main-line user messages by day / week / month / hour / weekday, zero-filled, active days, longest streak, two means.
  2. Two-axis classification: every independent user message gets one domain and one purpose, with rule IDs and unknown rate.
  3. Thinking-style signals: asking for principles, asking for verification/counterexamples, comparing options.
  4. Learning-habit signals: requesting practice, requesting review, describing an attempt and asking for feedback.
  5. Personal report: offline HTML + Obsidian-friendly Markdown + JSON + CSV, with numbers, short verbatim quotes, clickable back-links, limits and verifiable suggestions.
- **[V2 roadmap (Chinese)](docs/V2_HANDOFF.md)** — A separate AI command is planned for user-configured OpenAI-compatible endpoints, models and API keys. Users will preview selected content locally and confirm each transfer. This command is not available yet. `--analysis` stays offline.

## Requirements

- **Node.js 20+** (required by `marked` 18 and `highlight.js` 11).
- Tested: Windows 11 (10.0.26200), Node.js 22.23.4, npm 10.9.9; browser checks with Chrome 159 headless via Playwright-core 1.66.1.
- Independent acceptance also passed on Windows with Node.js 24.15.0; see the [fix verification record](docs/ACCEPTANCE-FIXES-2026-12-21.md). Linux/macOS start scripts have not been tested on real Linux/macOS hosts. Support for other environments depends on actual verification.
- Installing dependencies needs network once (`npm ci`); building and reading archives work fully offline.

Content verification reconstructs expected pages from the original export with the current renderer, without writing files. It compares complete pages while allowing LF/CRLF differences, preserving checks on code, operators, task state, links and added text. Use compatible tool versions, dependencies, templates and the original export. This checks this tool's output and cannot recover content missing from the export. Run `npm run test:acceptance` for the independent acceptance cases.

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

## Input format

`--source` must be an **extracted** export directory (ZIP is not read directly):

1. With `export_manifest.json`, shards listed in `logical_files["conversations.json"].files` are read in order; if absent, `export_files[].path` entries matching `conversations*.json` are used. Missing/invalid listed shards fail explicitly.
2. Without a usable manifest, top-level `conversations.json` or all `conversations-*.json` shards are read. Having both is rejected as ambiguous.
3. UTF-8 BOM, `id` and `conversation_id` are supported. Identical duplicate conversations are processed once; conflicting duplicate conversation IDs and corrupt JSON fail with a clear error that never echoes chat text.
4. Attachments (optional): top-level regular `*.dat` files matched through `conversation_asset_file_names.json`, `library_files.json`, IDs and file signatures. Missing metadata files are allowed (plain-text export). `sandbox:` references become local links only on a unique trusted match; otherwise an in-place placeholder is shown. Symlinks and path traversal are rejected.

## Output layout

```text
<output>/
  index.html                 offline reader entry; report link only when insights were generated
  pages/<page>.html          one page per conversation; anchors m0,m1,… (main) and b0,b1,… (branches)
  assets/  vendor/           local scripts, styles, media, KaTeX fonts and marked
  catalog.js  search-text.js conversation index and searchable text (private data)
  validation.json            counts, missing resources, degradations, errors
  第三方许可.txt              full third-party license texts shipped with the archive
  insights/                  only with --analysis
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
| `--ai` rejected | V1 has no AI features; everything is offline |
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

<!-- showcase: Add only real, redacted screenshots approved for publication, with descriptive captions. -->

## Known limitations

- Only ChatGPT-style exports (`conversations.json` / shards + optional `.dat` attachments); no ZIP reading and no other platforms.
- Online components, maps, online images and some interactive charts cannot be fully restored offline.
- Classification and observations are keyword rules, not semantic understanding; long text, sarcasm, other languages and elliptical phrases often become `unknown`.
- No end-to-end encryption; archive security depends on your local disk and access controls.
- V1 has no AI analysis.

## License

Original code and docs are released under the [MIT License](LICENSE) (copyright holder currently recorded as `LocalChatArchive contributors`; the repository owner may confirm or adjust before publishing). Third-party components keep their own licenses — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and `第三方许可.txt` in each generated archive.
