# Archive Search

The filter button at the end of the main search bar opens quick filters. A quick
search can target the selected snapshot, latest snapshot, or the full local
archive. Advanced options open the same Archive Search workspace as the sidebar.

The workspace supports contacts and individual contact-change events, one or all
local accounts, capture-date ranges, and up to 12 field rules with all/any matching.
Conditions include contains, exact, prefix, suffix, exclusions, and presence or
absence. Custom-field rules optionally target a named key. Text ignores case;
phone rules ignore punctuation. Quick contact suggestions retain their existing
typo-tolerant matching. Capture-date filters refer to recorded UTC dates.

Contact results are deduplicated by account and contact identity and show the
newest matching capture within the requested scope. All conditions match within
one snapshot; historical label names are resolved at that snapshot. Deleted
contacts remain discoverable through history. Change rules can target before,
after, or either side of one revision, with change-type and changed-field filters.
Group-only label renames are discoverable through historical contact searches;
change searches enumerate contact revisions.

Results are ordered by account email, then newest matching capture. The initial
search loads up to 50 records. **Load more results** appends the next batch of up
to 50 using the submitted query, retaining loaded results and the selected preview.
Previews are independent of the main selected snapshot. Query and results persist
while navigating within the application. Editing filters shows a reminder to
search again; explicit search submits a new query and clears the old selection.

SQLite reads and matching run on a blocking worker, with cancellation flags wired
to SQLite's progress handler as well as row processing. A request identifier keeps
cancelled or superseded responses from updating the interface. Searches never
contact Google or modify the archive. Field-only contact queries group unchanged
revisions to avoid evaluating every repeated observation; label/text searches
retain per-snapshot label context.

The surface extends DESIGN.md's existing Inter typography, semantic Google
Contacts palette, Material Symbols and immediate interaction feedback. Filters
collapse after a successful search, leaving a scope summary and edit action.
Results highlight matches and show snapshot provenance, historical photo
thumbnails when available, and an initial fallback. The preview uses the same
archived thumbnail and presents readable contact fields or before/after field
comparisons for changes. It sits beside the list when workspace width permits and
moves above it in narrow workspaces. The list and preview share the page scroll;
the preview has no nested scrolling region. **Back to results** closes the preview
and returns focus to the originating result when it is available.

**View archived data** opens a separate dialog for the stored contact payload.
Change results provide before/after controls, disabling an unavailable side.
The dialog has its own scroll region and closes with its close button, Escape,
or a click outside it.

Validation: `bun test`, `bun run test:rust`, `bun run build`. The isolated native
checks in `scripts/performance.ts` run with `PERF_NATIVE=1`, `PERF_BACKUP=1` and
`PERF_ARCHIVE_SEARCH=1`; they require a built debug executable and the development
server. `PERF_SCREENSHOT=1` records form, results/preview, and quick-filter states
under `.smoke/`. All native fixtures use temporary archive and WebView2 directories.
