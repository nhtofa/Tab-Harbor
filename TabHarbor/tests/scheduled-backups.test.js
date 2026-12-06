import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../model.js";
import { createBackupManager, BACKUP_ALARM } from "../scheduled-backups.js";

process.env.TZ = "UTC";
const at = value => Date.parse(value + "Z");

function setup() {
  let clock = at("2026-12-06T08:00:00"), permission = true, permissionDelay = 0, downloadError = "", driveError = "", immediate = false;
  const data = {}, alarms = new Map(), downloads = new Map(), requests = [], driveWrites = [], driveOptions = [], blobContents = new Map(), released = [];
  const db = M.blank(), device = M.id();
  const group = M.create(db, device, "group", {title: "Research"});
  M.create(db, device, "tab", {parent: group.id, url: "https://example.org/", title: "বাংলা notes", note: "Keep me"});
  const library = {db, cloud: null, prefs: {}, cache: {}, device};
  const chrome = {
    storage: {local: {
      async get(key) { return {[key]: structuredClone(data[key])}; },
      async set(value) { Object.assign(data, structuredClone(value)); }
    }},
    alarms: {
      async get(name) { return alarms.get(name); },
      async create(name, options) { alarms.set(name, {name, scheduledTime: options.when}); },
      async clear(name) { return alarms.delete(name); }
    },
    permissions: {async contains() { clock += permissionDelay; permissionDelay = 0; return permission; }},
    downloads: {
      async download(options) {
        if (downloadError) throw Error(downloadError);
        requests.push(options);
        const id = requests.length;
        downloads.set(id, {id, url: options.url, filename: "/Downloads/" + options.filename, state: immediate ? "complete" : "in_progress", exists: true});
        return id;
      },
      async search(query) {
        return [...downloads.values()].filter(item => (query.id === undefined || query.id === item.id) &&
          (query.url === undefined || query.url === item.url) &&
          (!query.filenameRegex || new RegExp(query.filenameRegex).test(item.filename))).map(item => ({...item}));
      }
    }
  };
  const options = {chrome, getState: async () => structuredClone(library), now: () => clock,
    createDownloadURL: async content => {
      const url = "blob:chrome-extension://test/" + crypto.randomUUID();
      blobContents.set(url, content);
      return url;
    },
    releaseDownloadURL: async url => { released.push(url); blobContents.delete(url); },
    backupDrive: async (state, options) => {
      if (driveError) throw Error(driveError);
      driveWrites.push(state.db);
      driveOptions.push(options);
      return "encrypted-snapshot.json";
    }};
  let manager = createBackupManager(options);
  return {
    get manager() { return manager; },
    restart() { manager = createBackupManager(options); },
    data, alarms, downloads, requests, driveWrites, driveOptions, library, blobContents, released,
    now: value => clock = at(value),
    permission: value => permission = value,
    permissionDelay: value => permissionDelay = value,
    downloadError: value => downloadError = value,
    driveError: value => driveError = value,
    immediate: value => immediate = value
  };
}
const daily = (extra = {}) => ({name: "Daily copy", kind: "daily", destination: "local", enabled: true, times: ["08:30"], ...extra});

test("overwrite reuses its schedule filename across runs, edits and restart, with distinct slots per schedule", async () => {
  const w = setup();
  w.immediate(true);
  const saved = await w.manager.save(daily({mode: "overwrite"}));
  const first = await w.manager.runNow(saved.id);
  assert.equal(first.mode, "overwrite");
  assert.equal(w.requests[0].conflictAction, "overwrite");
  assert.equal(w.requests[0].filename, `Tab Harbor Backups/TabHarbor-latest-${saved.id}.json`);
  w.now("2026-12-06T08:05:00");
  await w.manager.save(daily({id: saved.id, name: "Renamed copy", mode: "overwrite", times: ["09:00"]}));
  w.restart();
  const second = await w.manager.runNow(saved.id);
  assert.notEqual(first.id, second.id);
  assert.equal(w.requests[1].filename, w.requests[0].filename);
  assert.equal(w.requests[1].conflictAction, "overwrite");
  const another = await w.manager.save(daily({mode: "overwrite"}));
  await w.manager.runNow(another.id);
  assert.notEqual(w.requests[2].filename, w.requests[0].filename);
});

