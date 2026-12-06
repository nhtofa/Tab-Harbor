import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../model.js";
import { renderBackupSchedules } from "../backup-ui.js";

class Element {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = {};
    this.listeners = {};
    this.dataset = {};
    this.style = {};
    this.classList = {add() {}, remove() {}};
    this.value = "";
    this.hidden = false;
  }
  append(...children) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }
  replaceChildren(...children) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.append(...children);
  }
  prepend(child) {
    child.parent = this;
    this.children.unshift(child);
  }
  replaceWith(next) {
    const index = this.parent.children.indexOf(this);
    this.parent.children[index] = next;
    next.parent = this.parent;
    this.parent = null;
  }
  setAttribute(key, value) { this.attributes[key] = value; }
  addEventListener(name, listener) { this.listeners[name] = listener; }
  focus() {}
  querySelector() { return null; }
  showModal() { this.open = true; }
  close() {
    this.open = false;
    this.listeners.close?.();
  }
  click() { if (!this.disabled) this.listeners.click?.({target: this}); }
  get isConnected() { return this.parent ? this.parent.isConnected : this.tagName === "BODY"; }
  get textContent() { return this.text ?? this.children.map(child => child.textContent).join(""); }
  set textContent(value) { this.text = value; }
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const elements = root => [root, ...root.children.flatMap(elements)];
function find(root, predicate) {
  const node = elements(root).find(predicate);
  assert.ok(node, "expected element to be present");
  return node;
}
const findButton = (root, text) => find(root, n => n.tagName === "BUTTON" && n.textContent === text);
const field = (root, name) => find(root, n => n.name === name);
const alertText = root => find(root, n => n.attributes.role === "alert").textContent;
function set(control, value, event = "change") {
  control.value = value;
  control.listeners[event]?.({target: control});
}
function visible(control) {
  for (let node = control; node; node = node.parent) if (node.hidden) return false;
  return true;
}

function fixture({schedules = [], history = [], cloud = null, allow = true, send} = {}) {
  const messages = [], permissions = [], dialog = new Element("dialog");
  const body = new Element("body");
  let refreshes = 0;
  globalThis.document = {createElement: tag => new Element(tag)};
  globalThis.chrome = {
    permissions: {
      request(options) {
        permissions.push(options);
        return Promise.resolve(allow);
      }
    },
    runtime: {
      async sendMessage(message) {
        messages.push(message);
        return send ? send(message) : {ok: true};
      }
    }
  };
  const state = {cloud, backupSettings: {schedules, history}};
  const root = renderBackupSchedules({
    state,
    refresh: async () => { refreshes++; },
    modal(title, nodes, actions) {
      dialog.title = title;
      dialog.replaceChildren(...nodes, ...actions);
      dialog.open = true;
    },
    close: () => { dialog.open = false; }
  });
  body.append(root, dialog);
  return {root, dialog, messages, permissions, state, refreshes: () => refreshes};
}

test("the editor switches recurrence fields and saves selected weekdays and distinct times in a paused schedule", async () => {
  const {root, dialog, messages, permissions, refreshes} = fixture();
  findButton(root, "Add schedule").click();
  const kind = field(dialog, "kind");
  assert.equal(field(dialog, "enabled").checked, false);
  assert.equal(visible(field(dialog, "time")), true);
  assert.equal(visible(field(dialog, "weekday")), false);
  assert.equal(visible(field(dialog, "monthDay")), false);
  assert.equal(visible(field(dialog, "every")), false);
  assert.equal(visible(field(dialog, "onceAt")), false);
  set(field(dialog, "name"), "  Work backup  ");
  set(kind, "weekly");
  assert.equal(visible(field(dialog, "weekday")), true);
  const weekdays = elements(dialog).filter(node => node.name === "weekday");
  for (const day of weekdays) day.checked = [1, 5].includes(Number(day.value));
  set(field(dialog, "time"), "17:30", "input");
  findButton(dialog, "Add time").click();
  set(elements(dialog).filter(node => node.name === "time").at(-1), "09:00", "input");
  findButton(dialog, "Add time").click();
  set(elements(dialog).filter(node => node.name === "time").at(-1), "09:00", "input");
  assert.match(dialog.textContent, /Next occurrence/);
  findButton(dialog, "Save schedule").click();
  await settle();
  assert.deepEqual(messages, [{op: "backupScheduleSave", schedule: {
    name: "Work backup", enabled: false, destination: "local", kind: "weekly", mode: "separate",
    times: ["09:00", "17:30"], weekdays: [1, 5]
  }}]);
  assert.deepEqual(permissions, []);
  assert.equal(dialog.open, false);
  assert.equal(refreshes(), 1);
});

