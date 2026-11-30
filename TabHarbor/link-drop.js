import { all, children, create, locked, safeURL, validId } from "./model.js";
import { button, el, input, label } from "./view.js";

function webAddress(value) {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value) || /\s/.test(value)) return "";
  return safeURL(value, true);
}

export function parseLinkDrop(uriList, plainText) {
  const useList = Boolean(uriList?.trim());
  const lines = (useList ? uriList : plainText || "").split(/[\r\n]+/)
    .map(line => line.trim()).filter(line => line && !(useList && line.startsWith("#")));
  // A text selection can contain prose, even when one of its lines contains an address.
  if (!useList && lines.some(line => !/^[a-z][a-z\d+.-]*:\S+$/i.test(line))) return {urls: [], skipped: lines.length};
  const urls = lines.map(webAddress).filter(Boolean);
  return {urls, skipped: lines.length - urls.length};
}

export function acceptsLinkDrop(transfer) {
  if (!transfer) return false;
  const types = Array.from(transfer.types || [], type => type.toLowerCase());
  return !types.includes("files") && !transfer.files?.length && !types.includes("application/x-tabharbor-items") &&
    (types.includes("text/uri-list") || types.includes("text/plain"));
}

function destination(db, parent) {
  if (parent === "") return null;
  const item = validId(parent) && db.items[parent];
  if (!item || item.deleted || !["folder", "group"].includes(item.kind) || locked(db, item)) throw Error("Choose an available, unlocked folder or group.");
  const visited = new Set([item.id]);
  let ancestor = item;
  while (ancestor.parent) {
    ancestor = db.items[ancestor.parent];
    if (!ancestor || ancestor.kind !== "folder" || ancestor.deleted || visited.has(ancestor.id)) throw Error("The destination folder is unavailable.");
    visited.add(ancestor.id);
  }
  return item;
}

// Called by the serialized worker edit handler with the current database and preferences.
export function importDroppedLinks(db, device, {parent, urls, titles, title}, prefs) {
  const dest = destination(db, parent);
  if (!Array.isArray(urls) || !urls.length) throw Error("Choose at least one web link.");
  const addresses = urls.map(webAddress);
  if (addresses.includes("")) throw Error("Choose complete web addresses starting with http or https.");
  const existing = prefs.duplicates === "skip" ? new Set(all(db, "tab").map(t => webAddress(t.url))) : null;
  const additions = addresses.map((url, i) => ({url, title: typeof titles?.[i] === "string" && titles[i].trim() || url})).filter(({url}) => {
    if (existing?.has(url)) return false;
    existing?.add(url);
    return true;
  });
  const skipped = addresses.length - additions.length;
  if (!additions.length) return {added: 0, skipped, group: dest?.kind === "group" ? dest.id : ""};
  const group = dest?.kind === "group" ? dest : create(db, device, "group", {
    parent, title: typeof title === "string" && title.trim() || "Dropped links", pos: -Date.now()
  });
  let pos = children(db, group.id, "tab").reduce((max, t) => Math.max(max, t.pos), -1) + 1;
  for (const item of additions) create(db, device, "tab", {...item, parent: group.id, pos: pos++, private: !!group.private});
  return {added: additions.length, skipped, group: group.id};
}

function destinationLabel(db, item) {
  const path = [];
  while (item) {
    path.unshift(item.title);
    item = db.items[item.parent];
  }
  return ["Library", ...path].join(" / ");
}

function locate(node, db) {
  if (!node?.closest || node.closest("dialog, textarea, input, [contenteditable=true]")) return null;
  let zone = node.closest("[data-drop-kind]");
  let parent;
  if (zone) {
    const {dropKind: kind, dropId: id} = zone.dataset;
    if (kind === "tab") {
      parent = db.items[id]?.parent;
      zone = zone.closest(".card") || zone;
    } else if (["folder", "inside-folder", "group", "new-group"].includes(kind)) parent = id;
    else if (kind === "root") parent = "";
    else return null;
  } else {
    zone = node.closest("#page");
    if (!zone) return null;
    const view = location.hash.slice(1);
    if (view === "" || view === "library") parent = "";
    else if (/^(folder|group)=/.test(view)) parent = view.slice(view.indexOf("=") + 1);
    else return null;
  }
  try { return {zone, parent, item: destination(db, parent)}; }
  catch { return null; }
}

