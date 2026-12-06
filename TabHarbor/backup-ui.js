import {el, input, label, select, request, say} from "./view.js";
import {normalizeSchedule, nextOccurrence, describeSchedule, MAX_SCHEDULES, MAX_TIMES} from "./backup-schedule.js";

const destinations = [["local", "Local JSON file"], ["drive", "Google Drive"]];
const modes = [["separate", "Separate files — keep every backup"], ["overwrite", "Overwrite — keep one current backup"]];
const kinds = [["daily", "Daily"], ["weekly", "Selected weekdays"], ["monthly", "Monthly"], ["interval", "Every interval"], ["once", "One time"]];
const units = [["minutes", "Minutes"], ["hours", "Hours"], ["days", "Days"], ["weeks", "Weeks"]];
const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const destinationName = value => destinations.find(([key]) => key === value)?.[1] || value;
const modeName = value => value === "overwrite" ? "Overwrite" : "Separate files";
const zoneText = () => "Local timezone · " + Intl.DateTimeFormat().resolvedOptions().timeZone;
const dateText = value => Number.isFinite(value) ? new Date(value).toLocaleString([], {dateStyle: "medium", timeStyle: "short"}) : "—";

function datetimeValue(timestamp) {
  if (!Number.isFinite(timestamp)) return "";
  const date = new Date(timestamp);
  const twoDigits = value => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}T${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

function datetimeField(name, timestamp) {
  const initialValue = datetimeValue(timestamp);
  const control = input(initialValue, "datetime-local");
  control.name = name;
  return {
    control,
    timestamp: () => control.value && control.value === initialValue ? timestamp : new Date(control.value).getTime()
  };
}

function alertRegion() {
  const region = el("p", "", "error backup-alert");
  region.setAttribute("role", "alert");
  return region;
}

function clickButton(text, listener, cls) {
  const control = el("button", text, cls);
  control.type = "button";
  control.addEventListener("click", listener);
  return control;
}

function requestButton(text, prepare, {issue, refresh, done, fields, cls}) {
  const control = clickButton(text, async () => {
    if (control.disabled) return;
    issue.textContent = "";
    control.disabled = true;
    if (fields) fields.disabled = true;
    try {
      const {op, params, downloads} = prepare();
      // Chrome requires this call to remain in the original user gesture.
      if (downloads && !await chrome.permissions.request({permissions: ["downloads"]})) {
        throw Error("Downloads permission is needed for local backups. Allow it and try again.");
      }
      await request(op, params);
      done?.();
      await refresh();
    } catch (error) {
      const message = error.message || String(error);
      issue.textContent = message;
      if (!done && !issue.isConnected) say(message);
    } finally {
      control.disabled = false;
      if (fields) fields.disabled = false;
    }
  }, cls);
  return control;
}

function requireDrive(state, destination) {
  if (destination === "drive" && !state.cloud) throw Error("Connect Google Drive before using it for scheduled backups.");
}

function scheduleEditor({schedule = {}, state, refresh, modal, close}) {
  const fields = el("fieldset", undefined, "backup-editor");
  const name = input(schedule.name || "");
  name.name = "name";
  name.maxLength = 80;
  name.placeholder = "Backup";
  const kind = select(kinds, schedule.kind);
  kind.name = "kind";
  const destination = select(destinations, schedule.destination);
  destination.name = "destination";
  const destinationHint = el("p", "", "hint backup-destination-hint");
  const mode = select(modes, schedule.mode ?? "separate");
  mode.name = "mode";
  const modeHint = el("p", "", "hint backup-mode-hint");
  const bridgeHint = el("p", "For an existing Apps Script connection, update Code.gs and redeploy the web app to support overwrite mode.", "hint backup-bridge-hint");
  const enabled = input("", "checkbox");
  enabled.name = "enabled";
  enabled.checked = schedule.enabled === true;
  const enabledLabel = el("label", undefined, "check");
  enabledLabel.append(enabled, el("span", "Enable this schedule"));
  const preview = el("p", "", "backup-preview");
  preview.setAttribute("role", "status");
  const issue = alertRegion();

  const weekdaysBox = el("fieldset", undefined, "backup-weekdays");
  const weekdays = days.map((day, index) => {
    const check = input(String(index), "checkbox");
    check.name = "weekday";
    check.checked = (schedule.weekdays || []).includes(index);
    const group = el("label", undefined, "check");
    group.append(check, el("span", day));
    return {check, group};
  });
  weekdaysBox.append(el("legend", "Days of the week"), ...weekdays.map(({group}) => group));

  const monthDay = input(String(schedule.monthDay ?? 1), "number");
  monthDay.name = "monthDay";
  monthDay.min = "1";
  monthDay.max = "31";
  const monthlyBox = el("div");
  monthlyBox.append(label("Day of the month", monthDay, "Shorter months use the last day."));

  const every = input(String(schedule.every ?? 1), "number");
  every.name = "every";
  every.min = "1";
  every.max = "10000";
  const unit = select(units, schedule.unit ?? "hours");
  unit.name = "unit";
  const startAt = datetimeField("startAt", schedule.startAt ?? Math.ceil((Date.now() + 3600000) / 60000) * 60000);
  const intervalBox = el("div");
  const intervalFields = el("div", undefined, "backup-interval");
  intervalFields.append(label("Repeat every", every), label("Unit", unit));
  intervalBox.append(intervalFields, label("Start date and time", startAt.control, "Intervals use elapsed time and must be at least 15 minutes."));
  const onceAt = datetimeField("onceAt", schedule.onceAt);
  const onceBox = el("div");
  onceBox.append(label("Backup date and time", onceAt.control));

  const timesBox = el("fieldset", undefined, "backup-times");
  const timesRows = el("div");
  const times = (schedule.times || ["09:00"]).map(timeInput);
  const add = clickButton("Add time", () => {
    if (times.length >= MAX_TIMES) return;
    const control = timeInput("");
    times.push(control);
    renderTimes();
    onChange();
    control.focus();
  });
  timesBox.append(el("legend", "Backup times"), timesRows, add);

  function timeInput(value) {
    const control = input(value, "time");
    control.name = "time";
    control.addEventListener("input", onChange);
    return control;
  }

  function renderTimes() {
    const rows = times.map((control, index) => {
      const row = el("div", undefined, "backup-time");
      const remove = clickButton("Remove", () => {
        times.splice(index, 1);
        renderTimes();
        onChange();
        times[Math.min(index, times.length - 1)]?.focus();
      });
      remove.setAttribute("aria-label", `Remove time ${index + 1}`);
      remove.disabled = times.length === 1;
      row.append(label(`Time ${index + 1}`, control), remove);
      return row;
    });
    timesRows.replaceChildren(...rows);
    add.disabled = times.length >= MAX_TIMES;
  }

  function readSchedule() {
    const raw = {name: name.value, kind: kind.value, destination: destination.value, mode: mode.value, enabled: enabled.checked};
    if (raw.kind === "interval") Object.assign(raw, {every: Number(every.value), unit: unit.value, startAt: startAt.timestamp()});
    else if (raw.kind === "once") raw.onceAt = onceAt.timestamp();
    else {
      raw.times = times.map(control => control.value);
      if (raw.kind === "weekly") raw.weekdays = weekdays.filter(({check}) => check.checked).map(({check}) => Number(check.value));
      if (raw.kind === "monthly") raw.monthDay = Number(monthDay.value);
    }
    return normalizeSchedule(raw);
  }

  function updatePreview() {
    destinationHint.textContent = destination.value === "local"
      ? "JSON files are saved in Chrome’s Downloads / Tab Harbor Backups folder."
      : state.cloud ? "Backups are encrypted before saving to Google Drive." : "Drive backups are encrypted. Connect Google Drive to enable or run them.";
    modeHint.textContent = (mode.value === "overwrite"
      ? "Keeps one current file for this schedule. Each run replaces that file."
      : "Each run creates a new dated backup file.") + " Switching modes keeps existing backup files.";
    bridgeHint.hidden = !(destination.value === "drive" && mode.value === "overwrite" && state.cloud?.mode === "bridge");
    const calendar = ["daily", "weekly", "monthly"].includes(kind.value);
    timesBox.hidden = !calendar;
    weekdaysBox.hidden = kind.value !== "weekly";
    monthlyBox.hidden = kind.value !== "monthly";
    intervalBox.hidden = kind.value !== "interval";
    onceBox.hidden = kind.value !== "once";
    try {
      const next = nextOccurrence(readSchedule());
      preview.textContent = "Next occurrence · " + dateText(next);
    } catch (error) {
      preview.textContent = error.message || String(error);
    }
  }

  function onChange() {
    issue.textContent = "";
    updatePreview();
  }

  for (const control of [kind, destination, mode, enabled, unit, ...weekdays.map(({check}) => check)]) control.addEventListener("change", onChange);
  for (const control of [name, monthDay, every, startAt.control, onceAt.control]) control.addEventListener("input", onChange);
  fields.append(
    label("Name", name), label("Destination", destination), destinationHint, label("Backup mode", mode), modeHint, bridgeHint,
    label("Repeat", kind), enabledLabel,
    weekdaysBox, monthlyBox, timesBox, intervalBox, onceBox, el("p", zoneText(), "hint"), preview, issue
  );
  const save = requestButton("Save schedule", () => {
    const value = readSchedule();
    if (value.enabled) requireDrive(state, value.destination);
    if (schedule.id) value.id = schedule.id;
    return {op: "backupScheduleSave", params: {schedule: value}, downloads: value.enabled && value.destination === "local"};
  }, {issue, refresh, fields, cls: "primary", done: () => { if (fields.isConnected) close(); }});
  fields.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing || event.target.tagName !== "INPUT" || event.target.type === "checkbox") return;
    event.preventDefault();
    save.click();
  });
  renderTimes();
  updatePreview();
  modal(schedule.id ? "Edit backup schedule" : "New backup schedule", [fields], [save]);
  name.focus();
}

