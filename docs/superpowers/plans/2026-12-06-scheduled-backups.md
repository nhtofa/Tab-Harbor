# Scheduled Backups Implementation Plan

> **For agentic workers:** Use Superpowers execution and verification practices. Independent modules are delegated in parallel under the session's multi-agent policy. Steps use checkboxes for progress.

**Goal:** Add daily, weekly, monthly, interval and one-time local/Drive backup schedules, and publish Tab Harbor 1.4.0.

**Architecture:** A pure recurrence module validates user rules and computes the next occurrence. A persisted backup manager runs in the existing serialized worker queue, with one alarm and tracked downloads. A reusable UI panel presents schedules in Preferences and Google Drive.

**Tech Stack:** Existing vanilla JavaScript ES modules, Manifest V3, chrome.storage.local, chrome.alarms, optional chrome.downloads, Node test runner.

**Spec:** ../specs/2026-12-06-scheduled-backups-design.md

## Global Constraints

- Keep Manifest V3, Chrome 120 minimum, manifest key, existing library format and Drive encryption.
- No new production dependencies, no automatic backup deletion, no automatically enabled schedule.
- Calendar times use the system timezone; intervals are fixed elapsed durations.
- Optional downloads permission; direct UI gesture must request it.
- Up to 20 schedules, 24 distinct times per calendar rule, 50 recent run records.
- Success means a completed file download or completed encrypted Drive write.

## Review Focus

- DST, leap day and short months preserve the user's intended local calendar rule (Task 1).
- Worker restart or simultaneous alarm/startup does not make duplicate normal jobs (Task 2).
- Permission denial, interrupted files and unavailable Drive never report success (Task 2).
- Editing/removing a schedule while a job is pending cannot overwrite new settings (Task 2).
- Form refresh and asynchronous results must preserve the edited schedule and user input (Task 3).

## Shared Interfaces

`backup-schedule.js` exports `normalizeSchedule(raw, now = Date.now())`, `nextOccurrence(schedule, after = Date.now())`, `nextOccurrenceInfo(schedule, after = Date.now())`, `describeSchedule(schedule)`, `MAX_SCHEDULES = 20`, `MAX_TIMES = 24`. The info variant returns `{time, wallTime}` with nominal calendar wall time or null for absolute rules.

Normalized configuration: `{name, enabled, destination, kind, ...recurrence}`. `destination` is `local|drive`; `kind` is `daily|weekly|monthly|interval|once`; `name` is trimmed, at most 80 characters; default name is `Backup`. Relevant recurrence fields only: `times: string[]` (HH:mm, sorted/deduplicated), `weekdays: number[]` (Sunday=0), `monthDay: number` (1–31), `every: number` (integer 1–10000), `unit: minutes|hours|days|weeks`, `startAt: number` (finite timestamp), `onceAt: number` (future timestamp on save). At least 15 elapsed minutes for intervals. `nextOccurrence` returns a timestamp strictly greater than `after`, or null for an expired one-time rule. It accepts normalized rules and has no browser dependencies. Normalization strips IDs/runtime/unknown fields.

Each persisted schedule adds `{id, revision, nextRun, nextWallTime, lastRun, lastSuccess, error, retryAt, failures, completed, exhausted}`. IDs/revisions are UUIDs. Runtime timestamps use milliseconds; null next/retry means none. `backupSettings` contains `{version:1, schedules:[], history:[], zone:string}`. History contains `{id,scheduleId,revision,name,destination,startedAt,finishedAt,status,fileName,error,manual,scheduledFor,downloadId,blobUrl,attempt}`; status is running/success/error. Download ID may be null until initiation; a unique filename and opaque URL are stored before initiating a local download. URLs are released on completion/failure. The newest history is first. Run records are never allowed to update a different schedule revision.

Worker request messages: `backupScheduleSave {schedule}` (optional schedule.id means edit); `backupScheduleDelete {id}`; `backupScheduleToggle {id,enabled}`; `backupScheduleRun {id}`. Public `state` adds `backupSettings` (empty defaults allowed). Save returns the saved record; run returns the new job. Errors use existing request error handling. Existing Drive/manual backup messages remain compatible.

## Task 1: Recurrence calculations

**Files:** Create `TabHarbor/backup-schedule.js` and `TabHarbor/tests/backup-schedule.test.js`.

- [ ] Write behavior tests for each rule, invalid input, strict next-time boundary, calendar rollover, monthly clamping, DST and interval anchoring; observe failures before implementation.
- [ ] Implement the shared pure API. Avoid dependencies and browser globals.
- [ ] Run the targeted tests and self-review against the shared interface.

## Task 2: Durable worker scheduler

**Files:** Create `TabHarbor/scheduled-backups.js`, `TabHarbor/tests/scheduled-backups.test.js`; modify `worker.js`, `manifest.json`, and worker integration tests.

- [ ] Test persisted state/alarms, current-data backup content, catch-up, completion tracking, restart and error recovery, schedule edits, and permission denial before implementation.
- [ ] Implement `createBackupManager({chrome, getState, backupDrive, now})` returning `save`, `remove`, `toggle`, `runNow`, `tick`, `downloadChanged`. Export `BACKUP_ALARM` and `emptyBackupSettings`.
- [ ] Integrate all manager calls through the existing worker series queue. Register listeners synchronously and reconcile after registration. Check backup work before ordinary cloud sync on periodic/startup events so a sync error does not starve local backups.
- [ ] Add optional downloads permission. Preserve existing library state and request authorization checks.
- [ ] Run scheduler tests and the full extension suite.

## Task 3: Backup schedule controls

**Files:** Create `TabHarbor/backup-ui.js`, `TabHarbor/backup-ui.css`, `TabHarbor/tests/backup-ui.test.js`; modify only minimal integration points in `desk.js` and `desk.html`.

**Interface:** `renderBackupSchedules({state,refresh,modal,close})` returns a section element, using `state.backupSettings` and shared rule helpers. `refresh` updates the whole current screen; `modal(title,nodes,actions)` and `close()` are existing dialog helpers. Request operations follow Shared Interfaces above. Optional download permission must be requested synchronously in a direct click listener before awaiting other work. Drive choices remain visible but require a connected state.cloud on save/run.

- [ ] Test form save payloads, schedule controls and local permission denial with real UI functions and minimal DOM/Chrome boundary doubles.
- [ ] Add a schedule panel on Preferences and both connected/disconnected Google Drive screens. Show destination, recurrence, timezone, next run, last success/error and recent history. Add a form with only relevant fields shown, multiple time inputs and weekday checkboxes; use local datetime-local controls for once/start timestamps.
- [ ] Keep schedule editing in a modal so existing storage-refresh deferral protects input. Add state-change refresh when backupSettings changes without wiping an open modal.
- [ ] Run UI tests and existing dashboard rendering tests.

## Task 4: Review, package and publish

**Files:** Update `README.md`, `TabHarbor/README.md`, `guide.html`, `PRIVACY.md`, `CHANGELOG.md`, version 1.4.0.

- [ ] Document configuration, example schedules, local files, optional permission, restore, timing and retry limitations.
- [ ] Review the integrated diff independently, resolve material findings, run complete suites and real-browser smoke checks.
- [ ] Update GitHub with a verified commit without overwriting concurrent changes. Publish release v1.4.0 using the existing release packaging workflow.
- [ ] Verify workflow success and actual uploaded ZIP/checksum assets; provide direct asset and release links.
