# Contact History: feature exploration

Research date: 11 November 2026. Proposal only; no application behavior changed.

## Product direction

Make Contact History a personal time machine that explains changes and helps recover exactly what matters. Its advantage is accumulated local evidence: revisions, raw observations, photos, labels, and capture runs. Features that connect these together offer more value than another generic contact manager.

These are product hypotheses, not validated user demand or claims of market uniqueness. Effort labels are relative engineering judgments: small means mostly composing existing capabilities; medium adds a bounded backend feature and interface; large introduces substantial identity, security, or import semantics. They are not delivery estimates.

## What already exists

Reviewed PRODUCT.md, CHANGELOG.md, docs/ARCHIVE_SEARCH.md, frontend IPC and search types, SQLite schema, and capture, history, storage, import, and backup code. The working tree includes substantial ongoing work; this exploration treats that code as the current baseline and leaves it untouched.

Already covered: snapshot browsing and comparisons; per-contact revisions and historical previews; cross-account archive search with before/after rules; deleted-contact discovery; original photo storage and exports; CSV import; CSV/vCard exports; portable backups and restore; background capture scheduling; printing; missing-field filters. Simply proposing these again would add little.

Adjacent products emphasize relationship maintenance: [Dex](https://getdex.com/docs/dex-core) advertises reminders and maps, while [Monica](https://www.monicahq.com/en/features/) presents notes, calls, relationships, reminders, and gifts. My inference: Contact History has a clearer identity if it concentrates on understanding and recovering historical information before expanding into a personal CRM.

## 1. Recovery basket — strongest practical next feature

**Moment:** “I need Alex’s old work number, but I want to keep their current address.”

Add a basket to historical field comparisons. Choose individual old values, keep current values elsewhere, and preview a composed contact. Start with one contact; then allow a selected set. Export a complete vCard and a readable recovery checklist, with provenance for each recovered value.

This turns revision inspection into an actionable outcome. It extends existing exports by composing values from different revisions rather than exporting a single point in time.

**First slice:** one contact, emails/phones/addresses, explicit replace-versus-add controls, preview, export, and clear differentiation between the archived record and the composed result. Any local draft stays outside immutable observations.

**Boundary:** exporting does not apply a Google update. Import behavior can create duplicates or behave differently across destination apps; describe the export as a recovery file, provide manual instructions, and validate supported round trips before promising restoration. Label changes and custom fields need separate compatibility decisions.

**Build fit:** existing `computeContactDiff`, historical contact retrieval, and export helpers. Medium effort. Validation: recovering one number preserves the current address and leaves archived payloads unchanged.

## 2. Change detective — strongest distinctive feature

**Moment:** “Why did my address book suddenly look different?”

Group changes into an incident: many phone numbers lost together, a label emptied, addresses replaced with blank values, or a burst of additions resembling records that disappeared. Give an evidence summary and direct links to the affected fields, a preceding snapshot, and recovery actions.

Use deterministic patterns first. A summary such as “Several contacts lost all phone numbers between these two captures” is more useful than a stream of unrelated diffs. It needs no language model.

**First slice:** deletion bursts and complete phone/email loss, with both an absolute minimum and a percentage threshold. Make thresholds adjustable; do not turn initial imports or routine formatting changes into incidents. Recompute from the two selected snapshots for a first version; persist incremental summaries only when warranted.

**Boundary:** a pattern is evidence, not proof that a particular phone or sync app caused it. Show the interval between successful observations, not an invented exact event time. Capture source coverage changes must be distinguished from actual data loss. Preserve the capture even when it looks suspicious.

**Build fit:** change comparisons, semantic revisions, capture counts, and group history. Medium effort. Validation: a synthetic bulk loss produces one inspectable incident; expected imports and phone formatting do not.

## 3. Person continuity — most ambitious archive-native idea

**Moment:** “Why does this person’s history stop when I recreated their contact?”

Show a combined timeline across renamed, recreated, or linked records without rewriting their original identities. Use explicit provider evidence first; offer explainable suggestions for other cases. A user can link or unlink records locally.

**First slice:** same-account continuity based on available previous-ID metadata. Next, suggest a recreated record when strong identifiers overlap. Cross-account linking comes later and requires explicit user confirmation.

**Boundary:** shared family numbers, recycled phone numbers, and shared mailboxes make matching by one value unsafe. Names alone must never establish identity. Keep uncertain matches separate and reversible; avoid transitive auto-linking through weak matches. Provider-linked resources are useful evidence, not automatically equivalent to a person identity chosen by the user.

**Build fit:** current identities and history queries use `resource_name`. Add an alias/link layer with evidence and user decisions, then aggregate for display. Google documents former resource names in incremental responses; retain that metadata before building suggestions. Large effort. Validation: provider-ID continuity joins the view while same-name strangers remain separate.

## 4. Field archaeology — smallest feature with real delight

**Moment:** “What numbers has this person had, and when did each disappear?”

Click a field to see every distinct historical value, its first/last observation, captured replacements, and where it can still be found. An “Only in history” switch exposes values absent from the current record. Copy one value or send it to the recovery basket.

This is a value-centered view across revisions, rather than another chronological list of contact edits. A tiny phone or email history can tell a surprisingly rich story.

**First slice:** phone/email values for one contact, grouped by normalized value while preserving original text; show gaps when a value disappears and returns. Extend to addresses, job titles, and custom fields later.

**Boundary:** first observed is not first created. A value can change and change back between captures without being observed. Represent uncertain phone normalization explicitly when country context is missing.

**Build fit:** existing contact-history API and phone handling. Small-to-medium effort. Validation: A → B → A produces two observed spans for A, not a falsely continuous lifespan.

## 5. Photo time machine — best playful first feature

**Moment:** “Show me the photos I’ve had for this person over the years.”

A chronological filmstrip with a scrubber, side-by-side comparison, and original download. Optionally generate a local slideshow, then a broader opt-in yearbook containing selected contacts at a chosen snapshot.

**First slice:** one contact, distinct archived image hashes, recorded dates, and links back to snapshots. Existing photo galleries are a foundation; the new value is navigation across historical photo versions.

**Boundary:** deduplicate by stored image bytes, not remote URL. Generated avatars, failed downloads, and missing images need distinct states. Captured photo date is not the date it was taken. No face recognition is needed.

**Build fit:** original media hashes, observation-media mappings, and existing photo components. Medium effort. Validation: URL churn with identical bytes does not duplicate a photo; unavailable historical images do not silently use today's photo.

## 6. Saved investigations and watchlists — useful recurring value

**Moment:** “Tell me if anyone in Family loses their phone number.”

Save Archive Search queries as named investigations. Explicitly enable a watch to evaluate changes after a successful capture. Offer an in-app inbox and optional generic Windows notifications. Include a “what changed since last reviewed” view and acknowledgment.

**First slice:** saved queries, followed by event-based watches for deletion and field disappearance. Distinguish “matches this condition now” from “newly entered this condition.” Seed the initial baseline without notifying about every existing match.

**Boundary:** scheduling captures is already supported; this adds evaluation and notification delivery. Watches run only when the capture process runs, so never promise instant alerts. The headless path must participate; evaluating only in the visible UI would miss background captures. Suppress duplicate notifications on no-change checks. Keep sensitive values out of lock-screen notifications by default.

**Build fit:** serializable `ArchiveSearchQuery`, capture completion, and local persistence. Small for saved searches; medium for robust watches. Validation: repeating the same capture does not generate a second alert; background captures create a reviewable event.

## 7. Protection dashboard and restore rehearsal — trust made visible

**Moment:** “Am I actually protected if something goes wrong?”

Show last attempted capture, last successful check, last changed snapshot, photo completeness, last backup, and last independently verified restore. A rehearsal opens a backup in an isolated temporary location, checks database structure and media hashes, and verifies representative historical reads.

**First slice:** truthful timestamps and status explanations, then a read-only backup check. Add isolated restore rehearsal after accounting for cleanup and disk space.

**Why this matters here:** capture code deliberately skips creating a new snapshot when content is unchanged. An old snapshot timestamp therefore does not imply an old successful check. `Store::verify` checks account identity; backup code also hashes copied files. Neither should be presented as proof that a full restore rehearsal has already happened.

**Boundary:** a local backup on the same disk does not protect against disk loss. Describe exactly what the check covered. Offer a user-selected backup location rather than quietly adding a cloud service.

**Build fit:** `capture_runs`, snapshot metadata, media status, and backup manifest validation. Medium effort. Validation: a no-change success appears as fresh protection; a corrupt photo and a broken database produce distinct failures.

## 8. Archive postcards — fun without pretending to know relationships

**Moment:** “What did my address book look like this time last year?”

An opt-in retrospective with archived photos, newly observed contacts, changed organizations, and label changes. Let the user choose people, fields, and dates before producing a local printable page.

**First slice:** compare two user-selected periods and render a curated preview using existing print support. Later add “on this date” browsing and a yearbook cover.

**Boundary:** say “first captured,” not “friendship began”; a job-field change does not establish a life event. Deleted contacts may be sensitive, so exclude them from automatic resurfacing unless requested. Require enough historical coverage; do not fabricate a year of history from one snapshot.

**Build fit:** comparisons, historical photos, printing. Medium effort. Validation: every statement links to a captured revision, and unselected fields stay out of the export.

## 9. Number and email provenance — practical detective work

**Moment:** “Who used to have this number?”

An exact-value lookup shows which archived records contained a phone/email and during which observed spans. Explain concurrent sharing separately from sequential appearances. Provide a timeline of evidence without assigning ownership.

**First slice:** explicit lookup submitted by the user; no clipboard monitoring. Search across chosen local accounts and jump to each original snapshot. This extends existing history search with value spans and cross-record context.

**Boundary:** do not imply that a present caller is the historical contact. Numbers can be recycled; offices and households share them. Use indexed normalized values if archive scans prove too slow; avoid a premature global index containing every field.

**Build fit:** archive search, phone normalization, identity layer later. Medium effort. Validation: simultaneously shared identifiers are clearly different from identifiers seen in succession.

## 10. Import sandbox and portability preview — useful before a migration

**Moment:** “What would I lose if I moved these contacts elsewhere?”

Drop a CSV or vCard into a sandbox, compare it against a selected archived snapshot, and preview additions, missing fields, probable duplicates, and photo/label compatibility. Export a report before committing an import to a local archive.

**First slice:** non-mutating preview for the existing CSV parser. Later add a robust vCard reader and explicit format profiles. Offer offline comparison of a re-exported destination file to reveal round-trip losses.

**Boundary:** a local file cannot establish how every provider will import it. Limit compatibility claims to tested formats and compare actual round trips when possible. Imported files need their own provenance and should not silently become authoritative observations of a connected Google account.

**Build fit:** existing CSV parser, diff logic, export formats; additional source isolation required. Medium for CSV preview, large for multi-format/provider support. Validation: preview never mutates history, and omissions are distinguished from confirmed deletions.

## 11. Local archive annotations — a small feature that explains years later

**Moment:** “That huge change was when I switched phones.”

Pin a note to a snapshot, incident, or contact revision. Bookmark a known-good checkpoint, record the user's explanation, and filter the timeline by those markers. Useful annotations could later appear in archive postcards.

**First slice:** snapshot title, note, and pin, stored separately from captured evidence. Include them in portable backups through a deliberate format/migration decision.

**Boundary:** clearly label user notes and user-entered event dates. They are explanations supplied by the user, not facts established by Google. Deleting a snapshot needs an explicit policy for associated annotations.

**Build fit:** a small local annotation model and existing snapshot navigation. Small-to-medium effort. Validation: annotation edits do not create contact revisions or change historical payloads.

## 12. Encrypted travel vault — valuable infrastructure, later

**Moment:** “I want to keep a backup on removable storage without exposing the address book.”

A password-encrypted portable archive, with a complete preview of what is included and a verified reopening step. Preserve the existing unencrypted format for users who prefer it.

**First slice:** encrypted backup container and offline restore, using a maintained authenticated-encryption format/library after a dedicated design review. Do not invent cryptography. Encrypt filenames/manifest as well as content where the chosen format supports it.

**Boundary:** this is backup encryption, not automatic encryption of the live database or protection from malware on an unlocked machine. Password loss requires an explicit recovery policy. Large effort due to format versioning, temporary files, interruption handling, and recovery ergonomics.

**Validation:** incorrect passwords, truncated files, and modified ciphertext fail safely without replacing existing accounts; archive contents are not left in persistent temporary files.

## Suggested sequence

1. **Fast practical value:** field archaeology, saved investigations, and archive annotations. They reuse existing data and reveal how people want to work with history.
2. **Signature release:** change detective plus a one-contact recovery basket. Together these form a clear story: understand the incident, recover selected information.
3. **Delight alongside utility:** photo time machine. Ship it earlier if historical photos are the main reason people use the product; expand to opt-in postcards only after the filmstrip proves useful.
4. **Deeper foundation:** protection status can begin early, while restore rehearsal, person continuity, and provenance indexing need separate backend design. Let observed needs decide whether import sandbox or encrypted travel vault follows.

If choosing just one practical feature, choose the **recovery basket**. If choosing one fun feature, choose the **photo time machine**. If choosing the strongest long-term differentiator, choose **change detective backed by person continuity**.

Do not start with general AI chat, social enrichment, relationship scoring, or keep-in-touch reminders. These introduce new data needs or product obligations before exploiting the history already available. A template-generated incident explanation is sufficient for an initial release. Contact edits are not evidence of conversations or relationship strength.

## Technical decisions that improve several features

- Preserve immutable observations; store links, notes, saved queries, watches, and recovery drafts in explicit supplemental models. Plan schema and backup-version migration rather than assuming the current version-1 format accepts every extension.
- Share field normalization and semantic diff rules between archaeology, incident detection, and recovery. Store raw values alongside normalization; do not conflate formatting cleanup with information loss.
- Keep original resource IDs and account boundaries. Provider-ID aliases, user-confirmed person links, and heuristic suggestions are different evidence types.
- Base time displays on capture observations. A source update timestamp is context, not a complete field-event log.
- Use capture runs for protection status and watch processing, including successful no-change checks. Use revision references and bounded background work for historical views.
- Keep derived indexes rebuildable. Establish benchmarks on existing scale fixtures before materializing all field values across every snapshot.

## Research corrections and external constraints

Google currently documents both per-contact history and bulk undo within 30 days. The README's absolute claim that Google offers no revision history should be revised separately; it weakens an otherwise strong positioning. Independent offline retention and richer archive workflows are the defensible distinction. [Google Contacts Help](https://support.google.com/contacts/answer/7280886?hl=en)

Google's People resource documents `previousResourceNames` only for sync-token responses; it also exposes source and field metadata. That supports investigating continuity and provenance, but not promising perfect identity resolution or identifying the editing device. [People resource reference](https://developers.google.com/people/api/rest/v1/people)

Incremental sync tokens expire seven days after full sync, and updates may take minutes to propagate. Watches should describe checks and observed changes rather than promise real-time monitoring or a complete record of intermediate edits. [Connections API reference](https://developers.google.com/people/api/rest/v1/people.connections/list)

## How to judge the first release

Use synthetic fixtures and opt-in user sessions, preserving the no-telemetry promise. Check whether a person can find one lost value, explain a bulk change, recover a chosen field without replacing unrelated details, and distinguish an old unchanged snapshot from a failed backup. Test photo history and uncertain identity cases with deliberately missing images and shared identifiers. No application tests were run for this research-only document.
