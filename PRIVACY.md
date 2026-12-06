# Tab Harbor privacy policy

Effective December 6, 2026 · Applies to Tab Harbor 1.5.0 and the included OneTab Migration companion.

## Data handled and purpose

Tab Harbor is a local-first browser tab manager. It saves the URLs, titles and relevant tab metadata you choose to capture, along with your folder/group structure, notes, flags, preferences and library state. It can read eligible open tabs to capture or restore them. It does not save page contents, form entries, scroll positions or back/forward history as part of the saved-tab record.

The working library and, if configured, cloud connection settings (including recovery key and pairing token) are stored in your Chrome profile. Local records are not encrypted by Tab Harbor. If you enable incognito access and capture private tabs, those records also persist in your library.

## Scheduled backups

You choose whether to create and enable backup schedules. Schedule settings and recent run records, including times, results and filenames where applicable, stay in the Chrome profile where you created the schedule, even with Drive sync connected.

Local scheduled backups are readable JSON files in the `Tab Harbor Backups` folder under Chrome’s Downloads location. They contain the library data used by the existing JSON importer. Tab Harbor stores connection settings, the recovery key and the pairing token separately from the library. Drive schedules encrypt the library data and write it through your chosen Drive connection.

Each schedule can keep separate backup files or overwrite its own current backup file. Switching modes leaves earlier files available. The Apps Script bridge creates a replacement before moving prior files for that overwrite schedule to Drive Trash; its Script Properties record which encrypted file is current. Drive's automatic daily sync snapshots are kept separately from scheduled overwrite files.

## Optional connections and sharing

No cloud account is needed for local use. If you configure a Google Drive-synced folder, Tab Harbor writes encrypted backup and sync files to the folder you choose. If you configure the personal Apps Script bridge, requests go to your deployment on Google's script hosts and include your pairing token; the backup library payload is encrypted with AES-256-GCM. Google Drive and Apps Script are subject to Google's terms and privacy policies.

The optional shared-page feature deliberately sends the selected links and titles in readable form to your personal bridge; recipients with a published link can read them until you revoke that share. Recipients may retain copies. Standalone HTML, bookmarks HTML, OneTab text and ordinary library JSON exports are also readable files.

The distributed implementation does not include an advertising or analytics service, a developer-operated sync server, or sale of personal information. The Chrome browser, Google services, and websites you choose to visit or restore have their own data practices.

## Extension permissions

| Permission | Purpose |
| --- | --- |
| tabs | Read eligible open-tab addresses and titles; capture and restore tabs. |
| tabGroups | Preserve and recreate Chrome tab groups. |
| storage / unlimitedStorage | Store the local library and settings, including large collections. |
| contextMenus | Offer capture and library commands. |
| alarms | Schedule optional synchronization, backups and retries. |
| offscreen | Prepare temporary file URLs for local backups without putting library contents in download-history URLs. |
| favicon | Display browser-provided page icons. |
| Optional downloads | Save local scheduled backup files and check whether Chrome completed their downloads. Tab Harbor requests this permission when you enable, resume or manually run a local backup schedule. |
| Optional Google script host permissions | Connect to a user-configured personal Apps Script bridge. |

The folder connection uses the browser's folder picker and the folder access you grant.

## Migration companion

The converter processes files and pasted text locally. Its optional snapshot script runs only when you explicitly execute it in the official OneTab extension page; it reads existing storage and downloads a JSON file without writing to OneTab or sending data over a network. Snapshot files may contain private URLs and settings. Review the script and use the standard text export if you prefer. Do not upload raw snapshots or backup files to public issues.

## Control, retention and deletion

You can remove saved records, recover or permanently remove items through Trash, pause or delete backup schedules, disconnect cloud sync and revoke shared links. Manage retention of backup files directly on disk or in Drive. Disconnecting or uninstalling does not necessarily delete files already stored on disk, in Drive, or in a personal bridge. Manage your bridge deployment separately. Back up your library and recovery key before clearing your Chrome profile.

## Questions

Use the [project repository](https://github.com/nhtofa/extensions) for questions without including personal data. Report vulnerabilities through the process in [SECURITY.md](SECURITY.md).

This policy describes the distributed code; modified forks or independent deployments may behave differently.
