# Backup file modes

## Intent

Add a per-schedule choice between overwriting one current backup and keeping a separate backup file on each run. The user also authorized updating the GitHub repository and publishing a downloadable release. Existing schedules keep their current separate-file behavior.

## Design

- Configuration field: `mode`, either `separate` (default when absent) or `overwrite`. Reject other supplied values.
- The schedule editor labels these choices **Separate files — keep every backup** and **Overwrite — keep one current backup**. Show the selected mode on each schedule and in activity history.
- Overwrite mode has one stable, generated filename per schedule. Renaming or rescheduling preserves it; another schedule gets its own file. Switching modes leaves prior files in place.
- Local overwrite uses `Tab Harbor Backups/TabHarbor-latest-<schedule UUID>.json` and Chrome's `conflictAction: overwrite`; separate mode retains unique dated filenames and `uniquify`.
- Pending downloads recover by download ID, or by the persisted per-run Blob URL when the worker stopped before recording the ID. Never mistake an older file at the stable overwrite path for a completed new run.
- The manager calls `backupDrive(state, {mode, scheduleId})`; the worker forwards the options to `cloud.backup(db, config, options)` after sync.
- Drive folder overwrite uses a dedicated `harbor-backup-latest-<schedule UUID>.json` filename. Snapshot listing and restoration accept it alongside existing dated backups.
- Apps Script overwrite uses a dedicated `backupOverwrite` action and `backup-latest-<schedule UUID>.json` namespace. Create a valid replacement before retiring previous files, under the existing script lock. This preserves the bridge's existing packet-size support; `File.setContent` has a smaller 10 MB limit.
- The bridge returns a stable logical ID `latest-<schedule UUID>` and its snapshot reader/list support that ID. Unknown actions from older bridge deployments produce a clear instruction to update Code.gs and redeploy; never silently fall back to separate files.
- Encryption, optional downloads permission, recurrence, catch-up, and normal Drive sync remain compatible.

## Approaches

Chosen: per-schedule modes with stable generated names. This supports different retention preferences for different schedules and prevents schedules overwriting each other. A global setting would change unrelated schedules; a user-entered path adds unnecessary file validation and collision risks.

## Verification

Cover legacy defaults and invalid modes, repeated and edited overwrite runs, separate-file uniqueness, stale download history during restart, per-schedule isolation, mode forwarding, encrypted Drive round-trip, bridge replacement failures and older deployments. Run the existing suites, a real Chromium smoke test that inspects disk files after repeated backups, and an independent final review. Verify published assets and checksums.
