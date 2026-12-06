# Changelog

Notable user-facing changes are recorded here. Version numbers follow the Tab Harbor extension manifest.

## [1.5.0](https://github.com/nhtofa/Tab-Harbor/releases/tag/v1.5.0) — December 6, 2026

- Added **Backup mode** to every schedule: keep a separate file each run, or overwrite one current backup file for that schedule. Existing schedules retain separate-file mode.
- Both modes work for local JSON and encrypted Drive destinations. Mode changes keep earlier files, and renaming a schedule preserves its overwrite file.
- Schedule summaries and recent activity show the selected mode. Restart recovery distinguishes a new overwrite download from older downloads to the same path.
- Added overwrite support to the included Apps Script bridge, with a clear update instruction for older deployments. Existing bridge users must replace Code.gs and redeploy to use this mode; local and Drive-folder backups need only the extension update.
- Added regression tests for overwrite/separate behavior, encrypted recovery, failed Drive replacements and large packets, plus real Chromium checks of files on disk.

## [1.4.0](https://github.com/nhtofa/Tab-Harbor/releases/tag/v1.4.0) — December 6, 2026

- Added local JSON and encrypted Google Drive backup schedules in **Preferences** and **Google Drive**. Choose multiple daily times, selected weekdays, a monthly date, an elapsed interval or a single future date and time.
- Added controls to edit, pause, resume, delete or run a schedule immediately, with next run, last success, error and recent activity details.
- Local schedules use optional Chrome downloads permission. They save importable library JSON under `Tab Harbor Backups` in Chrome’s Downloads location. Updating starts with no schedules enabled.
- Scheduled Drive backups can create snapshots even when the library has not changed. The first-write-per-UTC-day snapshots and existing recovery options remain available.

## [1.3.2](https://github.com/nhtofa/Tab-Harbor/releases/tag/v1.3.2)

- Drive setup now keeps the pairing token out of execution logs. Existing Drive users can update their Apps Script deployment and rotate the token by following the extension’s setup guide.
- Shared pages skip web addresses containing embedded usernames or passwords.

## [1.3.1](https://github.com/nhtofa/extensions/commit/f3336838856b177b2ce8cb24ed6214ff07282cf3)

- Added the offline OneTab migration companion with supported text, bookmarks HTML and local snapshot conversion, previews, duplicate review and verification.
- Added migration documentation and automated core/browser test fixtures.
- Kept migration separate from the extension; no new extension permissions.

## [1.3.0](https://github.com/nhtofa/extensions/commit/bc5ad3d522d3cd3f437ff8a8d7ab6aa197777545)

- Initial repository snapshot of the Manifest V3 extension.
- Drag-and-drop organization of tabs, groups and folders; keyboard and touch move controls.
- External link drops, import-file previews and undo for moves.
- Includes earlier local library, search, duplicate handling, backup and optional Drive sync features.
