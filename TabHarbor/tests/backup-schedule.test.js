import assert from "node:assert/strict";
import test from "node:test";
import {
  describeSchedule,
  MAX_SCHEDULES,
  MAX_TIMES,
  nextOccurrence,
  nextOccurrenceInfo,
  normalizeSchedule
} from "../backup-schedule.js";

process.env.TZ = "Etc/UTC";

const now = Date.parse("2024-01-01T00:00:00Z");
const monthly = {kind: "monthly", destination: "local", monthDay: 31, times: ["08:15"]};
const weekly = {kind: "weekly", destination: "drive", weekdays: [5, 1, 1], times: ["09:00"]};
const daily = {kind: "daily", destination: "local", times: ["17:30", "08:00", "08:00"]};
const interval = {kind: "interval", destination: "local", every: 15, unit: "minutes", startAt: now};
const once = {kind: "once", destination: "drive", onceAt: now + 60_000};

function nextAt(rule, after) {
  return nextOccurrence(normalizeSchedule(rule, now), Date.parse(after));
}

function inTimezone(timezone, check) {
  const original = process.env.TZ;
  process.env.TZ = timezone;
  try {
    check();
  } finally {
    process.env.TZ = original;
  }
}

test("normalization keeps only configuration fields and sorts distinct times and weekdays", () => {
  assert.equal(MAX_SCHEDULES, 20);
  assert.equal(MAX_TIMES, 24);
  assert.deepEqual(normalizeSchedule({
    ...daily,
    name: "  Morning and evening  ",
    enabled: true,
    id: "schedule-id",
    nextRun: now,
    weekdays: [0],
    unrelated: 42
  }, now), {
    name: "Morning and evening",
    enabled: true,
    destination: "local",
    mode: "separate",
    kind: "daily",
    times: ["08:00", "17:30"]
  });
  assert.deepEqual(normalizeSchedule({...weekly, name: "  ", enabled: false}, now), {
    name: "Backup",
    enabled: false,
    destination: "drive",
    mode: "separate",
    kind: "weekly",
    weekdays: [1, 5],
    times: ["09:00"]
  });
  assert.equal(normalizeSchedule({...daily, name: "a".repeat(90)}, now).name.length, 80);
  assert.equal(normalizeSchedule(daily, now).enabled, false);

  const times = Array.from({length: MAX_TIMES}, (_, hour) => `${String(hour).padStart(2, "0")}:00`);
  assert.deepEqual(normalizeSchedule({...daily, times: [...times, "08:00"]}, now).times, times);
  assert.throws(() => normalizeSchedule({...daily, times: [...times, "08:01"]}, now), /24.*times/i);
});

test("backup mode defaults to separate, accepts overwrite, and rejects invalid values", () => {
  assert.equal(normalizeSchedule(daily, now).mode, "separate");
  for (const mode of ["separate", "overwrite"]) {
    assert.equal(normalizeSchedule({...daily, mode}, now).mode, mode);
  }
  for (const mode of [null, "", "other", "OVERWRITE", true, 1]) {
    assert.throws(() => normalizeSchedule({...daily, mode}, now), /backup mode/i);
  }
});

test("validation rejects invalid destination, recurrence, and relevant calendar fields", () => {
  assert.throws(() => normalizeSchedule(null, now), /schedule/i);
  assert.throws(() => normalizeSchedule({...daily, destination: "other"}, now), /destination/i);
  assert.throws(() => normalizeSchedule({...daily, kind: "yearly"}, now), /recurrence/i);
  for (const times of [undefined, "08:00", [], ["8:00"], ["24:00"], ["10:60"], ["10:00\n"], [null]]) {
    assert.throws(() => normalizeSchedule({...daily, times}, now), /time/i);
  }
  for (const weekdays of [undefined, ["1"], [], [-1], [7], [1.5], [undefined]]) {
    assert.throws(() => normalizeSchedule({...weekly, weekdays}, now), /weekday/i);
  }
  for (const monthDay of [undefined, "31", 0, 32, 1.5]) {
    assert.throws(() => normalizeSchedule({...monthly, monthDay}, now), /day/i);
  }
});

