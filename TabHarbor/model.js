export const defaults = {
  toolbar: "window",
  keepOpen: false,
  captureFolder: "",
  pinned: false,
  duplicates: "allow",
  keep: false,
  target: "current",
  lazy: false,
  native: true,
  startup: false,
  showAfter: true,
  exclusions: "",
  theme: "auto",
  density: "comfortable"
};
export const id = () => crypto.randomUUID();
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const validId = value => typeof value === "string" && uuid.test(value);
export const blank = () => ({
  schema: 1,
  clock: 0,
  items: {}
});
export const all = (db, kind) => Object.values(db.items).filter(x => !x.deleted && (!kind || x.kind === kind));
export const undoneGroupBin = "tab-harbor:undone-drop-group";
export const visibleInTrash = item => item.deleted && item.bin !== undoneGroupBin;
export const order = (a, b) => a.pos - b.pos || a.id.localeCompare(b.id);
export const children = (db, parent, kind) => all(db, kind).filter(x => x.parent === parent).sort(order);
export const safeURL = (s, webOnly = false) => {
  try {
    const u = new URL(s);
    if (["http:", "https:"].includes(u.protocol)) return u.href;
    if (!webOnly && (u.protocol === "file:" || u.protocol === "chrome:" && ["settings", "downloads", "history", "bookmarks", "extensions", "newtab", "flags", "version", "reading-list"].includes(u.hostname))) return u.href;
  } catch {}
  return "";
};
export function shareableURL(value) {
  const address = safeURL(value, true);
  if (!address) return false;
  const url = new URL(address);
  return !url.username && !url.password;
}
export function update(db, device, item, changes) {
  const stamp = [++db.clock, device];
  for (const [key, value] of Object.entries(changes)) {
    item[key] = value;
    item.stamps[key] = stamp;
  }
  return item;
}
export function create(db, device, kind, fields = {}) {
  const item = {
    id: id(),
    kind,
    stamps: {}
  };
  db.items[item.id] = item;
  return update(db, device, item, {
    parent: "",
    title: "",
    pos: 0,
    created: Date.now(),
    deleted: false,
    star: false,
    quick: false,
    task: "",
    note: "",
    locked: false,
    ...fields
  });
}
const fields = new Set(["parent", "title", "pos", "created", "deleted", "star", "quick", "task", "note", "locked", "url", "pin", "native", "color", "collapsed", "private", "bin"]);
export function validate(db) {
  if (!db || db.schema !== 1 || !Number.isSafeInteger(db.clock) || db.clock < 0 || !db.items || typeof db.items !== "object" || Array.isArray(db.items)) throw Error("Unrecognized library format.");
  for (const [k, x] of Object.entries(db.items)) {
    if (!validId(k) || x?.id !== k || !["tab", "group", "folder"].includes(x.kind) || !x.stamps || typeof x.stamps !== "object") throw Error("Invalid library record.");
    for (const f of Object.keys(x)) if (!fields.has(f) && !["id", "kind", "stamps"].includes(f)) throw Error("Unknown record field.");
    for (const f of Object.keys(x.stamps)) if (!fields.has(f)) throw Error("Unknown change field.");
    for (const f of fields) {
      if (!(f in x) && !(f in x.stamps)) continue;
      const s = x.stamps[f],
        v = x[f];
      if (!Array.isArray(s) || !Number.isSafeInteger(s[0]) || s[0] < 1 || s[0] > db.clock || !validId(s[1])) throw Error("Invalid change history.");
      if (["pos", "created"].includes(f) ? !Number.isFinite(v) : ["deleted", "star", "quick", "locked", "pin", "collapsed", "private"].includes(f) ? typeof v !== "boolean" : typeof v !== "string") throw Error("Invalid record value.");
    }
    if (typeof x.title !== "string" || typeof x.deleted !== "boolean" || !Number.isFinite(x.pos) || !Number.isFinite(x.created) || x.parent !== "" && !validId(x.parent)) throw Error("Incomplete library record.");
    if (x.kind === "tab" && !safeURL(x.url)) throw Error("Unsupported tab address.");
  }
  return db;
}
export function merge(db, other) {
  validate(other);
  let changed = false;
  for (const x of Object.values(other.items)) {
    let dst = db.items[x.id];
    if (!dst) {
      db.items[x.id] = structuredClone(x);
      changed = true;
      continue;
    }
    if (dst.kind !== x.kind) throw Error("Conflicting record types.");
    for (const [f, s] of Object.entries(x.stamps)) {
      if (!fields.has(f)) throw Error("Invalid change field.");
      const t = dst.stamps[f];
      if (!t || s[0] > t[0] || s[0] === t[0] && s[1] > t[1]) {
        dst[f] = x[f];
        dst.stamps[f] = s;
        changed = true;
      }
    }
  }
  db.clock = Math.max(db.clock, other.clock);
  return changed;
}
export function locked(db, x) {
  const visited = new Set();
  while (x && !visited.has(x.id)) {
    if (x.locked) return true;
    visited.add(x.id);
    x = db.items[x.parent];
  }
  return false;
}
export function below(db, x, parent) {
  const seen = new Set();
  while (x && !seen.has(x.id)) {
    if (x.id === parent) return true;
    seen.add(x.id);
    x = db.items[x.parent];
  }
  return false;
}
export function deleteItems(db, device, ids) {
  const chosen = new Set(ids);
  const rows = all(db).filter(x => {
    let y = x;
    const seen = new Set();
    while (y && !seen.has(y.id)) {
      if (chosen.has(y.id)) return true;
      seen.add(y.id);
      y = db.items[y.parent];
    }
    return false;
  });
  if (rows.some(x => locked(db, x))) throw Error("Unlock the selected items first.");
  const batch = id();
  for (const x of rows) update(db, device, x, {
    deleted: true,
    bin: batch
  });
  return rows.length;
}
// Generate strictly ordered positions without changing the two surrounding rows.
// An imported collection can have tied positions or gaps too small for a float.
function positionsBetween(count, left, right) {
  const positions = [];
  const edge = left ?? right ?? 0;
  const step = Math.max(1, Math.abs(edge) * Number.EPSILON * 4);
  let previous = left ?? -Infinity;
  for (let i = 0; i < count; i++) {
    let pos;
    if (left === undefined && right === undefined) pos = i;
    else if (right === undefined) pos = left + step * (i + 1);
    else if (left === undefined) pos = right - step * (count - i);
    else {
      const fraction = (i + 1) / (count + 1);
      pos = (1 - fraction) * left + fraction * right;
    }
    if (!Number.isFinite(pos) || pos <= previous || (right !== undefined && pos >= right)) return null;
    positions.push(pos);
    previous = pos;
  }
  return positions;
}
export function move(db, device, ids, parent, before = "", after = "") {
  const dest = parent ? db.items[parent] : null;
  if (parent && (!dest || dest.deleted || locked(db, dest))) throw Error("Destination is unavailable or locked.");
  const chosen = new Set(ids);
  const moving = [...chosen].map(k => db.items[k]).filter(x => x && !x.deleted);
  if (!moving.length) return [];
  for (const x of moving) {
    if (locked(db, x) || (x.kind === "tab" ? dest?.kind !== "group" : dest && dest.kind !== "folder") || below(db, dest, x.id)) throw Error("Choose a compatible, unlocked destination.");
  }
  const kind = moving[0].kind;
  if (moving.some(x => x.kind !== kind)) throw Error("Move one kind of item at a time.");
  const current = children(db, parent, kind);
  const others = current.filter(x => !chosen.has(x.id));
  const anchor = others.findIndex(x => x.id === (before || after));
  let start = anchor < 0 ? others.length : anchor + (after ? 1 : 0);
  let end = start + moving.length;
  const ordered = [...others.slice(0, start), ...moving, ...others.slice(start)];
  if (current.length === ordered.length && ordered.every((item, i) => item === current[i])) return [];
  const positions = () => positionsBetween(end - start, ordered[start - 1]?.pos, ordered[end]?.pos);
  let values = positions();
  if (!values) {
    // Re-space just this unlocked run. Locked siblings keep their exact positions.
    while (start > 0 && !locked(db, ordered[start - 1])) start--;
    while (end < ordered.length && !locked(db, ordered[end])) end++;
    values = positions();
    if (!values) throw Error("Choose another position between the locked items.");
  }
  const previous = [];
  for (let i = start; i < end; i++) {
    const item = ordered[i], pos = values[i - start];
    if (item.parent === parent && item.pos === pos) continue;
    const placement = {id: item.id, parent: item.parent, pos: item.pos};
    update(db, device, item, {parent, pos});
    previous.push({...placement, stamp: item.stamps.pos});
  }
  return previous;
}
export function parseText(text) {
  let skipped = 0;
  const groups = [];
  for (const block of text.trim().split(/\r?\n\s*\r?\n/)) {
    const tabs = [];
    for (const line of block.split(/\r?\n/).map(v => v.trim()).filter(Boolean)) {
      const parts = line.split(/\s+\|\s+/);
      const url = safeURL(parts.shift());
      if (url) tabs.push({
        url,
        title: parts.join(" | ") || url
      });else skipped++;
    }
    if (tabs.length) groups.push(tabs);
  }
  return {
    groups,
    skipped
  };
}
export function groupTabs(db) {
  const groups = all(db, "group").sort(order).map(g => ({
    ...g,
    tabs: []
  }));
  const byId = new Map(groups.map(g => [g.id, g]));
  const orphan = {
    id: "recovered",
    title: "Recovered tabs",
    kind: "group",
    parent: "",
    pos: 0,
    created: 0,
    tabs: [],
    stamps: {}
  };
  for (const t of all(db, "tab").sort(order)) (byId.get(t.parent) || orphan).tabs.push(t);
  if (orphan.tabs.length) groups.unshift(orphan);
  return groups;
}
export function asText(groups) {
  return groups.map(g => g.tabs.map(t => t.url + " | " + t.title.replace(/[\r\n]+/g, " ")).join("\n")).filter(Boolean).join("\n\n");
}
export const escapeHTML = text => String(text).replace(/[&<>"']/g, c => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
})[c]);
