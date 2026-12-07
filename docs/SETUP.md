# Setup and reference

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

# Build the production frontend
bun run build

# Build the Windows installer
bun run tauri build

# Refresh the README screenshots using sample contacts
bun run screenshots
```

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
