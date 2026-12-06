import { normalizeSchedule, nextOccurrenceInfo, MAX_SCHEDULES } from "./backup-schedule.js";

export const BACKUP_ALARM = "tab-harbor-backups";
const HISTORY_LIMIT = 50;
const POLL_MS = 2 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone + ":" + new Date().getTimezoneOffset();
export const emptyBackupSettings = () => ({version: 1, schedules: [], history: [], zone: zone()});
const message = error => String(error?.message || error || "Backup failed.").slice(0, 500);
const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// The worker also serializes database edits. This queue protects scheduler state
// when several lifecycle/download events arrive during the same worker wake.
export function createBackupManager({chrome: api, getState, backupDrive, createDownloadURL, releaseDownloadURL, now = Date.now}) {
  const store = api.storage.local;
  let queue = Promise.resolve();
  const serial = fn => (...args) => {
    const result = queue.then(() => fn(...args));
    queue = result.catch(() => {});
    return result;
  };
  async function read() {
    const {backupSettings} = await store.get("backupSettings");
    return backupSettings || emptyBackupSettings();
  }
  async function persist(settings) {
    // Never discard a pending download merely because newer jobs finished.
    const running = settings.history.filter(x => x.status === "running");
    const finished = settings.history.filter(x => x.status !== "running").slice(0, Math.max(0, HISTORY_LIMIT - running.length));
    settings.history = [...running, ...finished].sort((a, b) => b.startedAt - a.startedAt);
    await store.set({backupSettings: settings});
  }
  function find(settings, id) {
    const schedule = settings.schedules.find(x => x.id === id);
    if (!schedule) throw Error("This backup schedule no longer exists.");
    return schedule;
  }
  function advance(schedule, after) {
    const {time, wallTime} = nextOccurrenceInfo(schedule, after);
    return {nextRun: time, nextWallTime: wallTime};
  }
  async function permitted() {
    return Boolean(api.downloads && await api.permissions.contains({permissions: ["downloads"]}));
  }
  async function destination(schedule) {
    if (schedule.destination === "local") {
      if (!await permitted()) throw Error("Allow the downloads permission to save local backups.");
    } else if (!(await getState()).cloud) throw Error("Connect Google Drive before enabling or running this backup.");
  }
  async function arm(settings) {
    const running = new Set(settings.history.filter(x => x.status === "running").map(x => x.scheduleId));
    const times = settings.schedules.filter(x => x.enabled && !running.has(x.id)).flatMap(x => [x.nextRun, x.retryAt]).filter(Number.isFinite);
    if (running.size) times.push(now() + POLL_MS);
    if (!times.length) {
      await api.alarms.clear(BACKUP_ALARM);
      return;
    }
    // Chrome may delay alarms; persisted due dates, not alarm periods, are truth.
    const when = Math.max(now() + 1000, Math.min(...times));
    const current = await api.alarms.get(BACKUP_ALARM);
    if (!current || Math.abs(current.scheduledTime - when) > 500) await api.alarms.create(BACKUP_ALARM, {when});
  }
  async function save(raw) {
    const stamp = now();
    const config = normalizeSchedule(raw, stamp);
    const settings = await read();
    const previous = raw.id === undefined ? null : find(settings, raw.id);
    if (!previous && settings.schedules.length >= MAX_SCHEDULES) throw Error("You can keep up to " + MAX_SCHEDULES + " backup schedules. Remove one before adding another.");
    if (config.enabled) await destination(config);
    const schedule = {
      ...config, id: previous?.id || crypto.randomUUID(), revision: crypto.randomUUID(),
      ...(config.enabled ? advance(config, stamp) : {nextRun: null, nextWallTime: null}),
      lastRun: previous?.lastRun || 0, lastSuccess: previous?.lastSuccess || 0,
      error: "", retryAt: null, failures: 0, completed: false, exhausted: false
    };
    if (previous) settings.schedules[settings.schedules.indexOf(previous)] = schedule;
    else settings.schedules.push(schedule);
    await persist(settings);
    await arm(settings);
    return schedule;
  }
  async function remove(id) {
    const settings = await read(), schedule = find(settings, id);
    settings.schedules.splice(settings.schedules.indexOf(schedule), 1);
    await persist(settings);
    await arm(settings);
  }
  async function toggle(id, enabled) {
    const stamp = now();
    if (typeof enabled !== "boolean") throw Error("Choose whether this schedule is enabled.");
    const settings = await read(), schedule = find(settings, id);
    const next = enabled ? advance(schedule, stamp) : {nextRun: null, nextWallTime: null};
    if (enabled) {
      await destination(schedule);
      if (next.nextRun === null) throw Error("Edit this one-time backup and choose a future date before resuming it.");
    }
    Object.assign(schedule, {enabled, revision: crypto.randomUUID(), completed: false,
      ...next, retryAt: null, failures: 0, error: ""});
    await persist(settings);
    await arm(settings);
    return schedule;
  }
  async function finish(settings, run, error = "") {
    if (run.status !== "running") return;
    Object.assign(run, {status: error ? "error" : "success", error, finishedAt: now()});
    const schedule = settings.schedules.find(x => x.id === run.scheduleId && x.revision === run.revision);
    if (schedule) {
      schedule.error = error;
      if (!error) schedule.lastSuccess = now();
      if (!run.manual) {
        schedule.failures = error ? run.attempt : 0;
        schedule.retryAt = error && schedule.enabled && run.attempt < 3 ? now() + RETRY_MS * 2 ** (run.attempt - 1) : null;
        if (!error && schedule.kind === "once") Object.assign(schedule, {completed: true, exhausted: false, enabled: false, nextRun: null});
        if (error && schedule.kind === "once" && run.attempt >= 3) Object.assign(schedule, {exhausted: true, enabled: false});
      }
    }
    if (run.blobUrl) {
      await releaseDownloadURL(run.blobUrl).catch(() => {});
      delete run.blobUrl;
    }
    await persist(settings);
  }
  async function reconcileRun(settings, run) {
    if (run.destination === "drive") {
      await finish(settings, run, "Chrome stopped before the Drive backup was confirmed.");
      return;
    }
    if (!await permitted()) {
      await finish(settings, run, "The downloads permission was removed before this backup could be confirmed.");
      return;
    }
    try {
      const query = Number.isInteger(run.downloadId) ? {id: run.downloadId}
        : run.blobUrl ? {url: run.blobUrl}
        : run.mode === "overwrite" ? null
        : {filenameRegex: escaped(run.fileName.split("/").at(-1)) + "$"};
      if (!query) {
        await finish(settings, run, "The new backup download could not be confirmed after Chrome restarted.");
        return;
      }
      const [item] = await api.downloads.search(query);
      if (!item) {
        await finish(settings, run, "The backup download could not be found after Chrome restarted.");
      } else if (item.state === "complete") {
        run.downloadId = item.id;
        await finish(settings, run, item.exists === false ? "The downloaded backup file is no longer on disk." : "");
      } else if (item.state === "interrupted") {
        await finish(settings, run, "Download interrupted: " + (item.error || "Chrome could not finish saving the file."));
      } else if (run.downloadId !== item.id) {
        run.downloadId = item.id;
        await persist(settings);
      }
    } catch (error) {
      await finish(settings, run, message(error));
    }
  }
  async function start(settings, schedule, {manual = false, retry = false} = {}) {
    if (settings.history.some(x => x.scheduleId === schedule.id && x.status === "running")) throw Error("A backup for this schedule is already running.");
    const previous = settings.history.find(x => x.scheduleId === schedule.id && x.revision === schedule.revision && !x.manual);
    const stamp = now(), id = crypto.randomUUID(), mode = schedule.mode ?? "separate";
    const localName = mode === "overwrite" ? "TabHarbor-latest-" + schedule.id + ".json"
      : "TabHarbor-" + new Date(stamp).toISOString().replace(/[:.]/g, "-") + "-" + id + ".json";
    const run = {
      id, scheduleId: schedule.id, revision: schedule.revision, name: schedule.name, destination: schedule.destination, mode,
      startedAt: stamp, finishedAt: 0, status: "running", error: "", manual,
      scheduledFor: manual ? stamp : retry ? previous?.scheduledFor || stamp : schedule.nextRun,
      attempt: retry ? schedule.failures + 1 : 1, downloadId: null,
      fileName: schedule.destination === "local" ? "Tab Harbor Backups/" + localName : ""
    };
    schedule.lastRun = stamp;
    if (!manual) {
      schedule.retryAt = null;
      if (!retry) schedule.failures = 0;
      if (!retry || schedule.nextRun <= stamp) Object.assign(schedule, advance(schedule, stamp));
    }
    settings.history.unshift(run);
    // Persist before external effects; each accepted download also has a unique
    // Blob URL so restart recovery can distinguish writes to an overwrite slot.
    await persist(settings);
    try {
      await destination(schedule);
      const state = await getState();
      if (schedule.destination === "drive") {
        run.fileName = await backupDrive(state, {mode, scheduleId: schedule.id});
        await finish(settings, run);
      } else {
        const content = JSON.stringify(state.db, null, 2);
        run.blobUrl = await createDownloadURL(content);
        await persist(settings);
        run.downloadId = await api.downloads.download({
          url: run.blobUrl,
          filename: run.fileName, saveAs: false, conflictAction: mode === "overwrite" ? "overwrite" : "uniquify"
        });
        await persist(settings);
        await reconcileRun(settings, run);
      }
    } catch (error) {
      await finish(settings, run, message(error));
    }
    return run;
  }
  async function runNow(id) {
    const settings = await read(), schedule = find(settings, id);
    await destination(schedule);
    const run = await start(settings, schedule, {manual: true});
    await arm(settings);
    if (run.status === "error") throw Error(run.error);
    return run;
  }
  async function tick() {
    const settings = await read();
    for (const run of settings.history.filter(x => x.status === "running")) await reconcileRun(settings, run);
    let changed = false;
    const currentZone = zone(), changedZone = settings.zone !== currentZone;
    for (const schedule of settings.schedules) {
      if (!schedule.enabled) continue;
      if (schedule.destination === "local" && !await permitted()) {
        Object.assign(schedule, {enabled: false, nextRun: null, retryAt: null,
          error: "Downloads permission was removed. Resume this schedule to grant permission again."});
        changed = true;
        continue;
      }
      if (changedZone && ["daily", "weekly", "monthly"].includes(schedule.kind) && Number.isFinite(schedule.nextRun)) {
        // Preserve the nominal date as well as the clock time when travelling.
        // An old-zone overdue instant may still be a future local occurrence.
        const translated = schedule.nextWallTime ? Date.parse(schedule.nextWallTime + ":00") : NaN;
        if (Number.isFinite(translated)) schedule.nextRun = translated;
        else Object.assign(schedule, advance(schedule, now()));
        changed = true;
      }
      if (settings.history.some(x => x.scheduleId === schedule.id && x.status === "running")) continue;
      const due = Number.isFinite(schedule.nextRun) && schedule.nextRun <= now();
      const retry = Number.isFinite(schedule.retryAt) && schedule.retryAt <= now();
      if (due || retry) await start(settings, schedule, {retry: !due && retry});
    }
    if (changedZone) { settings.zone = currentZone; changed = true; }
    if (changed) await persist(settings);
    await arm(settings);
  }
  async function downloadChanged(delta) {
    const settings = await read();
    const run = settings.history.find(x => x.status === "running" && x.downloadId === delta.id);
    if (!run || !delta.state) return;
    // Search verifies the final state and catches completion/restart races.
    await reconcileRun(settings, run);
    await arm(settings);
  }
  return Object.fromEntries(Object.entries({save, remove, toggle, runNow, tick, downloadChanged}).map(([name, fn]) => [name, serial(fn)]));
}