test("legacy schedules and separate mode keep unique filenames, including after switching from overwrite", async () => {
  const w = setup();
  w.immediate(true);
  const saved = await w.manager.save(daily());
  delete w.data.backupSettings.schedules[0].mode;
  await w.manager.runNow(saved.id);
  await w.manager.runNow(saved.id);
  assert.notEqual(w.requests[0].filename, w.requests[1].filename);
  assert.equal(w.data.backupSettings.history[0].mode, "separate");
  assert.ok(w.requests.every(x => x.conflictAction === "uniquify"));
  await w.manager.save(daily({id: saved.id, mode: "overwrite"}));
  await w.manager.runNow(saved.id);
  const stableName = w.requests[2].filename;
  await w.manager.save(daily({id: saved.id, mode: "separate"}));
  await w.manager.runNow(saved.id);
  assert.notEqual(w.requests[3].filename, stableName);
  assert.equal(w.requests[3].conflictAction, "uniquify");
  assert.equal(w.data.backupSettings.history.find(x => x.mode === "overwrite").fileName, stableName);
});

test("overwrite recovery matches this run's Blob URL instead of an earlier completed download with the same name", async () => {
  const w = setup();
  w.immediate(true);
  const saved = await w.manager.save(daily({mode: "overwrite"}));
  await w.manager.runNow(saved.id);
  w.now("2026-12-06T08:10:00");
  w.immediate(false);
  await w.manager.runNow(saved.id);
  const pending = w.data.backupSettings.history[0];
  pending.downloadId = null;
  assert.equal(w.requests[1].filename, w.requests[0].filename);
  w.restart();
  await w.manager.tick();
  assert.equal(w.data.backupSettings.history[0].status, "running");
  assert.equal(w.data.backupSettings.history[0].downloadId, 2);
  w.downloads.get(2).state = "complete";
  await w.manager.downloadChanged({id: 2, state: {current: "complete"}});
  assert.equal(w.data.backupSettings.history[0].status, "success");
});

test("an overwrite interrupted before download creation cannot be confirmed by an old file", async () => {
  const w = setup();
  w.immediate(true);
  const saved = await w.manager.save(daily({mode: "overwrite"}));
  await w.manager.runNow(saved.id);
  w.now("2026-12-06T08:10:00");
  w.immediate(false);
  await w.manager.runNow(saved.id);
  w.downloads.delete(2);
  const pending = w.data.backupSettings.history[0];
  pending.downloadId = null;
  delete pending.blobUrl;
  w.restart();
  await w.manager.tick();
  assert.equal(w.data.backupSettings.history[0].status, "error");
  assert.equal(w.data.backupSettings.schedules[0].lastSuccess, at("2026-12-06T08:00:00"));
});

test("Drive backup callbacks receive the selected mode and stable schedule identity", async () => {
  const w = setup();
  w.library.cloud = {mode: "bridge", key: "key"};
  const saved = await w.manager.save(daily({destination: "drive", mode: "overwrite"}));
  await w.manager.runNow(saved.id);
  assert.deepEqual(w.driveOptions[0], {mode: "overwrite", scheduleId: saved.id});
  delete w.data.backupSettings.schedules[0].mode;
  await w.manager.runNow(saved.id);
  assert.deepEqual(w.driveOptions[1], {mode: "separate", scheduleId: saved.id});
});

test("saving schedules persists the next alarm and refuses ungranted downloads permission", async () => {
  const w = setup();
  w.permission(false);
  await assert.rejects(w.manager.save(daily()), /permission/i);
  assert.equal(w.data.backupSettings, undefined);
  w.permission(true);
  const saved = await w.manager.save(daily());
  assert.equal(saved.nextRun, at("2026-12-06T08:30:00"));
  assert.equal(w.alarms.get(BACKUP_ALARM).scheduledTime, saved.nextRun);
  assert.equal(w.data.backupSettings.schedules.length, 1);
  assert.equal(w.requests.length, 0);
});

