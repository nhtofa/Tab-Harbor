export const MAX_SCHEDULES = 20;
export const MAX_TIMES = 24;

const MINUTE = 60_000;
const UNITS = {minutes: MINUTE, hours: 60 * MINUTE, days: 1_440 * MINUTE, weeks: 10_080 * MINUTE};
const DATE_LIMIT = 8.64e15;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function validTimestamp(value) {
  return Number.isFinite(value) && Math.abs(value) <= DATE_LIMIT;
}

function normalizeTimes(raw) {
  if (!Array.isArray(raw) || !raw.length) throw new Error("Choose at least one time.");
  const times = [...new Set(raw)];
  if (times.some(time => typeof time !== "string" || time.length !== 5 || !TIME.test(time))) {
    throw new Error("Enter each time in 24-hour HH:mm format.");
  }
  if (times.length > MAX_TIMES) throw new Error(`Choose up to ${MAX_TIMES} distinct times.`);
  return times.sort();
}

export function normalizeSchedule(raw, now = Date.now()) {
  if (!raw || typeof raw !== "object") throw new Error("Enter a backup schedule.");
  const {destination, kind} = raw;
  if (destination !== "local" && destination !== "drive") throw new Error("Choose a backup destination.");
  const mode = raw.mode === undefined ? "separate" : raw.mode;
  if (mode !== "separate" && mode !== "overwrite") throw new Error("Choose a backup mode: separate files or overwrite.");
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 80).trimEnd() : "";
  const schedule = {name: name || "Backup", enabled: raw.enabled === true, destination, mode, kind};

  switch (kind) {
    case "daily":
      return {...schedule, times: normalizeTimes(raw.times)};
    case "weekly": {
      if (!Array.isArray(raw.weekdays) || !raw.weekdays.length) throw new Error("Choose at least one weekday.");
      const weekdays = [...new Set(raw.weekdays)];
      if (weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) {
        throw new Error("Choose valid weekdays.");
      }
      return {...schedule, weekdays: weekdays.sort((a, b) => a - b), times: normalizeTimes(raw.times)};
    }
    case "monthly": {
      const {monthDay} = raw;
      if (!Number.isInteger(monthDay) || monthDay < 1 || monthDay > 31) {
        throw new Error("Choose a day of the month from 1 to 31.");
      }
      return {...schedule, monthDay, times: normalizeTimes(raw.times)};
    }
    case "interval": {
      const {every, unit, startAt} = raw;
      if (!Number.isInteger(every) || every < 1 || every > 10_000) {
        throw new Error("Enter a whole number from 1 to 10,000 for the interval.");
      }
      if (typeof unit !== "string" || !Object.hasOwn(UNITS, unit)) throw new Error("Choose an interval unit.");
      if (every * UNITS[unit] < 15 * MINUTE) throw new Error("The interval must be at least 15 minutes.");
      if (!validTimestamp(startAt)) throw new Error("Choose a valid interval start date and time.");
      return {...schedule, every, unit, startAt};
    }
    case "once": {
      const {onceAt} = raw;
      if (!validTimestamp(onceAt)) throw new Error("Choose a valid backup date and time.");
      if (!(onceAt > now)) throw new Error("Choose a backup time in the future.");
      return {...schedule, onceAt};
    }
    default:
      throw new Error("Choose a backup recurrence.");
  }
}

function matchesDate(schedule, date) {
  if (schedule.kind === "weekly") return schedule.weekdays.includes(date.getUTCDay());
  if (schedule.kind === "monthly") {
    // Use an equivalent Gregorian year within Date's range to find the month's length.
    const year = 2000 + date.getUTCFullYear() % 400;
    const lastDay = new Date(Date.UTC(year, date.getUTCMonth() + 1, 0)).getUTCDate();
    return date.getUTCDate() === Math.min(schedule.monthDay, lastDay);
  }
  return true;
}

function nextCalendarOccurrence(schedule, after) {
  const local = new Date(after);
  const date = new Date(0);
  // Advance nominal calendar dates independently of local UTC offsets. Start with
  // yesterday in case an offset jump shifted a late time into today's date.
  date.setUTCFullYear(local.getFullYear(), local.getMonth(), local.getDate() - 1);
  if (!Number.isFinite(date.getTime())) date.setTime(-DATE_LIMIT);

  let next = Infinity;
  let wallTime = null;
  // 31 days between monthly occurrences, with room for the preceding and following dates.
  for (let day = 0; day < 34 && Number.isFinite(date.getTime()); day++) {
    const hadCandidate = Number.isFinite(next);
    if (matchesDate(schedule, date)) {
      const localDate = date.toISOString().split("T")[0];
      for (const time of schedule.times) {
        // Date parsing in local time shifts skipped times by the gap and picks the
        // earlier instant when a time is repeated.
        const nominal = `${localDate}T${time}`;
        const candidate = Date.parse(`${nominal}:00`);
        if (candidate > after && candidate < next) {
          next = candidate;
          wallTime = nominal;
        }
      }
    }
    // A gap can shift yesterday's candidate past an occurrence on the next date.
    if (hadCandidate) break;
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return {time: Number.isFinite(next) ? next : null, wallTime};
}

export function nextOccurrenceInfo(schedule, after = Date.now()) {
  if (!validTimestamp(after)) return {time: null, wallTime: null};
  if (schedule.kind === "once") {
    return {time: schedule.onceAt > after ? schedule.onceAt : null, wallTime: null};
  }
  if (schedule.kind === "interval") {
    const {startAt, every, unit} = schedule;
    if (startAt > after) return {time: startAt, wallTime: null};
    const period = every * UNITS[unit];
    // Subtract the remainders to keep the phase precise even for distant timestamps.
    const difference = (after % period - startAt % period) % period;
    const upcoming = difference < 0 ? -difference : period - difference;
    const candidate = after + upcoming;
    const next = candidate > after ? candidate : candidate + period;
    return {time: validTimestamp(next) ? next : null, wallTime: null};
  }
  return nextCalendarOccurrence(schedule, after);
}

export function nextOccurrence(schedule, after = Date.now()) {
  return nextOccurrenceInfo(schedule, after).time;
}

export function describeSchedule(schedule) {
  switch (schedule.kind) {
    case "daily":
      return `Daily at ${schedule.times.join(", ")}`;
    case "weekly":
      return `Weekly on ${schedule.weekdays.map(day => WEEKDAYS[day]).join(", ")} at ${schedule.times.join(", ")}`;
    case "monthly":
      return `Monthly on day ${schedule.monthDay} at ${schedule.times.join(", ")}`;
    case "interval": {
      const unit = schedule.every === 1 ? schedule.unit.slice(0, -1) : schedule.unit;
      return `Every ${schedule.every} ${unit}`;
    }
    case "once":
      return `Once on ${new Date(schedule.onceAt).toLocaleString()}`;
  }
}
