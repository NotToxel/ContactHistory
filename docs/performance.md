# Responsiveness checks — 9 November 2026

The changes in this pass address measured rendering, search, sorting, history-query,
and resize-event costs. They preserve archived contact payloads and history.

## Measured improvements

Production frontend, 10,000 synthetic contacts and 10,000 comparison revisions:

- Open Changes: **7,454 ms → 33 ms**.
- First search: **492 ms → 53 ms**.
- Subsequent search: **373 ms → 24 ms**.
- Sort: **124 ms → 23 ms**.
- Open the initially loaded changelog: **1,433 ms → 42 ms**.
- Comparison cards mounted: **10,000 → 50**. All entries remain accessible through paging.

At 50,000 contacts, opening Changes fell from 8,161 ms to 65 ms, and sorting from
392 ms to 51 ms. Scrolling to the middle and bottom took 39 ms and 33 ms, with
26 contact rows mounted at the bottom. First search still took 308 ms; later
searches took 105 ms and a broad query took 151 ms.

These are individual local samples, not statistical guarantees. Frontend timings
measure a scripted action through two animation frames in headless Chromium at
1440 × 1000. Archive responses are simulated, so these numbers isolate frontend
work and exclude database time, IPC serialization, and native input delivery.
They are not INP measurements. Startup samples include synthetic data generation
and are affected by browser/font cache warming across the three scenarios.

The actual Rust/SQLite benchmark builds five snapshots at each scale. In its
debug build, with 50,000 contacts and 250,000 revisions:

- Read 2,000 recent changelog entries: **3,086 ms → 67 ms**.
- Read 2,000 older entries at offset 200,000: **6,240 ms → 323 ms**.
- Snapshot contact retrieval: 908 ms after the change.
- Serialize the full contact response: 905 ms for 16.1 MB of JSON.
- Compare two snapshots when every contact changed: 1,713 ms.
- Retrieve one contact's five-revision history: 4 ms.

The history index reduced reads without a material change in fixture publication
time: approximately 41 seconds to publish all five 50,000-contact snapshots both
before and after. Release-build backend timings have not been measured.

## What changed

- Large, replace-only archive collections use Svelte raw state rather than deeply
  reactive proxies. Keep those contact/revision objects immutable.
- Contact sorting extracts a key once per contact instead of during every comparison.
- Search prepares contact text once per immutable snapshot, skips phone-number
  formatting, and invalidates label text when the label map changes. Suggestion
  ranking keeps only the best ten matches, with numeric ordering and stable ties.
- Change searches reuse searchable text instead of serializing every revision on
  every keystroke.
- Comparison and changelog views mount at most 50 change cards per page. Filters
  apply to the full loaded collection before paging; counts remain available.
- Older changelog entries can now be loaded beyond the previous silent 2,000-entry
  limit. The view explains when search and totals cover only loaded revisions.
  Failed or stale requests do not overwrite another account's history.
- Sidebar and column pointer bursts update once per animation frame and flush the
  final width on release. Native resize notifications coalesce for 50 ms before
  querying maximize state; pending work is canceled on teardown.
- `contact_revisions_capture_order(first_capture,id)` lets SQLite read history in
  display order. Opening an existing v1 archive installs the index automatically;
  no contact data or schema-version conversion is required.

## Coverage and repeatable checks

- `bun run test`: 76 passing frontend/helper tests, including bounded paging,
  suggestion ordering, cache invalidation, concurrent/stale history requests,
  final drag position, and native resize bursts.
- `bun run test:rust`: 27 passing backend tests; the opt-in benchmark is skipped.
  Existing-archive index installation and query-plan usage are covered.
- `bun run build`: succeeds with zero Svelte errors or warnings. Vite still reports
  its existing main-bundle size warning (approximately 509 KB uncompressed).
- `bun run perf`: builds and measures 1,000, 10,000, and 50,000 synthetic contacts
  with up to 10,000 comparison revisions. Covers sorting, narrow/broad searches,
  contact opening, Changes, expansion, paging, change search, changelog loading,
  older history, sidebar/column resizing, middle/end scrolling, settings, and menu
  toggling. Throws on browser errors and failed interaction expectations.
- Set `PERF_ASSERT=1` to also enforce mounted-row/card limits. Set
  `PERF_MAX_ACTION_MS` to impose a local action-time budget, and `PERF_SIZES` to
  choose comma-separated contact counts. `PERF_OUTPUT` selects the JSON report;
  its default is `.smoke/performance.json`. `PERF_SCREENSHOT=1` saves screenshots.

The performance benchmark, history smoke checks, and screenshot generator discover
Edge or Chrome from the Windows installation directories and PATH. Set
`BROWSER_EXECUTABLE` for a custom Chromium installation. Native performance runs
accept `PERF_NATIVE_EXECUTABLE` for a custom build location. The screenshot
generator accepts `SCREENSHOTS_DIR` to save images outside the repository.
- `bun run perf:rust`: runs the opt-in temporary-archive scalability benchmark.
  It never reads the user's APPDATA archive.

The updated Tauri development build was also exercised with the existing local
archive: title-bar dragging, repeated movement, maximize, and restore worked.
During that short manual session, a renderer animation-frame probe observed 6,214
intervals: median 5.6 ms, p95 5.7 ms, maximum 50 ms, with none above 50 ms. This
checks renderer frame pacing on this high-refresh desktop; it does not measure
Windows compositor latency or establish large-archive native drag performance.
The installed release was not replaced.

## Remaining scale limits

- First search at 50,000 contacts can still occupy the main thread for roughly
  300 ms. A worker or an asynchronously prepared search index is the next step if
  this archive size is common.
- Snapshot contacts and avatar maps are still fetched in full. Large native
  responses and IPC/memory costs remain even though contact rendering is windowed.
  Backend contact paging, lazy avatar retrieval, and worker-based search should be
  designed together to retain global search, selection, and export behavior.
- Older changelog paging uses OFFSET. The index improves it considerably, but
  keyset paging and database-wide search/totals would scale better as history
  grows. Search currently covers the explicitly loaded history.
- Large photo-heavy archives, prolonged memory growth, slow/network-dependent
  captures, and release-build performance across different GPUs/monitors still
  need dedicated runs. These checks do not claim coverage of every app action.

Raw frontend measurements from this pass are in the ignored local files
`.smoke/performance-before.json` and `.smoke/performance-after.json`.