test("an enabled local save requests permission inside the click and denial leaves form edits intact", async () => {
  const {root, dialog, messages, permissions, refreshes} = fixture({allow: false});
  findButton(root, "Add schedule").click();
  const name = field(dialog, "name");
  set(name, "Keep this name");
  set(field(dialog, "mode"), "overwrite");
  field(dialog, "enabled").checked = true;
  findButton(dialog, "Save schedule").click();
  assert.deepEqual(permissions, [{permissions: ["downloads"]}]);
  await settle();
  assert.match(alertText(dialog), /downloads permission/i);
  assert.equal(dialog.open, true);
  assert.equal(name.value, "Keep this name");
  assert.equal(field(dialog, "mode").value, "overwrite");
  assert.deepEqual(messages, []);
  assert.equal(refreshes(), 0);
});

test("the editor handles monthly, interval and one-time fields and validates disconnected Drive", async () => {
  const {root, dialog, messages, permissions, state} = fixture();
  findButton(root, "Add schedule").click();
  const kind = field(dialog, "kind");
  set(kind, "monthly");
  assert.equal(visible(field(dialog, "time")), true);
  assert.equal(visible(field(dialog, "monthDay")), true);
  set(kind, "interval");
  assert.equal(visible(field(dialog, "time")), false);
  assert.equal(visible(field(dialog, "startAt")), true);
  assert.equal(field(dialog, "startAt").type, "datetime-local");
  set(kind, "once");
  const once = field(dialog, "onceAt");
  assert.equal(once.type, "datetime-local");
  assert.equal(visible(once), true);
  assert.equal(visible(field(dialog, "startAt")), false);
  set(once, "2099-05-09T19:45", "input");
  set(field(dialog, "destination"), "drive");
  field(dialog, "enabled").checked = true;
  findButton(dialog, "Save schedule").click();
  await settle();
  assert.match(alertText(dialog), /connect Google Drive/i);
  assert.equal(dialog.open, true);
  assert.deepEqual(messages, []);
  state.cloud = {mode: "folder"};
  findButton(dialog, "Save schedule").click();
  await settle();
  assert.deepEqual(messages, [{op: "backupScheduleSave", schedule: {
    name: "Backup", enabled: true, destination: "drive", kind: "once", mode: "separate", onceAt: new Date(2099, 4, 9, 19, 45).getTime()
  }}]);
  assert.deepEqual(permissions, []);
});

test("a disconnected Drive schedule can be saved paused", async () => {
  const {root, dialog, messages, permissions} = fixture();
  findButton(root, "Add schedule").click();
  set(field(dialog, "destination"), "drive");
  findButton(dialog, "Save schedule").click();
  await settle();
  assert.deepEqual(messages, [{op: "backupScheduleSave", schedule: {
    name: "Backup", enabled: false, destination: "drive", kind: "daily", mode: "separate", times: ["09:00"]
  }}]);
  assert.deepEqual(permissions, []);
  assert.equal(dialog.open, false);
});