function scheduleRow(schedule, {state, refresh, modal, close, issue}) {
  const row = el("li", undefined, "backup-schedule");
  const heading = el("div", undefined, "backup-schedule-heading");
  const status = schedule.exhausted ? "Needs a new date" : schedule.completed ? "Completed" : schedule.enabled ? "Enabled" : "Paused";
  heading.append(el("h3", schedule.name), el("span", status, "muted"));
  const summary = el("p", `${destinationName(schedule.destination)} · ${modeName(schedule.mode)} · ${describeSchedule(schedule)}`, "muted");
  const details = el("dl", undefined, "backup-details");
  const metadata = [["Next run", dateText(schedule.enabled ? schedule.nextRun : null)], ["Last success", dateText(schedule.lastSuccess || null)]];
  if (schedule.retryAt != null) metadata.push(["Retry", dateText(schedule.retryAt)]);
  if (schedule.error) metadata.push(["Last error", schedule.error]);
  for (const [key, value] of metadata) {
    const pair = el("div");
    pair.append(el("dt", key), el("dd", value, key === "Last error" ? "error" : undefined));
    details.append(pair);
  }

  const actions = el("div", undefined, "line");
  const run = requestButton("Run now", () => {
    requireDrive(state, schedule.destination);
    return {op: "backupScheduleRun", params: {id: schedule.id}, downloads: schedule.destination === "local"};
  }, {issue, refresh});
  const edit = clickButton("Edit", () => scheduleEditor({schedule, state, refresh, modal, close}));
  const toggle = requestButton(schedule.enabled ? "Pause" : "Resume", () => {
    const enabled = !schedule.enabled;
    if (enabled) requireDrive(state, schedule.destination);
    return {op: "backupScheduleToggle", params: {id: schedule.id, enabled}, downloads: enabled && schedule.destination === "local"};
  }, {issue, refresh});
  const expired = schedule.kind === "once" && !schedule.enabled && schedule.onceAt <= Date.now();
  toggle.disabled = Boolean(schedule.exhausted || schedule.completed || expired);
  const remove = clickButton("Delete", () => {
    const target = el("p", `Delete the schedule “${schedule.name}”?`);
    const deleteIssue = alertRegion();
    const confirm = requestButton("Delete schedule", () => ({op: "backupScheduleDelete", params: {id: schedule.id}}), {
      issue: deleteIssue, refresh, cls: "danger", done: () => { if (target.isConnected) close(); }
    });
    modal("Delete backup schedule", [target, deleteIssue], [confirm]);
  }, "danger");
  for (const control of [run, edit, toggle, remove]) control.setAttribute("aria-label", `${control.textContent} · ${schedule.name}`);
  actions.append(run, edit, toggle, remove);
  row.append(heading, summary, details, actions);
  if (toggle.disabled) row.append(el("p", "Edit the schedule to choose a future date.", "hint"));
  return row;
}