function previewLinks({urls, skipped}, titles, target, db, ui) {
  const countWord = n => n === 1 ? "1 link" : n + " links";
  const newGroup = target.item?.kind !== "group";
  const destLabel = destinationLabel(db, target.item);
  const where = el("p", (newGroup ? "New group in " : "Save to ") + destLabel, "link-drop-destination");
  const nodes = [where];
  const name = input("Dropped links");
  if (newGroup) nodes.push(label("New group name", name));
  if (skipped) nodes.push(el("p", skipped + (skipped === 1 ? " unsupported address skipped." : " unsupported addresses skipped."), "hint"));
  const selected = new Set(urls.keys());
  const list = el("div", undefined, "link-drop-preview");
  const pager = el("div", undefined, "link-drop-pager");
  let page = 0, busy = false;
  const pageSize = 25;
  const save = button("", async () => {
    if (busy || !selected.size) return;
    busy = true;
    save.disabled = true;
    try {
      const result = await ui.edit("importDroppedLinks", {
        parent: target.parent, title: name.value.trim(), urls: urls.filter((_, i) => selected.has(i)),
        titles: titles.filter((_, i) => selected.has(i))
      });
      if (save.isConnected) ui.close();
      ui.say(countWord(result.added) + " saved" + (result.skipped ? " · " + result.skipped + (result.skipped === 1 ? " duplicate skipped" : " duplicates skipped") : "") + ".");
    } finally { busy = false; caption(); }
  }, "primary");
  function caption() {
    save.textContent = "Save " + countWord(selected.size);
    save.disabled = busy || !selected.size;
  }
  function draw() {
    list.replaceChildren();
    const start = page * pageSize;
    for (let i = start; i < Math.min(urls.length, start + pageSize); i++) {
      const check = input("", "checkbox");
      check.checked = selected.has(i);
      check.onchange = () => {
        if (check.checked) selected.add(i); else selected.delete(i);
        caption();
      };
      const row = el("label", undefined, "link-drop-option");
      const copy = el("span");
      if (titles[i]) copy.append(el("b", titles[i]));
      copy.append(el("span", urls[i]));
      row.append(check, copy);
      list.append(row);
    }
    if (urls.length <= pageSize) return;
    const prev = button("Previous", () => { page--; draw(); pager.querySelector("button:not(:disabled)")?.focus(); });
    const next = button("Next", () => { page++; draw(); pager.querySelector("button:not(:disabled)")?.focus(); });
    prev.disabled = page === 0;
    next.disabled = (page + 1) * pageSize >= urls.length;
    pager.replaceChildren(prev, el("span", (start + 1) + "–" + Math.min(urls.length, start + pageSize) + " of " + urls.length), next);
  }
  draw();
  caption();
  nodes.push(list);
  if (urls.length > pageSize) nodes.push(pager);
  ui.modal(urls.length === 1 ? "Save dropped link" : "Save dropped links", nodes, [save]);
}

function linkTitles(html, urls) {
  const names = new Map();
  if (html) {
    // Only text from matching anchors leaves the inert template.
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const anchor of template.content.querySelectorAll("a[href]")) {
      const url = webAddress(anchor.getAttribute("href")), text = anchor.textContent.trim();
      if (url && text && text !== url && !names.has(url)) names.set(url, text);
    }
  }
  return urls.map(url => names.get(url) || "");
}

export function initLinkDrop(ui) {
  let active, localDrag = false;
  function clear() {
    active?.removeAttribute("data-link-drop");
    active = null;
  }
  function ended() { localDrag = false; clear(); }
  document.addEventListener("dragstart", () => { localDrag = true; }, true);
  document.addEventListener("dragend", ended, true);
  document.addEventListener("dragleave", e => {
    if (!e.relatedTarget || !active?.contains(e.relatedTarget)) clear();
  });
  function handle(e) {
    if (localDrag || !acceptsLinkDrop(e.dataTransfer) || !ui.getState()) return;
    const target = locate(e.target, ui.getState().db);
    if (!target) {
      clear();
      // Prevent a dropped URL from replacing the library; leave editable fields to Chrome.
      if (!e.target?.closest?.("textarea, input, [contenteditable=true]")) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "none";
      }
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (e.type === "dragover") {
      if (active !== target.zone) {
        clear();
        active = target.zone;
        active.setAttribute("data-link-drop", "active");
      }
      return;
    }
    clear();
    const parsed = parseLinkDrop(e.dataTransfer.getData("text/uri-list"), e.dataTransfer.getData("text/plain"));
    if (!parsed.urls.length) { ui.say("Drop a web link starting with http or https."); return; }
    const titles = linkTitles(e.dataTransfer.getData("text/html"), parsed.urls);
    previewLinks(parsed, titles, target, ui.getState().db, ui);
  }
  document.addEventListener("dragover", handle);
  document.addEventListener("drop", e => { try { handle(e); } catch (err) { ui.report(err); } finally { ended(); } });
}