test("existing schedules display outcomes and provide edit, pause, resume, run and confirmed deletion", async () => {
  const schedule = {
    id: "local", name: "<b>Weekly library</b>", kind: "daily", times: ["08:00"],
    destination: "local", enabled: true, nextRun: 1882861200000, lastSuccess: 1882774800000,
    error: "Interrupted download", retryAt: 1882861500000
  };
  const {root, dialog, messages, permissions} = fixture({
    schedules: [schedule, {...schedule, id: "paused", name: "Paused backup", enabled: false}],
    history: [
      {name: schedule.name, destination: "local", status: "running", startedAt: 1882861200000, finishedAt: 0},
      {name: schedule.name, destination: "local", status: "error", error: "Chrome stopped the download", startedAt: 1882774800000}
    ]
  });
  for (const text of [schedule.name, "Next run", "Last success", "Interrupted download", "Retry", "Chrome stopped the download"]) {
    assert.ok(root.textContent.includes(text), text);
  }
  const startDate = new Date(1882861200000).toLocaleString([], {dateStyle: "medium", timeStyle: "short"});
  assert.ok(root.textContent.includes("In progress · Local JSON file · Separate files · " + startDate));
  assert.match(root.textContent, /Local timezone/);
  findButton(root, "Edit").click();
  assert.equal(field(dialog, "name").value, schedule.name);
  assert.equal(field(dialog, "mode").value, "separate");
  field(dialog, "enabled").checked = false;
  findButton(dialog, "Save schedule").click();
  await settle();
  assert.deepEqual(messages.shift(), {op: "backupScheduleSave", schedule: {
    id: "local", name: schedule.name, kind: "daily", times: ["08:00"], destination: "local", mode: "separate", enabled: false
  }});
  findButton(root, "Pause").click();
  await settle();
  assert.deepEqual(messages.shift(), {op: "backupScheduleToggle", id: "local", enabled: false});
  assert.deepEqual(permissions, []);
  findButton(root, "Resume").click();
  assert.equal(permissions.length, 1);
  await settle();
  assert.deepEqual(messages.shift(), {op: "backupScheduleToggle", id: "paused", enabled: true});
  findButton(root, "Run now").click();
  assert.equal(permissions.length, 2);
  await settle();
  assert.deepEqual(messages.shift(), {op: "backupScheduleRun", id: "local"});
  findButton(root, "Delete").click();
  assert.deepEqual(messages, []);
  findButton(dialog, "Delete schedule").click();
  await settle();
  assert.deepEqual(messages, [{op: "backupScheduleDelete", id: "local"}]);
});

test("new schedules default to separate files and can save overwrite mode with a clear explanation", async () => {
  const {root, dialog, messages, permissions} = fixture();
  findButton(root, "Add schedule").click();
  const mode = field(dialog, "mode");
  assert.equal(mode.value, "separate");
  assert.match(dialog.textContent, /Separate files — keep every backup/);
  assert.match(dialog.textContent, /Overwrite — keep one current backup/);
  assert.match(dialog.textContent, /new dated backup file/);
  set(mode, "overwrite");
  assert.match(dialog.textContent, /one current file for this schedule/);
  assert.match(dialog.textContent, /Switching modes keeps existing backup files/);
  field(dialog, "enabled").checked = true;
  findButton(dialog, "Save schedule").click();
  assert.deepEqual(permissions, [{permissions: ["downloads"]}]);
  await settle();
  assert.equal(messages[0].schedule.mode, "overwrite");
  assert.equal(messages[0].schedule.enabled, true);
});

test("editing preserves overwrite mode and displays each run's mode independently of the current schedule", async () => {
  const schedule = {id: "current", name: "Latest copy", kind: "daily", destination: "local", times: ["09:00"], mode: "overwrite"};
  const {root, dialog, messages} = fixture({
    schedules: [schedule],
    history: [
      {name: "Latest copy", destination: "local", mode: "overwrite", status: "success", startedAt: 1882861200000},
      {name: "Earlier copy", destination: "local", mode: "separate", status: "success", startedAt: 1882774800000}
    ]
  });
  assert.match(root.textContent, /Local JSON file · Overwrite · Daily at 09:00/);
  assert.match(root.textContent, /Succeeded · Local JSON file · Overwrite/);
  assert.match(root.textContent, /Succeeded · Local JSON file · Separate files/);
  findButton(root, "Edit").click();
  assert.equal(field(dialog, "mode").value, "overwrite");
  set(field(dialog, "name"), "Renamed latest copy");
  findButton(dialog, "Save schedule").click();
  await settle();
  assert.equal(messages[0].schedule.id, "current");
  assert.equal(messages[0].schedule.mode, "overwrite");
  findButton(root, "Edit").click();
  set(field(dialog, "mode"), "separate");
  findButton(dialog, "Save schedule").click();
  await settle();
  assert.equal(messages[1].schedule.mode, "separate");
});