test("daily occurrences use the earliest strictly later time on successive calendar days", () => {
  assert.equal(nextAt(daily, "2024-01-31T07:59:59.999Z"), Date.parse("2024-01-31T08:00:00Z"));
  assert.equal(nextAt(daily, "2024-01-31T08:00:00Z"), Date.parse("2024-01-31T17:30:00Z"));
  assert.equal(nextAt(daily, "2024-01-31T17:30:00Z"), Date.parse("2024-02-01T08:00:00Z"));
  assert.equal(nextAt(daily, "2024-12-31T22:00:00Z"), Date.parse("2025-01-01T08:00:00Z"));
});

test("weekly occurrences use selected weekdays, including Sunday zero, across week boundaries", () => {
  assert.equal(nextAt(weekly, "2024-01-01T10:00:00Z"), Date.parse("2024-01-05T09:00:00Z"));
  assert.equal(nextAt(weekly, "2024-01-05T09:00:00Z"), Date.parse("2024-01-08T09:00:00Z"));
  const sunday = {...weekly, weekdays: [0]};
  assert.equal(nextAt(sunday, "2024-01-06T10:00:00Z"), Date.parse("2024-01-07T09:00:00Z"));
});

test("monthly occurrences clamp to each short month's last day and recover the chosen day", () => {
  assert.equal(nextAt(monthly, "2024-01-31T08:15:00Z"), Date.parse("2024-02-29T08:15:00Z"));
  assert.equal(nextAt(monthly, "2024-02-29T08:15:00Z"), Date.parse("2024-03-31T08:15:00Z"));
  assert.equal(nextAt(monthly, "2024-03-31T08:15:00Z"), Date.parse("2024-04-30T08:15:00Z"));
  assert.equal(nextAt(monthly, "2025-01-31T08:15:00Z"), Date.parse("2025-02-28T08:15:00Z"));
  const twice = {...monthly, times: ["08:15", "18:30"]};
  assert.equal(nextAt(twice, "2024-02-29T08:15:00Z"), Date.parse("2024-02-29T18:30:00Z"));
});

test("calendar occurrences move forward by the DST gap and keep local time on later days", () => {
  inTimezone("America/New_York", () => {
    const rule = {...daily, times: ["02:30"]};
    assert.equal(nextAt(rule, "2024-03-10T06:00:00Z"), Date.parse("2024-03-10T07:30:00Z"));
    assert.equal(nextAt(rule, "2024-03-10T07:30:00Z"), Date.parse("2024-03-11T06:30:00Z"));
    assert.equal(nextAt({...rule, times: ["02:30", "03:00"]}, "2024-03-10T06:00:00Z"),
      Date.parse("2024-03-10T07:00:00Z"));
    assert.equal(nextAt({...rule, times: ["02:30", "03:30"]}, "2024-03-10T07:30:00Z"),
      Date.parse("2024-03-11T06:30:00Z"));
  });
  inTimezone("Australia/Lord_Howe", () => {
    const rule = {...weekly, weekdays: [0], times: ["02:15"]};
    assert.equal(nextAt(rule, "2024-10-05T14:00:00Z"), Date.parse("2024-10-05T15:45:00Z"));
  });
});

test("occurrence details preserve the nominal wall time before applying a DST gap", () => {
  inTimezone("America/New_York", () => {
    const schedule = normalizeSchedule({...daily, times: ["02:30"]}, now);
    const after = Date.parse("2024-03-10T06:00:00Z");
    const info = nextOccurrenceInfo(schedule, after);
    assert.deepEqual(info, {time: Date.parse("2024-03-10T07:30:00Z"), wallTime: "2024-03-10T02:30"});
    assert.equal(nextOccurrence(schedule, after), info.time);
  });
  const schedule = normalizeSchedule(monthly, now);
  assert.deepEqual(nextOccurrenceInfo(schedule, Date.parse("2024-01-31T08:15:00Z")), {
    time: Date.parse("2024-02-29T08:15:00Z"),
    wallTime: "2024-02-29T08:15"
  });
});

test("absolute and expired occurrences have no nominal wall time", () => {
  const schedule = normalizeSchedule(once, now);
  assert.deepEqual(nextOccurrenceInfo(schedule, now), {time: once.onceAt, wallTime: null});
  assert.deepEqual(nextOccurrenceInfo(schedule, once.onceAt), {time: null, wallTime: null});
  assert.deepEqual(nextOccurrenceInfo(normalizeSchedule(interval, now), now), {
    time: now + 15 * 60_000,
    wallTime: null
  });
});