test("due local backups contain a restorable library and count success only after completion", async () => {
  const w = setup(), saved = await w.manager.save(daily());
  w.library.cloud = {key: "secret key", token: "secret token"};
  w.now("2026-12-06T08:31:00");
  await w.manager.tick();
  assert.equal(w.requests.length, 1);
  assert.equal(w.requests[0].saveAs, false);
  assert.equal(w.requests[0].conflictAction, "uniquify");
  assert.match(w.requests[0].filename, /^Tab Harbor Backups\/TabHarbor-.*\.json$/);
  assert.match(w.requests[0].url, /^blob:/);
  assert.ok(!w.requests[0].url.includes("notes"));
  const exported = JSON.parse(w.blobContents.get(w.requests[0].url));
  assert.deepEqual(M.validate(exported), w.library.db);
  assert.ok(!JSON.stringify(exported).includes("secret"));
  const schedule = () => w.data.backupSettings.schedules.find(x => x.id === saved.id);
  assert.equal(schedule().lastSuccess, 0);
  assert.equal(schedule().nextRun, at("2026-12-07T08:30:00"));
  assert.equal(w.data.backupSettings.history[0].status, "running");
  await w.manager.tick();
  assert.equal(w.requests.length, 1);
  w.downloads.get(1).state = "complete";
  await w.manager.downloadChanged({id: 1, state: {current: "complete"}});
  assert.equal(w.data.backupSettings.history[0].status, "success");
  assert.equal(schedule().lastSuccess, at("2026-12-06T08:31:00"));
  assert.deepEqual(w.released, [w.requests[0].url]);
});

test("missed calendar times coalesce to one current snapshot and recreate a lost alarm", async () => {
  const w = setup();
  await w.manager.save(daily({times: ["08:30", "17:00"]}));
  w.alarms.clear();
  w.now("2026-12-09T20:00:00");
  w.restart();
  await w.manager.tick();
  assert.equal(w.requests.length, 1);
  assert.equal(w.data.backupSettings.schedules[0].nextRun, at("2026-12-10T08:30:00"));
  assert.ok(w.alarms.has(BACKUP_ALARM));
});

test("an already completed small download is recognized without waiting for its event", async () => {
  const w = setup();
  w.immediate(true);
  await w.manager.save(daily());
  w.now("2026-12-06T08:30:00");
  await w.manager.tick();
  assert.equal(w.data.backupSettings.history[0].status, "success");
  assert.equal(w.data.backupSettings.schedules[0].lastSuccess, at("2026-12-06T08:30:00"));
});

test("restart reconciles a completed download even if its ID was not persisted", async () => {
  const w = setup();
  await w.manager.save(daily());
  w.now("2026-12-06T08:30:00");
  await w.manager.tick();
  w.data.backupSettings.history[0].downloadId = null;
  w.downloads.get(1).state = "complete";
  w.restart();
  await w.manager.tick();
  assert.equal(w.requests.length, 1);
  assert.equal(w.data.backupSettings.history[0].status, "success");
  assert.equal(w.data.backupSettings.schedules[0].lastSuccess, at("2026-12-06T08:30:00"));
});

test("interrupted downloads surface failure, retry after five minutes, and retain the original occurrence", async () => {
  const w = setup();
  await w.manager.save(daily());
  w.now("2026-12-06T08:30:00");
  await w.manager.tick();
  Object.assign(w.downloads.get(1), {state: "interrupted", error: "FILE_NO_SPACE"});
  await w.manager.downloadChanged({id: 1, state: {current: "interrupted"}, error: {current: "FILE_NO_SPACE"}});
  const failed = w.data.backupSettings.schedules[0];
  assert.equal(failed.lastSuccess, 0);
  assert.match(failed.error, /FILE_NO_SPACE/);
  assert.equal(failed.retryAt, at("2026-12-06T08:35:00"));
  w.now("2026-12-06T08:34:00");
  await w.manager.tick();
  assert.equal(w.requests.length, 1);
  w.immediate(true);
  w.now("2026-12-06T08:35:00");
  await w.manager.tick();
  assert.equal(w.requests.length, 2);
  assert.equal(w.data.backupSettings.history[0].scheduledFor, at("2026-12-06T08:30:00"));
  assert.equal(w.data.backupSettings.schedules[0].retryAt, null);
  assert.equal(w.data.backupSettings.schedules[0].error, "");
});

