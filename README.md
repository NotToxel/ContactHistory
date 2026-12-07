# Contact History

[![Platform: Windows](https://img.shields.io/badge/Platform-Windows-0078D6?style=flat-square&logo=windows)](https://github.com/NotToxel/ContactHistory)
[![Tauri: 2.0](https://img.shields.io/badge/Tauri-2.0-24C8DB?style=flat-square&logo=tauri)](https://v2.tauri.app)
[![Svelte: 5](https://img.shields.io/badge/Svelte-5-FF3E00?style=flat-square&logo=svelte)](https://svelte.dev)
[![Rust: 2021](https://img.shields.io/badge/Rust-2021-000000?style=flat-square&logo=rust)](https://www.rust-lang.org)
[![Runtime: Bun](https://img.shields.io/badge/Runtime-Bun-fbf0df?style=flat-square&logo=bun&logoColor=black)](https://bun.sh)
[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blueviolet?style=flat-square)](LICENSE)

**Never lose a contact, photo, or revision again.**

**Contact History** is a Windows-first, offline-first desktop utility that turns your Google Contacts into a **version-controlled personal archive**. It continuously captures point-in-time snapshots, detects exact field-level modifications, archives original high-resolution photo bytes, provides side-by-side forensic comparisons, and enables portable exports—**operating strictly with read-only permissions and zero cloud telemetry**.

---

## Visual Showcase

<div align="center">

### Main Contacts Workspace
![Contacts Table View](docs/screenshots/01-contacts-table.png)
*Configurable contact table with sortable columns, label filtering, search, and snapshot time-travel.*

<br/>

### Field-Level Visual Diff Engine
![Changes & Diff View](docs/screenshots/03-changes-diff.png)
*Side-by-side and inline visual diffing highlighting additions, modifications, and removals across snapshots.*

<br/>

### Contact Profile Inspector
![Contact Detail View](docs/screenshots/02-contact-detail.png)
*Deep contact inspection with multiple emails/phones, formatted birthdays, custom fields, and snapshot provenance.*

<br/>

### Native Dark Theme
![Contacts Table Dark Mode](docs/screenshots/06-contacts-table-dark.png)
*Complete dark mode support adhering to system preferences or manual customization.*

<br/>

### Column Customizer & Settings
| Column Customization | Preferences & Schedules |
| :---: | :---: |
| ![Column Customizer](docs/screenshots/05-column-customizer.png) | ![Settings Dialog](docs/screenshots/04-settings-dialog.png) |
| *Reorderable, selectable table column slots.* | *Capture schedules, theme, and archive tools.* |

</div>

---

## Why Contact History?

Google Contacts offers per-contact history and a 30-day bulk "Undo". Contact History adds an independent local archive with point-in-time snapshots, detailed comparisons, original photo preservation, and portable exports that remain available offline.

**Contact History gives you total control:**
- **Immutable History**: Every capture is permanently preserved in a local SQLite database per account.
- **Forensic Diffs**: Pinpoints exactly what changed—phone numbers, emails, addresses, job titles, photos, notes—between any two captures.
- **100% Read-Only Safety**: Uses OAuth 2.0 PKCE with `contacts.readonly`. It is technically impossible for the application to modify or delete contacts on Google.
- **Offline First**: All data, search indexing, diffs, and exports function entirely offline under `%APPDATA%\ContactHistory`.

---

## Key Features

- **Contacts on a map** — Historical faces, home/work/custom address filters, label colours, clustering, nearby exploration, and individual address-change trails. Saved pins and a world outline work offline. Street tiles and individual address lookup are explicit online actions.
- **Photo time machine & field history** — Scrub through archived photos, compare versions, present a slideshow, and inspect past field values with observation dates.
- **Truthful capture status** — See the last successful Google check separately from the last snapshot containing a change.

See [History explorers](docs/HISTORY_EXPLORERS.md) for controls, provider choices, data handling, and limitations.

- **🔒 True Read-Only Security** — Connects via OAuth 2.0 PKCE (`contacts.readonly`). Refresh tokens are encrypted in Windows Credential Manager. Zero external telemetry.
- **⏱️ Point-in-Time Snapshots** — Full initial scan followed by delta syncs. Time-travel to any historical capture sequence.
- **🔍 Granular Visual Diffing** — Highlights additions (green), modifications (amber), and deletions (red) with side-by-side field diffs and JSON patch exports.
- **🖼️ Exact Photo Preservation** — Retrieves, deduplicates (SHA-256), and stores full-resolution contact photo bytes locally.
- **📋 Customizable Workspace** — Reorderable table columns, missing-field auditing, international phone formatting (`libphonenumber-js`), and typo-tolerant search.
- **📦 Universal Export & Backup** — Export any snapshot to Google CSV, vCard 3.0 (with embedded photos), batch photo ZIPs, or self-contained `.contacthistory` archives.
- **⏰ Background Automation** — Headless CLI mode (`capture --due`) with optional Windows Task Scheduler integration for automatic periodic backups.

---

## Installation & Development

### Prerequisites
- [Bun](https://bun.sh) (v1.1+)
- [Rust & Cargo](https://www.rust-lang.org) (MSVC toolchain)
- Windows with the WebView2 Runtime

### Setup & Run
```powershell
# Install frontend dependencies
bun install

# Run desktop application in development mode
bun run tauri dev
```

### Quality & Verification
```powershell
# Run frontend unit tests (Bun test runner)
bun run test

# Run Rust backend test suite
bun run test:rust

# TypeScript and Svelte syntax validation
bun run check

# Format frontend code
bun run format

# Build production bundle
bun run build
```

---

## Google Cloud OAuth Setup

Contact History is still in development and uses OAuth credentials from your own
Google Cloud project. Open **First-time setup guide** on the **Connect Google
Contacts** screen to follow along in the app.

1. [Create a project](https://console.cloud.google.com/projectcreate), name it
   Contact History, and select it in the project picker. Use the same project
   throughout setup.
2. Open the [People API](https://console.cloud.google.com/apis/library/people.googleapis.com)
   and select **Enable**.
3. Open [Google Auth Platform](https://console.cloud.google.com/auth/branding)
   and select **Get started**. Enter the app name and your email where prompted.
   For a personal Google account, choose **External**, then add the email you
   want to connect under **Audience** → **Test users**. Under **Data Access**, add
   `openid`, `https://www.googleapis.com/auth/userinfo.email`, and
   `https://www.googleapis.com/auth/contacts.readonly`.
4. Under [Clients](https://console.cloud.google.com/auth/clients), select
   **Create client**, choose **Desktop app**, give it a name, and download the JSON.
5. In Contact History, choose **Import Google credentials JSON**, or paste the
   **Client ID** and **Client Secret**. Select **Connect Google**, then sign in
   using the test account and grant read-only Contacts access in your browser.
6. Return to Contact History and select **Capture contacts now** to create your
   first snapshot.

If Google blocks sign-in, confirm you selected the same Cloud project for every
step and added the correct email as a test user. Google refresh tokens for
Contacts access expire after seven days while your External project is in
**Testing**. Reconnect in Contact History to resume captures.

---

## CLI & Headless Reference

Scheduled captures run under your signed-in Windows account and can run with Contact
History closed. If you move or reinstall the app in a different location, disable
and re-enable the schedule in Settings so Windows uses the new executable path.
Disable the schedule in Settings before uninstalling the app.

Contact History compiles to a dual-mode native executable supporting GUI and CLI commands:

```powershell
# Run automated due capture in headless mode (scheduled task target)
contact-history.exe capture --due

# Create a full portable backup of an account archive
contact-history.exe backup <account-uuid> account.contacthistory

# Restore a .contacthistory archive into a new local account ID
contact-history.exe restore account.contacthistory

# Export a specific capture sequence to CSV or vCard
contact-history.exe export <account-uuid> <sequence> csv contacts.csv
contact-history.exe export <account-uuid> <sequence> vcf contacts.vcf

# Import synthetic fixture files for offline testing
bun run native import-fixture tests\fixtures\capture-1.json fixture-demo demo@example.test
bun run native import-fixture tests\fixtures\capture-2.json fixture-demo demo@example.test
```

---

## Storage & Security Architecture

| Item | Location / Implementation | Description |
| :--- | :--- | :--- |
| **Account Metadata** | `%APPDATA%\ContactHistory\` | Local account identifiers, email addresses, and display profiles |
| **Account Databases** | `%APPDATA%\ContactHistory\accounts\<UUID>\archive.db` | Independent SQLite database per account |
| **Media Cache** | `%APPDATA%\ContactHistory\accounts\<UUID>\media\` | Cached contact photo bytes with SHA-256 file keys |
| **Google Refresh Tokens** | Windows Credential Manager (`keyring`) | Used to renew access for future captures |
| **Desktop OAuth Client Configuration** | `%APPDATA%\ContactHistory\accounts\<UUID>\google-client.json` | Client ID and desktop client secret stored in local JSON |
| **Task Schedule** | Windows Task Scheduler (`schtasks`) | Per-user background trigger for headless sync |

---

## Disclaimers & Legal Notice

### Google LLC Trademark & Service Disclaimer
> [!NOTE]
> **Contact History is an independent open-source project and is NOT affiliated with, sponsored by, authorized by, or endorsed by Google LLC or Alphabet Inc.**
> "Google", "Google Contacts", "Google Cloud", and related trademarks and logos are the property of Google LLC.

### Data Privacy & Security Notice
> [!IMPORTANT]
> - Archived contact data, snapshots, profile photos, and credentials are stored **on your local machine**. Optional street maps request tiles for viewed areas; explicit address lookup sends the selected address to the configured provider. Contact names and photo bytes are not included in map-provider requests.
> - The app sends no telemetry or crash reports. Google sign-in and capture communicate with Google.
> - Disconnect removes the local refresh token and client configuration. Your local history stays available. To revoke the grant in Google, remove access in your Google Account settings.
> - Portable backups include contact history and archived photos. Restore the archive first, then connect the same Google account to resume captures. OAuth credentials are stored separately from the backup.
> - The application operates strictly with **read-only** Google API permissions (`contacts.readonly`). It does not have technical permission to create, edit, or delete contacts in your Google account.
> - Backup folders (`.contacthistory`) contain contact records and photos in readable files. Store them somewhere private.

---

## License

This project is licensed under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0).
