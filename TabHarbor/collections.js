import { all, deleteItems, locked, safeURL } from "./model.js";

// Treat query strings, fragments and private-window copies as distinct.
function duplicateKey(tab) {
  return (tab.private ? "private " : "regular ") + safeURL(tab.url);
}

export function duplicateSets(db) {
  const sets = new Map();
  for (const tab of all(db, "tab")) {
    const key = duplicateKey(tab);
    if (!sets.has(key)) sets.set(key, []);
    sets.get(key).push(tab);
  }
  return [...sets.values()].filter(tabs => tabs.length > 1)
    .map(tabs => tabs.sort((a, b) => a.created - b.created || a.id.localeCompare(b.id)))
    .sort((a, b) => b.length - a.length || a[0].url.localeCompare(b[0].url));
}

export function cleanCopies(db, device, ids) {
  const selected = new Set(ids);
  if (!selected.size) throw Error("Choose copies to move to Trash.");
  const eligible = new Set();
  for (const tabs of duplicateSets(db)) {
    if (tabs.every(tab => selected.has(tab.id))) throw Error("Keep at least one copy of each address.");
    for (const tab of tabs) if (selected.has(tab.id)) eligible.add(tab.id);
  }
  if (eligible.size !== selected.size) throw Error("The copies changed. Reopen Duplicates to review them.");
  return deleteItems(db, device, [...eligible]);
}

export function suggestedCopies(db, tabs) {
  const plain = tabs.filter(t => !(locked(db, t) || t.star || t.quick || t.note || t.task || t.pin || t.native));
  return plain.length === tabs.length ? plain.slice(1) : plain;
}

export function searchPredicate(query) {
  const terms = (query.match(/"[^"]*"|\S+/g) || []).map(value => value.replace(/^"|"$/g, "").toLowerCase()).filter(Boolean);
  const domains = terms.filter(t => t.startsWith("site:")).map(t => t.slice(5).replace(/\.$/, ""));
  const words = terms.filter(t => !t.startsWith("site:"));
  return (text, url = "") => {
    if (domains.length) {
      if (!url) return false;
      let host;
      try { host = new URL(url).hostname.toLowerCase(); } catch { return false; }
      if (!domains.every(d => d && (host === d || host.endsWith("." + d)))) return false;
    }
    const content = text.toLowerCase();
    return words.every(word => content.includes(word));
  };
}

// Slice visible rows while keeping the full set behind each group's Restore action.
export function libraryPage(groups, page, searching, limit = 80) {
  const size = group => group.collapsed && !searching ? 1 : Math.max(1, group.tabs.length);
  const total = groups.reduce((sum, group) => sum + size(group), 0);
  const pages = Math.max(1, Math.ceil(total / limit));
  const current = Math.min(Math.max(0, page), pages - 1);
  const start = current * limit;
  let offset = 0;
  const entries = [];
  for (const group of groups) {
    const next = offset + size(group);
    if (next > start && offset < start + limit) {
      const first = Math.max(0, start - offset);
      const tabs = group.collapsed && !searching ? [] : group.tabs.slice(first, start + limit - offset);
      entries.push({group, tabs, first});
    }
    offset = next;
    if (offset >= start + limit) break;
  }
  return {entries, pages, current};
}
