# Changelog

## 0.5.0 — 2026-12-06

- Guide first-time Google Cloud setup and import Desktop OAuth credentials from the downloaded JSON file.
- Update the map workspace and address search, with local Google pin caching and improved map controls.
- Refine Archive Search, contact navigation, loading states, photo browsing and exports, and account status.
- Refresh the app icon, desktop controls, and light and dark styling.
- Base scheduled capture intervals on the last successful Google check, including checks that found no changes.
- Scope the Windows logon trigger to the signed-in user so schedule registration can work without elevation.
- Write portable backups with a standalone SQLite database so restore does not depend on journal sidecar files.

## 0.4.2 — 2026-11-27

### Improved

- Preview up to four portraits at a shared map pin, open individual contacts, or view the full group in the sidebar.
- Replay individual address moves on the map and show the completed trail immediately when reduced motion is enabled.

### Fixed

- Keep the map in place while filter chips and Location changes expand, and keep Location, History, and Notes accessible in the scrollable contact pane.
- Correct clipping and selection rings on portrait markers, and prevent outgoing Google Maps clusters from overlapping their replacements.

## 0.4.1 — 2026-11-14

### Improved

- Preview and reposition manually placed map pins before confirming, with cancellation and retry after a failed save.
- Show address movements during snapshot playback, keep existing pins visible while loading, and stop playback when a snapshot fails to load.
- Refine map controls, shared-address groups, Google Maps clusters, and provider labels; follow the app theme for map appearance.

### Fixed

- Detect address label changes and repeated-address additions or removals correctly in contact comparisons.
- Keep map playback controls and the footer visible at the default desktop window size.

### Verification

- Extend map workspace checks and add dedicated pin-placement, timeline, and cluster regression coverage.

## 0.4.0 — 2026-11-10

### Added

- Search-bar field filters and a dedicated Archive Search page for current contacts and archived history.
- Search by account, snapshot, capture dates, fields, labels, missing values, and before/after change values, with all/any rule matching.
- Highlighted matches, historical contact photos, readable change comparisons, and a separate archived-data viewer.
- Load more search results while preserving the selected contact and scroll position.
- Backup progress, completion feedback, and an action to open the completed backup folder.

### Improved

- Restore contact-list search and scroll position when returning from a contact.
- Keep navigation shortcuts within the active dialog, including Settings.
- Show actual email and label changes in revision history.
- Hide redundant previews of the currently displayed contact revision.
- Allow interaction with the rest of the app while the snapshot picker is open.

### Included from 0.3.8

- Fix titlebar hover stalls and improve menu responsiveness.
- Remove the duplicate GitHub button from the toolbar; the link remains in Settings.
