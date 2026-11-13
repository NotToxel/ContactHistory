# Contact History

## Purpose

Contact History is a Windows-first, offline-first desktop utility for preserving
and inspecting Google Contacts history. It keeps point-in-time snapshots in a
local archive so users can find earlier contact details, inspect field changes,
and recover information through exports.

## Core workflows

- Connect Google accounts with read-only authorization and capture their contacts.
- Browse contacts at a selected snapshot, search, filter labels, and customize
  contact table columns.
- Compare captures and inspect changes to contact fields and photos.
- Search local archived contacts and individual change events across accounts,
  capture dates, and field conditions; inspect results without changing the main
  selected snapshot.
- Export snapshots as CSV or vCard, export photos, and back up or restore portable
  `.contacthistory` archives.
- Schedule background captures through the headless CLI and Windows Task Scheduler.

## Durable constraints

- Google access uses `contacts.readonly`; the application does not create, edit,
  or delete contacts in Google.
- Archive databases and preserved photo bytes are stored locally, with a separate
  SQLite database per account. Archived browsing, search, comparisons, and exports
  work offline.
- The application sends no telemetry or contact records to developer endpoints.
- Contact photos retain their original bytes and are deduplicated using SHA-256.
- The desktop interface supports light and dark themes, including system theme
  preferences, and uses bundled typography for offline use.

## Implementation context

The application uses Tauri 2, Svelte 5, and Rust. Development and verification
commands use Bun. Windows 10/11 and WebView2 are the documented desktop requirements.

This document records existing product facts from `README.md` and the implemented
Archive Search workflow documented in `docs/ARCHIVE_SEARCH.md`. Visual guidance
remains in `DESIGN.md`; this document does not establish a new visual identity or
product roadmap.
