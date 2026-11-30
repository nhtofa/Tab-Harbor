import { all, create, escapeHTML, order, safeURL } from "./model.js";

// A template keeps imported HTML inert. Only names and supported addresses leave it.
export function parseBookmarks(html) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const root = template.content.querySelector("dl");
  if (!root) throw Error("Choose a browser bookmarks HTML export containing a bookmark list.");
  const entries = [];
  let skipped = 0;
  function readList(list, parent) {
    let heading = null;
    function visit(node) {
      switch (node.tagName) {
        case "H3":
          heading = entries.length;
          entries.push({
            kind: node.getAttribute("data-tab-harbor") === "group" ? "group" : "folder",
            title: node.textContent.trim() || "Untitled", parent
          });
          break;
        case "DL":
          readList(node, heading ?? parent);
          heading = null;
          break;
        case "A": {
          heading = null;
          const url = safeURL(node.getAttribute("href"));
          if (url) entries.push({kind: "tab", url, title: node.textContent.trim() || url, parent});
          else skipped++;
          break;
        }
        case "DD":
        case "DT":
        case "P":
        case "DIV":
          for (const child of node.children) visit(child);
      }
    }
    for (const child of list.children) visit(child);
  }
  readList(root, -1);
  if (!entries.length) throw Error("This file contains no supported bookmarks or folders.");
  return {entries, skipped};
}

export function importBookmarks(db, device, entries, title) {
  if (!Array.isArray(entries) || !entries.length) throw Error("Choose a bookmarks file first.");
  const root = create(db, device, "folder", {title: title || "Imported bookmarks", pos: -Date.now()});
  const imported = [];
  const loose = new Map();
  let tabs = 0;
  for (const [pos, entry] of entries.entries()) {
    const {kind, parent, title, url} = entry;
    let dest = parent === -1 ? root : imported[parent];
    if (!Number.isInteger(parent) || !dest || dest.kind === "tab" || typeof title !== "string") throw Error("Invalid bookmark hierarchy.");
    if (kind === "tab") {
      const address = safeURL(url);
      if (!address) throw Error("Unsupported bookmark address.");
      if (dest.kind === "folder") {
        if (!loose.has(dest.id)) loose.set(dest.id, create(db, device, "group", {title: "Bookmarks", parent: dest.id, pos}));
        dest = loose.get(dest.id);
      }
      imported.push(create(db, device, "tab", {title, url: address, parent: dest.id, pos}));
      tabs++;
    } else {
      if (!["folder", "group"].includes(kind) || dest.kind !== "folder") throw Error("Invalid bookmark folder.");
      imported.push(create(db, device, kind, {title, parent: dest.id, pos}));
    }
  }
  return {id: root.id, tabs};
}

export function exportBookmarks(db) {
  const children = new Map();
  const live = all(db).sort(order);
  for (const item of live) {
    if (!children.has(item.parent)) children.set(item.parent, []);
    children.get(item.parent).push(item);
  }
  const lines = ['<!DOCTYPE NETSCAPE-Bookmark-file-1>', '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">', "<TITLE>Tab Harbor bookmarks</TITLE>", "<H1>Tab Harbor bookmarks</H1>", "<DL><p>"];
  const written = new Set();
  function write(item) {
    if (written.has(item.id)) return;
    written.add(item.id);
    if (item.kind === "tab") {
      const url = safeURL(item.url);
      if (url) lines.push('<DT><A HREF="' + escapeHTML(url) + '">' + escapeHTML(item.title) + "</A>");
      return;
    }
    lines.push('<DT><H3 DATA-TAB-HARBOR="' + item.kind + '">' + escapeHTML(item.title) + "</H3>", "<DL><p>");
    for (const child of children.get(item.id) || []) write(child);
    lines.push("</DL><p>");
  }
  for (const item of children.get("") || []) write(item);
  for (const item of live) if (!written.has(item.id)) write(item);
  lines.push("</DL><p>");
  return lines.join("\n");
}
