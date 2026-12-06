# Backup File Modes Implementation Plan

> **For agentic workers:** Use the implementation plan and shared progress record; changes are divided by file ownership for parallel implementation.

**Goal:** Support overwrite and separate-file backup modes per schedule, then publish the verified update.

**Architecture:** Extend the existing schedule schema and destination adapters. Stable per-schedule names implement overwrite, while each run retains its own identity for reliable completion tracking.

**Tech Stack:** MV3 JavaScript, Chrome downloads/alarms/storage, File System Access API, Apps Script, Node tests, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-06-backup-file-modes-design.md`

## Global constraints

- `mode` is `separate` or `overwrite`; absent means `separate`.
- Keep the existing extension key, optional permissions, encryption, and recurrence behavior.
- Overwrite affects only the generated file for its schedule; switching modes never deletes old files.
- Existing bridge deployments must fail clearly for unsupported overwrite, rather than create unnoticed extra copies.
- Publication to the existing GitHub repository is already authorized.

## Review focus

- A restarted overwrite run must not match an old successful download with the same filename.
- Editing a schedule must retain its overwrite filename while another schedule has a distinct one.
- A failed Drive replacement must retain the previous valid backup.
- Large encrypted backups must not encounter a new 10 MB size restriction.
- UI saving and editing must preserve modes and leave adjacent unsaved preferences intact.

## Tasks

- [x] **1. Schema and local scheduler (root).** Add failing mode/default validation and repeat/restart tests in `backup-schedule.test.js` and `scheduled-backups.test.js`; implement in `backup-schedule.js` and `scheduled-backups.js`. Forward `{mode, scheduleId}` to the Drive callback. Run the two targeted test files.
- [x] **2. Drive adapters (Drive agent).** Add failing tests in `drive.test.js`; update `cloud.js`, `google-drive/Code.gs`, and the worker callback. Verify folder and bridge overwrite round-trips, distinct schedule slots, legacy backup compatibility, invalid IDs, failed replacement preservation, and clear old-bridge errors. Run Drive and worker tests.
- [x] **3. UI (UI agent).** Add selector, explanatory copy, mode summary/history, and tests in `backup-ui.js` and `backup-ui.test.js`. Validate new and legacy editor defaults, saving/editing both modes, and Drive bridge update guidance.
- [ ] **4. Integration and publication (root).** Extend `tests/browser-smoke.cjs` to prove repeated overwrite writes one updated file and separate mode preserves distinct files. Update the release version and guides. Run all extension/migration tests and the real browser test. Obtain independent review, fix material issues, update GitHub without overwriting concurrent work, publish release, and verify the downloadable ZIP.

## Progress

- Base: `07abd5f9afbc2c771190c07b03cc57f50b6c1c66`; isolated working branch `feat/backup-file-modes`.
- Scope clear from user request; continuing without additional approval gates under the user's question policy.

- Schema/scheduler targeted tests: 37 passed; UI: 13 passed; Drive/worker: 39 passed. The new regression cases were observed failing before implementation.
- Full extension suite: 130 passed; migration suite: 15 passed. Independent review approved the implementation; README subsection placement corrected.
- Real Chromium smoke passed with 4.4 MB and 8.9 MB backups, mode UI selection, one updated overwrite file, both separate files retained, restoration of 2,400 tabs, closed-library automation and browser restart catch-up.
- Harness correction: restore default download behavior after Playwright initialization so Chromium honors extension filenames; all strict disk filename/content/count assertions retained. Optional downloads permission remains pregranted only in the disposable smoke-test copy.
