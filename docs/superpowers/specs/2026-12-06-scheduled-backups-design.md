# Scheduled backups

## Intent and scope

Add configurable backups to Tab Harbor, then update the GitHub repository and publish a downloadable release asset as requested. Existing library data, extension identity, Drive encryption and recovery remain compatible.

Users can create up to 20 named schedules, each with a destination and an enable/pause control. Supported recurrence: daily (multiple times), selected weekdays (multiple times), monthly (day 1–31, multiple times), fixed elapsed intervals, and a one-time date/time. Calendar rules use the computer's local timezone; a one-time date and interval start are stored as absolute timestamps. Monthly dates beyond a month's length use that month's last day. Intervals are fixed elapsed minutes/hours/days/weeks, at least 15 minutes. Missing DST times move forward by the gap; repeated wall times run once.

Destinations are a readable JSON library backup in Chrome's default Downloads/Tab Harbor Backups folder, or an encrypted snapshot through the existing connected Google Drive method. Local downloads request the optional downloads permission from a direct save/run gesture. There is no default enabled schedule, new cloud service, automatic file deletion, or change to the existing Drive snapshots.

## Approaches considered

1. Repeat alarms by elapsed period: simple but unsuitable for fixed local calendar times after sleep or DST.
2. Persist calendar schedules and arm a one-shot alarm for the earliest due work: chosen by the implementer because it supports all requested schedules and recovery after restarts.
3. Server-side jobs: unnecessary; they cannot access the current browser-local library and would require another service.

## Reliability and product behavior

Persist schedule configuration, next occurrence, pending jobs, last success/error, retry state and the latest 50 run records outside the synced library. Reconcile at worker initialization, browser startup/update, backup alarm and the existing periodic alarm. A missed schedule makes one current-state backup and advances to the next future occurrence. It cannot recover historical states from time spent offline. Calendar next occurrences are recalculated when the computer timezone changes.

Downloads are successful only when Chrome reports completion, including recovery via download search after a worker restart. An offscreen document supplies opaque Blob URLs so library contents do not enter Chrome download-history URLs. Large content is transferred in bounded chunks to avoid Chrome's serialized-message limit. A unique filename and durable job record allow interrupted initialization to be reconciled. Drive success means the existing backup write completed, not that Drive for desktop finished cloud upload. Retry scheduled failures at 5 then 10 minutes, with at most three attempts per occurrence; an exhausted one-time rule is paused and marked as needing a new date. Normal future occurrences remain scheduled. Manual runs do not consume the scheduled occurrence. Editing/deleting a rule does not let an older pending run overwrite its new configuration.

Calendar rules persist their next nominal local date/time as well as the timestamp. A timezone change reinterprets that nominal occurrence in the current zone before deciding whether it is overdue, avoiding early extra backups when travelling west while retaining genuinely missed dates.

The UI is available in Preferences and Google Drive, supports add/edit/pause/resume/delete/run now, previews the next occurrence, and shows recent results. Invalid dates, times, recurrence fields and disconnected Drive destinations produce useful errors. Backup files contain the same library database accepted by the existing JSON importer, not authentication keys or connection settings.

## Constraints and verification

Keep Manifest V3 and Chrome 120 minimum; no new production dependencies. Keep the manifest key unchanged. Add downloads as an optional permission and offscreen for temporary Blob creation. Use plain DOM creation and textContent for user content. Retain serialized worker writes. Test recurrence boundaries, DST, restarts, missed occurrences, no duplicate concurrent starts, failed/interrupted downloads, permission denial, stale job completion, and restore compatibility. Run the full extension/migration suites and a real Chromium smoke test. Publish version 1.4.0 only after verification and review.
