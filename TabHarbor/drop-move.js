import * as M from "./model.js";

function requireDestination(db, parent, allowedKind) {
  if (!parent && allowedKind === "folder") return;
  let x = db.items[parent];
  if (!x || x.kind !== allowedKind) throw Error("Choose a compatible destination.");
  const seen = new Set();
  while (x) {
    if (x.deleted || x.locked || seen.has(x.id)) throw Error("The destination is unavailable or locked.");
    seen.add(x.id);
    if (!x.parent) return;
    x = db.items[x.parent];
    if (!x || x.kind !== "folder") throw Error("The destination folder is unavailable.");
  }
}

// Only the membership and order of the affected lists determine whether Undo
// is still valid. Notes, titles and other unrelated edits can be retained.
function affectedLists(db, kind, parents) {
  const lists = new Map(parents.map(parent => [parent, []]));
  for (const row of M.all(db, kind)) lists.get(row.parent)?.push(row);
  return [...lists].map(([parent, rows]) => ({
    parent,
    containerStamp: db.items[parent]?.stamps.deleted || null,
    order: rows.sort(M.order).map(row => [row.id, row.pos])
  }));
}

export function applyDrop(db, device, args) {
  const {parent = "", before = "", after = ""} = args;
  const creating = args.action === "dropNewGroup";
  if (typeof parent !== "string" || (parent && !M.validId(parent))) throw Error("Choose a valid destination.");
  if (!Array.isArray(args.ids) || !args.ids.length) throw Error("Choose items to move.");
  const ids = new Set(args.ids);
  const rows = [...ids].map(k => M.validId(k) && db.items[k]);
  if (rows.some(x => !x || x.deleted)) throw Error("Some selected items are no longer available.");
  const kind = rows[0].kind;
  if (rows.some(x => x.kind !== kind)) throw Error("Move one kind of item at a time.");
  if (rows.some(x => M.locked(db, x))) throw Error("Unlock the selected items before moving them.");
  if (creating && kind !== "tab") throw Error("Choose tabs to start a new group.");
  requireDestination(db, parent, !creating && kind === "tab" ? "group" : "folder");
  if (before || after) {
    const anchor = db.items[before || after];
    if (creating || (before && after) || !anchor || anchor.deleted || anchor.kind !== kind ||
        anchor.parent !== parent || ids.has(anchor.id)) throw Error("This drop target changed. Choose another position.");
  }
  if (kind === "folder") {
    for (const row of rows) {
      const seen = new Set();
      let ancestor = db.items[row.parent];
      while (ancestor && !seen.has(ancestor.id)) {
        if (ids.has(ancestor.id)) throw Error("Move a parent folder and its contents together.");
        seen.add(ancestor.id);
        ancestor = db.items[ancestor.parent];
      }
    }
  }
  let destination = parent, created = null;
  if (creating) {
    const group = M.create(db, device, "group", {
      title: args.title?.trim() || "New group", parent, pos: -Date.now()
    });
    destination = group.id;
    created = {id: group.id, stamp: group.stamps.created};
  }
  const parents = [...new Set([...rows.map(x => x.parent), destination])];
  const placements = M.move(db, device, [...ids], destination, before, after);
  if (!placements.length) return {result: {count: 0, parent: destination, token: ""}};
  const token = M.id();
  const receipt = {token, count: rows.length, kind, created, placements, lists: affectedLists(db, kind, parents)};
  return {receipt, result: {count: rows.length, parent: destination, token}};
}

function sameStamp(a, b) {
  if (!a || !b) return a === b;
  return a[0] === b[0] && a[1] === b[1];
}

export function undoDrop(db, device, receipt, token) {
  if (!M.validId(token) || receipt?.token !== token) throw Error("Only the latest move can be undone.");
  const stale = "The affected items have changed. This move can no longer be undone.";
  const current = affectedLists(db, receipt.kind, receipt.lists.map(list => list.parent));
  for (const [i, list] of receipt.lists.entries()) {
    const now = current[i];
    if (!sameStamp(list.containerStamp, now.containerStamp) || list.order.length !== now.order.length ||
        list.order.some(([id, pos], k) => id !== now.order[k][0] || pos !== now.order[k][1])) throw Error(stale);
  }
  for (const {id, parent, stamp} of receipt.placements) {
    const row = db.items[id];
    if (!row || row.deleted || M.locked(db, row) || M.locked(db, db.items[parent]) ||
        M.below(db, db.items[parent], id) ||
        !sameStamp(row.stamps.parent, stamp) || !sameStamp(row.stamps.pos, stamp)) throw Error(stale);
  }
  if (receipt.created) {
    const group = db.items[receipt.created.id];
    if (!group || M.locked(db, group) || Object.values(group.stamps).some(stamp => !sameStamp(stamp, receipt.created.stamp))) throw Error(stale);
  }
  for (const {id, parent, pos} of receipt.placements) M.update(db, device, db.items[id], {parent, pos});
  if (receipt.created) M.update(db, device, db.items[receipt.created.id], {deleted: true, bin: M.undoneGroupBin});
  return {count: receipt.count};
}