test("a repeated fall DST wall time uses only its first occurrence", () => {
  inTimezone("America/New_York", () => {
    const rule = {...monthly, monthDay: 3, times: ["01:30"]};
    assert.equal(nextAt(rule, "2024-11-03T05:00:00Z"), Date.parse("2024-11-03T05:30:00Z"));
    assert.equal(nextAt(rule, "2024-11-03T05:30:00Z"), Date.parse("2024-12-03T06:30:00Z"));
    assert.equal(nextAt(rule, "2024-11-03T06:00:00Z"), Date.parse("2024-12-03T06:30:00Z"));
  });
});

test("intervals begin at their anchor and advance in fixed elapsed units", () => {
  const startAt = Date.parse("2024-01-01T03:10:00Z");
  const rule = {...interval, startAt};
  assert.equal(nextAt(rule, "2024-01-01T03:09:59.999Z"), startAt);
  assert.equal(nextAt(rule, "2024-01-01T03:10:00Z"), Date.parse("2024-01-01T03:25:00Z"));
  assert.equal(nextAt(rule, "2024-01-01T03:41:00Z"), Date.parse("2024-01-01T03:55:00Z"));
  assert.equal(nextAt({...rule, every: 2, unit: "hours"}, "2024-01-01T10:00:00Z"),
    Date.parse("2024-01-01T11:10:00Z"));
  assert.equal(nextAt({...rule, every: 1, unit: "weeks"}, "2024-01-20T00:00:00Z"),
    Date.parse("2024-01-22T03:10:00Z"));
  inTimezone("America/New_York", () => {
    const startAt = Date.parse("2024-03-09T14:00:00Z");
    assert.equal(nextAt({...rule, startAt, every: 1, unit: "days"}, "2024-03-09T14:00:00Z"),
      Date.parse("2024-03-10T14:00:00Z"));
  });
});

test("validation enforces at least fifteen elapsed minutes and valid numeric timestamps", () => {
  for (const every of [undefined, "15", 0, 14, 15.5, 10_001]) {
    assert.throws(() => normalizeSchedule({...interval, every}, now), /interval/i);
  }
  assert.throws(() => normalizeSchedule({...interval, unit: "seconds"}, now), /unit/i);
  for (const value of [undefined, null, "1704067200000", NaN, Infinity, -Infinity, 8.64e15 + 1]) {
    assert.throws(() => normalizeSchedule({...interval, startAt: value}, now), /start/i);
    assert.throws(() => normalizeSchedule({...once, onceAt: value}, now), /date|time/i);
  }
  assert.equal(normalizeSchedule({...interval, startAt: 0, every: 10_000, unit: "weeks"}, now).startAt, 0);
  assert.equal(nextOccurrence(normalizeSchedule({...interval, startAt: 8.64e15}, now), 8.64e15), null);
});

test("one-time rules can only be saved in the future and expire at their scheduled time", () => {
  const rule = normalizeSchedule({...once, startAt: now}, now);
  assert.deepEqual(rule, {name: "Backup", enabled: false, destination: "drive", mode: "separate", kind: "once", onceAt: once.onceAt});
  assert.equal(nextOccurrence(rule, once.onceAt - 1), once.onceAt);
  assert.equal(nextOccurrence(rule, once.onceAt), null);
  assert.equal(nextOccurrence(rule, once.onceAt + 1), null);
  assert.throws(() => normalizeSchedule({...once, onceAt: now}, now), /future/i);
  assert.throws(() => normalizeSchedule({...once, onceAt: now - 1}, now), /future/i);
});

test("descriptions show the recurrence information used by each rule", () => {
  const describe = rule => describeSchedule(normalizeSchedule(rule, now));
  assert.match(describe(daily), /08:00.*17:30/);
  assert.match(describe(weekly), /Mon.*Fri.*09:00/);
  assert.match(describe(monthly), /31.*08:15/);
  assert.equal(describe(interval), "Every 15 minutes");
  assert.equal(describe({...interval, unit: "hours", every: 1}), "Every 1 hour");
  assert.ok(describe(once).includes(new Date(once.onceAt).toLocaleString()));
});