test("unavailable Drive has bounded retries without completing a failed one-time backup", async () => {
  const w = setup();
  w.library.cloud = {mode: "bridge", key: "key"};
  await w.manager.save({name: "One time", destination: "drive", enabled: true, kind: "once", onceAt: at("2026-12-06T08:30:00")});
  w.driveError("Drive unavailable");
  for (const time of ["08:30:00", "08:35:00", "08:45:00", "09:00:00"]) {
    w.now("2026-12-06T" + time);
    await w.manager.tick();
  }
  const state = w.data.backupSettings;
  assert.equal(state.history.length, 3);
  assert.equal(state.schedules[0].completed, false);
  assert.equal(state.schedules[0].lastSuccess, 0);
  assert.equal(state.schedules[0].retryAt, null);
  assert.match(state.schedules[0].error, /Drive unavailable/);
  assert.equal(state.schedules[0].enabled, false);
  assert.equal(state.schedules[0].exhausted, true);
  w.driveError("");
  await w.manager.runNow(state.schedules[0].id);
  assert.equal(w.data.backupSettings.schedules[0].exhausted, true);
  assert.equal(w.data.backupSettings.schedules[0].enabled, false);
});

test("Drive completion records success and completes a one-time rule", async () => {
  const w = setup();
  w.library.cloud = {mode: "folder", key: "key"};
  await w.manager.save({name: "One time", destination: "drive", enabled: true, kind: "once", onceAt: at("2026-12-06T08:30:00")});
  w.now("2026-12-06T08:30:00");
  await w.manager.tick();
  assert.equal(w.driveWrites.length, 1);
  assert.deepEqual(w.driveWrites[0], w.library.db);
  assert.equal(w.data.backupSettings.schedules[0].completed, true);
  assert.equal(w.data.backupSettings.schedules[0].enabled, false);
  assert.equal(w.data.backupSettings.history[0].fileName, "encrypted-snapshot.json");
});

test("a pending old job cannot overwrite an edited schedule or recreate a deleted one", async () => {
  const w = setup(), saved = await w.manager.save(daily());
  w.now("2026-12-06T08:30:00");
  await w.manager.tick();
  await w.manager.save({...daily({times: ["19:00"]}), id: saved.id});
  const revision = w.data.backupSettings.schedules[0].revision;
  w.downloads.get(1).state = "complete";
  await w.manager.downloadChanged({id: 1, state: {current: "complete"}});
  assert.equal(w.data.backupSettings.schedules[0].revision, revision);
  assert.equal(w.data.backupSettings.schedules[0].nextRun, at("2026-12-06T19:00:00"));
  assert.equal(w.data.backupSettings.schedules[0].lastSuccess, 0);
  await w.manager.runNow(saved.id);
  await w.manager.remove(saved.id);
  w.downloads.get(2).state = "complete";
  await w.manager.downloadChanged({id: 2, state: {current: "complete"}});
  assert.equal(w.data.backupSettings.schedules.length, 0);
  assert.equal(w.data.backupSettings.history[0].status, "success");
});

test("manual runs do not consume the planned occurrence and pause/resume chooses future time", async () => {
  const w = setup(), saved = await w.manager.save(daily());
  w.immediate(true);
  await w.manager.runNow(saved.id);
  assert.equal(w.data.backupSettings.schedules[0].nextRun, at("2026-12-06T08:30:00"));
  await w.manager.toggle(saved.id, false);
  w.now("2026-12-07T10:00:00");
  await w.manager.tick();
  assert.equal(w.requests.length, 1);
  await w.manager.toggle(saved.id, true);
  assert.equal(w.data.backupSettings.schedules[0].nextRun, at("2026-12-08T08:30:00"));
});

test("revoked download permission pauses local schedules and reports a recoverable error", async () => {
  const w = setup();
  await w.manager.save(daily());
  w.permission(false);
  w.now("2026-12-06T08:30:00");
  await w.manager.tick();
  assert.equal(w.requests.length, 0);
  assert.equal(w.data.backupSettings.schedules[0].enabled, false);
  assert.match(w.data.backupSettings.schedules[0].error, /permission/i);
  assert.equal(w.data.backupSettings.schedules[0].lastSuccess, 0);
});