function renderHistory(history) {
  const section = el("div", undefined, "backup-history");
  section.append(el("h3", "Recent scheduled backup activity"));
  if (!history.length) {
    section.append(el("p", "No backup runs yet.", "muted"));
    return section;
  }
  const list = el("ul", undefined, "backup-history-list");
  list.tabIndex = 0;
  list.setAttribute("aria-label", "Recent backup runs");
  const labels = {running: "In progress", success: "Succeeded", error: "Failed"};
  for (const run of history) {
    const row = el("li");
    row.append(el("b", run.name), el("p", `${labels[run.status]} · ${destinationName(run.destination)} · ${modeName(run.mode)} · ${dateText(run.finishedAt || run.startedAt)}`, "muted"));
    if (run.error) row.append(el("p", run.error, "error"));
    else if (run.status === "success" && run.fileName) row.append(el("p", run.fileName, "hint"));
    list.append(row);
  }
  section.append(list);
  return section;
}

export function renderBackupSchedules({state, refresh, modal, close}) {
  const {schedules = [], history = []} = state.backupSettings || {};
  const section = el("section", undefined, "panel backup-panel");
  section.id = "backup-schedules";
  const heading = el("h2", "Scheduled backups");
  const add = clickButton("Add schedule", () => scheduleEditor({state, refresh, modal, close}), "primary");
  add.disabled = schedules.length >= MAX_SCHEDULES;
  const header = el("div", undefined, "backup-panel-heading");
  header.append(heading, add);
  const issue = alertRegion();
  section.append(header, el("p", "Schedules run on this device while Chrome is open. After a missed run, Tab Harbor backs up the current library when Chrome is available again.", "hint"), el("p", zoneText(), "muted"), issue);
  if (add.disabled) section.append(el("p", `Schedule limit reached (${MAX_SCHEDULES}). Delete a schedule to add another.`, "hint"));
  if (schedules.length) {
    const list = el("ul", undefined, "backup-schedule-list");
    for (const schedule of schedules) list.append(scheduleRow(schedule, {state, refresh, modal, close, issue}));
    section.append(list);
  } else section.append(el("p", "No backup schedules yet.", "muted"));
  section.append(renderHistory(history));
  return section;
}
