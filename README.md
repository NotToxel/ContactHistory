# Contact History

Contact History is a Windows desktop app that keeps a local, read-only history of your Google Contacts. Capture snapshots, see what changed, and recover earlier details or photos even when you’re offline.

[Downloads and release notes](https://github.com/NotToxel/ContactHistory/releases) · [Changelog](CHANGELOG.md) · [Report an issue](https://github.com/NotToxel/ContactHistory/issues)

## Contacts on a map

See saved contact locations at different snapshots. Filter by label or address type, group nearby contacts, and explore recorded address changes.

![Contacts on a map showing sample contact pins across North America and Europe](docs/screenshots/07-contacts-map.png)

## Browse and compare your history

Search archived contacts, compare changes between snapshots, and browse earlier photos. Export contacts as CSV or vCard, or back up the full archive with its photos.

![Contact list with snapshot, search, and label controls](docs/screenshots/01-contacts-table.png)

![Snapshot comparison with changed contact fields](docs/screenshots/03-changes-diff.png)

<details>
<summary>More screenshots</summary>

![Contact detail and history](docs/screenshots/02-contact-detail.png)

![Contacts in dark mode](docs/screenshots/06-contacts-table-dark.png)

![Settings dialog](docs/screenshots/04-settings-dialog.png)

![Column customizer](docs/screenshots/05-column-customizer.png)

</details>

## Get started

1. Install Contact History on Windows with WebView2.
2. Open **First-time setup guide** on the **Connect Google Contacts** screen. Contact History is still in development, so you’ll use a Desktop OAuth client from your own Google Cloud project.
3. Import the credentials JSON, choose **Connect Google**, and grant read-only Contacts access in your browser. Return to the app and select **Capture contacts now**.

If your Google project is in **Testing**, reconnect when Google access expires after seven days. See the [full Google setup instructions](docs/SETUP.md#google-cloud-oauth-setup) for the project settings and test-user steps.

## Data and privacy

Contact history and photos stay in your local archive. The app sends no telemetry. Google sign-in and capture communicate with Google. Optional street maps request tiles, and address lookup sends the selected address to the configured provider.

Refresh tokens are stored in Windows Credential Manager. The desktop OAuth client configuration is stored in local JSON. Disconnect clears both locally and keeps your history. Backups contain readable contact records and photos, so store them somewhere private.

[Map and history guide](docs/HISTORY_EXPLORERS.md) · [Archive search guide](docs/ARCHIVE_SEARCH.md) · [Development, scheduling, and CLI](docs/SETUP.md)

Contact History is an independent project licensed under [AGPL-3.0](LICENSE).