test("only Drive bridge overwrite mode shows the deployment update guidance", () => {
  const {root, dialog, state} = fixture({cloud: {mode: "bridge"}});
  findButton(root, "Add schedule").click();
  const hint = find(dialog, n => n.className === "hint backup-bridge-hint");
  assert.equal(visible(hint), false);
  set(field(dialog, "destination"), "drive");
  assert.equal(visible(hint), false);
  set(field(dialog, "mode"), "overwrite");
  assert.equal(visible(hint), true);
  assert.match(hint.textContent, /Code\.gs.*redeploy/i);
  set(field(dialog, "destination"), "local");
  assert.equal(visible(hint), false);
  state.cloud = {mode: "folder"};
  set(field(dialog, "destination"), "drive");
  assert.equal(visible(hint), false);
});

test("run now checks local permission and Drive connection before sending a request", async () => {
  const local = {id: "local", name: "Local", kind: "daily", times: ["08:00"], destination: "local"};
  const drive = {...local, id: "drive", destination: "drive"};
  const {root, messages, permissions, state} = fixture({schedules: [local, drive], allow: false});
  const [runLocal, runDrive] = elements(root).filter(n => n.tagName === "BUTTON" && n.textContent === "Run now");
  runLocal.click();
  assert.equal(permissions.length, 1);
  await settle();
  assert.match(alertText(root), /downloads permission/i);
  runDrive.click();
  await settle();
  assert.match(alertText(root), /connect Google Drive/i);
  assert.deepEqual(messages, []);
  state.cloud = {mode: "bridge"};
  runDrive.click();
  await settle();
  assert.deepEqual(messages, [{op: "backupScheduleRun", id: "drive"}]);
  assert.equal(permissions.length, 1);
});

test("a saved request finishing late preserves a newly opened editor", async () => {
  let complete;
  const pending = new Promise(resolve => { complete = resolve; });
  const {root, dialog, messages, refreshes} = fixture({send: () => pending});
  findButton(root, "Add schedule").click();
  findButton(dialog, "Save schedule").click();
  await settle();
  assert.equal(messages.length, 1);
  dialog.open = false;
  findButton(root, "Add schedule").click();
  const name = field(dialog, "name");
  set(name, "Another schedule");
  complete({ok: true});
  await settle();
  assert.equal(dialog.open, true);
  assert.equal(name.value, "Another schedule");
  assert.equal(refreshes(), 1);
});

test("completed one-time schedules can run manually and show no success date before a completed backup", async () => {
  const {root, messages, permissions} = fixture({schedules: [{
    id: "once", name: "One-time backup", kind: "once", onceAt: 1820000000000, enabled: false,
    destination: "local", completed: true, nextRun: null, lastSuccess: 0
  }]});
  const lastSuccess = find(root, n => n.tagName === "DT" && n.textContent === "Last success");
  assert.equal(lastSuccess.parent.children[1].textContent, "—");
  assert.match(root.textContent, /Completed/);
  assert.match(root.textContent, /choose a future date/);
  assert.equal(findButton(root, "Resume").disabled, true);
  findButton(root, "Run now").click();
  assert.equal(permissions.length, 1);
  await settle();
  assert.deepEqual(messages, [{op: "backupScheduleRun", id: "once"}]);
});