test("Drive schedules require an existing connection only when enabled or run", async () => {
  const w = setup();
  await assert.rejects(w.manager.save(daily({destination: "drive"})), /connect.*drive/i);
  const saved = await w.manager.save(daily({destination: "drive", enabled: false}));
  await assert.rejects(w.manager.toggle(saved.id, true), /connect.*drive/i);
  await assert.rejects(w.manager.runNow(saved.id), /connect.*drive/i);
  assert.equal(w.data.backupSettings.schedules[0].enabled, false);
});

test("schedule deletion and invalid updates leave unrelated records intact", async () => {
  const w = setup();
  const a = await w.manager.save(daily()), b = await w.manager.save(daily({name: "Evening", times: ["20:00"]}));
  await assert.rejects(w.manager.save({...daily(), id: a.id, times: ["25:00"]}));
  await assert.rejects(w.manager.remove("missing"));
  await w.manager.remove(a.id);
  assert.equal(w.data.backupSettings.schedules.length, 1);
  assert.equal(w.data.backupSettings.schedules[0].id, b.id);
  assert.equal(w.alarms.get(BACKUP_ALARM).scheduledTime, at("2026-12-06T20:00:00"));
});

test("an API rejection never reports success and retains tomorrow's recurring occurrence", async () => {
  const w = setup();
  await w.manager.save(daily());
  w.downloadError("Download blocked by browser");
  w.now("2026-12-06T08:30:00");
  await w.manager.tick();
  assert.equal(w.data.backupSettings.history[0].status, "error");
  assert.equal(w.data.backupSettings.schedules[0].lastSuccess, 0);
  assert.equal(w.data.backupSettings.schedules[0].nextRun, at("2026-12-07T08:30:00"));
});

test("a pending download polls gently even after its next normal occurrence becomes overdue", async () => {
  const w = setup();
  await w.manager.save(daily());
  w.now("2026-12-06T08:30:00");
  await w.manager.tick();
  w.now("2026-12-07T08:31:00");
  await w.manager.tick();
  assert.equal(w.requests.length, 1);
  assert.equal(w.alarms.get(BACKUP_ALARM).scheduledTime, at("2026-12-07T08:33:00"));
});

test("a one-time deadline crossed during async save validation remains due for catch-up", async () => {
  const w = setup();
  w.permissionDelay(2000);
  const saved = await w.manager.save({kind: "once", name: "Soon", enabled: true, destination: "local", onceAt: at("2026-12-06T08:00:01")});
  assert.equal(saved.nextRun, at("2026-12-06T08:00:01"));
  await w.manager.tick();
  assert.equal(w.requests.length, 1);
});

test("westward timezone travel preserves the next nominal time instead of running early", async () => {
  const w = setup();
  w.now("2026-12-06T20:00:00");
  await w.manager.save(daily({times: ["09:00"]}));
  process.env.TZ = "America/Los_Angeles";
  try {
    w.now("2026-12-07T15:00:00"); // 07:00 Pacific, before the intended 09:00.
    await w.manager.tick();
    assert.equal(w.requests.length, 0);
    assert.equal(w.data.backupSettings.schedules[0].nextRun, at("2026-12-07T17:00:00"));
    w.now("2026-12-07T17:00:00");
    await w.manager.tick();
    assert.equal(w.requests.length, 1);
  } finally { process.env.TZ = "UTC"; }
});

test("timezone travel still catches up a genuinely missed nominal calendar date", async () => {
  const w = setup();
  w.now("2026-12-06T20:00:00");
  await w.manager.save(daily({times: ["09:00"]}));
  process.env.TZ = "America/Los_Angeles";
  try {
    w.now("2026-12-08T18:00:00"); // Tuesday 10:00, after Monday's missed 09:00.
    await w.manager.tick();
    assert.equal(w.requests.length, 1);
    assert.equal(w.data.backupSettings.schedules[0].nextRun, at("2026-12-09T17:00:00"));
  } finally { process.env.TZ = "UTC"; }
});
