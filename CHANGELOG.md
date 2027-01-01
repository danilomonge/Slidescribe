# Changelog

All notable changes to this project are documented here.
Format loosely follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

---

## [Unreleased]

### Changed
- New visual identity: lecture notes in ballpoint on graph paper, with one textbook serif, one
  handwriting, red only for what needs attention and a single highlighter.
- Upload, key, language, model and Generate fit in the first screen. The layout follows the run
  (empty, loaded, running, paused, stopped, done) and hides what does not apply.
- Fonts are served from the repository. The Content Security Policy no longer allows Google Fonts.
- The finished document reads at full width on the page, each slide next to its explanation.
- One paper plane crosses the result when a run ends, instead of thirteen in the background.
- Headings in the Word and PDF files use the same pen blue as the page.

### Added
- Pen marks on the thumbnails for each page: in progress, waiting, explained, cut short, declined
  and failed.
- A worked example: scrolling annotates one slide and turns the notes into the finished page.
- A PDF can be dropped anywhere on the page.
- When a run stops, unfinished pages say they are waiting to resume.

### Fixed
- Two PDFs dropped one right after the other no longer get mixed up: the newer one is shown, and
  an older one that finishes opening late is let go without an error.
- The PDF chosen last is shown even when an earlier, larger file is still being read from disk.
  Before, the earlier file could win because the order depended on which read finished first.
- A PDF that cannot be read from disk (moved, deleted or changed after it was chosen) now shows an
  error and can be picked again. Before, nothing happened. An older file that fails to read after a
  newer one was chosen shows no error over it.
- The end-to-end test loads two PDFs one right after the other and checks that the second one's
  pages and thumbnails are on screen with no error. CI runs the tests on Node 24.
- The end-to-end test waits up to 30 s for Chrome to start, and says how long it waited when it
  cannot connect.
- Start over and loading another PDF now let go of the previous document (its pages, fonts and
  worker thread) once nothing is drawing from it, instead of keeping it in memory.
- A thumbnail that cannot be drawn shows the failed mark instead of staying blank.
- When a network or an ad blocker refuses the PDF reader, the page starts anyway and says so.
  Before, no button worked and nothing explained why. The Word and PDF downloads do the same.
- An answer that breaks off, times out or is not valid JSON after the API has replied is now
  retried like any other temporary error, instead of stopping the whole run.
- Loading another PDF while explained pages are saved now asks first, because it discards them.
- A page that PDF.js cannot draw is marked as failed and the other pages go on, instead of
  stopping the run again every time it is resumed. The documents show its note without an image.
- Two quick clicks in the page viewer no longer leave the wrong page drawn: an older render is
  cancelled or dropped.
- The live cost uses the price of the model that answered, which can differ from the chosen one
  after a server-side fallback, when that model is in the price list.
- A page the viewer cannot draw from the PDF, or an image it cannot show, now says so in the
  viewer instead of leaving an empty frame.
- Redrawing the thumbnails (after leaving a page out, undoing or starting over) cancels the
  thumbnails still being drawn, so no work goes into a grid that is no longer on the page.

---

## [2.0.0] - 2026-11-10

### Changed
- Models updated to Claude Haiku 5.5, Sonnet 5.5 (now the default) and Opus 5.5, on API
  version `2026-10-21` with medium effort. Haiku 5.5 and Sonnet 5.5 cost less than the
  models they replace.
- Answers are read from every text block, so responses that start with a thinking block are
  handled correctly, and `max_tokens` is 16,000 so thinking cannot cut an explanation short.
- Three pages are explained in parallel.
- Retries are limited to six attempts per page with exponential backoff that honours
  `retry-after`; after that the run pauses instead of retrying forever. Only API and network
  errors are retried, and every request times out after five minutes.
- Pause and cancel take effect immediately, also while waiting to retry.
- Pages keep their original numbers everywhere (thumbnails, range, exports).
- Progress is stored per page in IndexedDB instead of rewriting the whole run after every
  step; runs saved by version 1 are migrated.
- The default instructions are in English and neutral; the language is a separate setting.
- Word export: one Heading 1 per page, real bullet and numbered lists, tables, and images
  that keep their aspect ratio (they were stretched to 4:3 before).
- PDF export: embedded DejaVu Serif with bold and italic, so Greek letters, arrows and math
  symbols render, plus page numbers. Characters the font lacks are replaced, never garbled.
- Thumbnails follow the page shape and render when they scroll into view.
- Emoji replaced with line icons; higher text contrast; visible keyboard focus.

### Added
- Explanation language setting with eleven languages.
- Cost estimate before a run and the live cost during it.
- Refused pages and explanations cut short at the length limit are marked in the document.
- Server-side fallback for Sonnet and Opus when a request is declined by safety filters.
- Downloads of the pages finished so far after pausing or cancelling.
- Settings (instructions, language, model, quality) remembered on the device.
- Content Security Policy, Subresource Integrity for CDN scripts, and PDF.js with script
  evaluation disabled (CVE-2024-4367).
- Reduced motion support and a cheaper background animation.
- Unit tests, a headless Chrome end-to-end test with a scripted API, and CI.

### Fixed
- A response without a text block could make a page retry forever, billing every attempt.
- An error thrown in one parallel task no longer leaves other requests running.
- Status messages no longer render API text as HTML.

---

## [1.1.0] - 2026-04-13

### Added
- Resilient processing: failed pages retry automatically with exponential backoff (capped at 60 s) instead of being skipped. Permanent API errors (invalid key, billing, model not found) stop immediately without retrying.
- PDF export: download the explained document as a `.pdf` in addition to `.docx`.
- Session persistence: run state is saved to IndexedDB; reloading the page mid-run preserves progress and allows resuming from the last completed page.
- Paper-plane logo in the top-left navbar, replacing the previous diamond glyph.

### Changed
- Cancel button is disabled immediately after cancelling and only re-enables when a new generation is started.
- Cancelled-run status message updated to be clearer.
- `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, and a PR template added to the repository.
- `.gitignore` expanded to cover editor directories, `output/`, and `.env` files.
- `LICENSE` updated with author name and correct year range.

---

## [1.0.0] - 2026-04-12

### Added
- PDF upload via drag-and-drop or file picker.
- Per-page rendering with PDF.js at configurable DPI scale (1.5×, 2×, 2.5×).
- Claude API integration (Haiku 4.5 and Sonnet 4.6) with customisable explanation prompt.
- `.docx` export with slide image + explanation per page using docx.js.
- Page-range selector (from / to) with "All" reset.
- Pause / Resume mid-run.
- Cancel with immediate abort of the in-flight Claude request.
- Undo / Redo for prompt and page-range fields.
- Page thumbnail grid with full-size preview modal.
- Animated paper-plane background.
- API key stored in `sessionStorage` only (never persisted to disk or sent to any server other than `api.anthropic.com`).
- GitHub Pages deployment with `.nojekyll`.