test("a one-time schedule that used all retries needs a new date even after a successful manual run", () => {
  const {root} = fixture({schedules: [{
    id: "once", name: "One-time backup", kind: "once", onceAt: 1882861200000,
    destination: "local", enabled: false, exhausted: true, nextRun: null, lastSuccess: 1882861500000
  }]});
  assert.match(root.textContent, /Needs a new date/);
  assert.match(root.textContent, /choose a future date/);
  assert.equal(findButton(root, "Resume").disabled, true);
  assert.equal(Boolean(findButton(root, "Run now").disabled), false);
});

test("Desk refreshes backup status after a dialog closes or saves without losing Preferences edits", async () => {
  const body = new Element("body");
  const nodes = Object.fromEntries([
    "dialog", "dialog-body", "page", "crumb", "navigation", "tools", "save", "toast", "drawer", "sidebar",
    "drawer-open", "drawer-close", "jump", "jump-key", "skip", "capture-options"
  ].map(id => {
    const node = new Element(["dialog", "drawer"].includes(id) ? "dialog" : "div");
    node.id = id;
    return [id, node];
  }));
  body.append(...Object.values(nodes).filter(node => node !== nodes["dialog-body"]));
  nodes.dialog.append(nodes["dialog-body"]);
  nodes.sidebar.parentElement = body;
  const state = {db: M.blank(), prefs: M.defaults, cloud: null, status: {}, dirty: false};
  const windowEvents = {};
  let storageChanged;
  globalThis.document = {
    querySelector: q => elements(body).find(node => q === "#" + node.id),
    createElement: tag => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
    documentElement: new Element("html"),
    addEventListener() {}
  };
  globalThis.window = {scrollTo() {}, addEventListener: (key, handler) => { windowEvents[key] = handler; }};
  globalThis.location = {hash: "#settings"};
  globalThis.matchMedia = () => ({matches: false, addEventListener() {}});
  globalThis.chrome = {
    runtime: {sendMessage: async ({op, schedule}) => {
      if (op === "state") return {ok: true, value: state};
      if (op === "backupScheduleSave") state.backupSettings.schedules.push({...schedule, id: "saved"});
      return {ok: true};
    }},
    storage: {local: {get: async () => ({})}, onChanged: {addListener: listener => { storageChanged = listener; }}}
  };
  await import("../desk.js?backup-ui");
  await settle();
  const getPanel = () => document.querySelector("#backup-schedules");
  const original = getPanel();
  const exclusions = find(nodes.page, n => n.tagName === "TEXTAREA");
  exclusions.value = "unsaved.example";
  findButton(original, "Add schedule").click();
  const draft = field(nodes.dialog, "name");
  draft.value = "Unsaved schedule";
  set(field(nodes.dialog, "mode"), "overwrite");
  storageChanged({backupSettings: {newValue: {
    schedules: [{id: "new", name: "From another tab", kind: "daily", times: ["08:00"], destination: "local"}], history: []
  }}}, "local");
  assert.equal(getPanel(), original);
  assert.equal(draft.value, "Unsaved schedule");
  assert.equal(field(nodes.dialog, "mode").value, "overwrite");
  nodes.dialog.close();
  assert.notEqual(getPanel(), original);
  assert.match(getPanel().textContent, /From another tab/);
  assert.equal(find(nodes.page, n => n.tagName === "TEXTAREA").value, "unsaved.example");

  findButton(getPanel(), "Add schedule").click();
  field(nodes.dialog, "name").value = "Saved in Preferences";
  findButton(nodes.dialog, "Save schedule").click();
  await settle();
  assert.equal(nodes.dialog.open, false);
  assert.match(getPanel().textContent, /Saved in Preferences/);
  assert.ok(find(nodes.page, n => n.tagName === "TEXTAREA") === exclusions, "the Preferences input stays mounted");
  assert.equal(exclusions.value, "unsaved.example");

  location.hash = "#drive";
  windowEvents.hashchange();
  assert.match(getPanel().textContent, /From another tab/);
  state.cloud = {mode: "folder", name: "Synced folder"};
  windowEvents.hashchange();
  assert.match(getPanel().textContent, /From another tab/);
});
