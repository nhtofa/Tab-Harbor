import * as M from "./model.js";
import { el, $, button, select, label, input, request, say, report, download, applyTheme, choices, qrImage, qrMatrix, captureCount } from "./view.js";
import { newKey, folderHandle, endpoint } from "./cloud.js";
import { duplicateSets, suggestedCopies, searchPredicate, libraryPage } from "./collections.js";
import { renderTransfer } from "./transfer.js";
import { icon } from "./icons.js";
import { initDrawer, showSwitcher } from "./navigation.js";
import { createDragController, dropTarget } from "./drag-ui.js";
import { openMovePicker } from "./move-picker.js";
import { initLinkDrop } from "./link-drop.js";
import { renderBackupSchedules } from "./backup-ui.js";
let s,
  paintSelection,
  view = "library",
  query = "",
  selected = new Set(),
  visible = [],
  rangeAnchor = "",
  timer,
  token = 0,
  modalJob = false,
  refreshPending = false,
  backupRefreshPending = false,
  backupStateVersion = 0,
  sort = "manual",
  pageIndex = 0,
  groupIndex = [],
  folderIndex = [];
const lockedCollapse = new Map();
const closeDrawer = initDrawer();
const dialog = $("#dialog"),
  body = $("#dialog-body"),
  page = $("#page");
const date = ts => new Date(ts).toLocaleString();
const plural = (n, word) => n + " " + word + (n === 1 ? "" : "s");
const folders = () => folderIndex;
const groups = () => groupIndex;
const folderId = () => view.startsWith("folder=") ? view.slice(7) : "";
const itemDrag = createDragController({
  getDB: () => s.db,
  getIds: moveIds,
  manualOrder: () => sort === "manual",
  pick: ids => { try { movePrompt(ids); } catch (error) { report(error); } },
  commit: completeDrop,
  finish: refreshWhenIdle
});
const names = {
  library: "Library",
  quick: "Quick list",
  star: "Starred",
  task: "Tasks",
  trash: "Trash",
  duplicates: "Duplicates",
  drive: "Google Drive",
  transfer: "Import & export",
  settings: "Preferences",
  capture: "Save tabs"
};
function path(x) {
  const names = [],
    seen = new Set();
  while (x && !seen.has(x.id)) {
    seen.add(x.id);
    names.unshift(x.title);
    x = s.db.items[x.parent];
  }
  return names.join(" / ");
}
function go(v) {
  closeDrawer();
  if (location.hash.slice(1) === v) {
    route();
    return;
  }
  location.hash = v;
}
function route() {
  itemDrag.cancel();
  closeDrawer();
  view = location.hash.slice(1) || "library";
  query = "";
  pageIndex = 0;
  rangeAnchor = "";
  selected.clear();
  if (view.startsWith("search=")) {
    try {
      query = decodeURIComponent(view.slice(7));
    } catch {}
    view = "library";
  }
  if (s) {
    render();
    page.focus({preventScroll: true});
    window.scrollTo(0, 0);
  }
  if (refreshPending) refresh().catch(report);
}
function flex(...nodes) {
  const d = el("div", undefined, "line");
  d.append(...nodes);
  return d;
}
function panel(title) {
  const p = el("section", undefined, "panel");
  p.append(el("h2", title));
  return p;
}
function close() {
  dialog.close();
}
function modal(title, nodes, actions = []) {
  dialog.dataset.kind = "standard";
  body.onkeydown = null;
  dialog.querySelector(".dialog-error")?.remove();
  const heading = el("h2", title);
  heading.id = "dialog-title";
  dialog.setAttribute("aria-labelledby", heading.id);
  body.replaceChildren(heading, ...nodes);
  const foot = el("div", undefined, "actions");
  foot.append(button("Close", close), ...actions);
  body.append(foot);
  if (!dialog.open) dialog.showModal();
}
function submit(title, fields, fn, caption = "Save") {
  const ok = button(caption, async () => {
    if (modalJob) return;
    modalJob = true;
    ok.disabled = true;
    try {
      await fn();
      close();
    } finally {
      modalJob = false;
      ok.disabled = false;
    }
  }, "primary");
  modal(title, fields, [ok]);
  body.onkeydown = e => {
    if (e.key === "Enter" && !e.isComposing && e.target.matches('input:not([type="checkbox"]):not([type="file"])')) {
      e.preventDefault();
      if (!ok.disabled) ok.click();
    }
  };
  const control = body.querySelector("input:not([type=checkbox]),textarea,select");
  control?.focus();
  if (control?.tagName === "INPUT") control.select();
}
async function refresh() {
  refreshPending = false;
  const v = ++token;
  const backupVersion = backupStateVersion;
  const result = await request("state");
  if (v !== token) return;
  if (s && backupVersion !== backupStateVersion) result.backupSettings = s.backupSettings;
  else backupStateVersion++;
  s = result;
  groupIndex = M.groupTabs(s.db);
  folderIndex = M.all(s.db, "folder").sort(M.order);
  render();
}
async function edit(action, params) {
  const r = await request("edit", {
    action,
    ...params
  });
  await refresh();
  return r;
}
function routeName() {
  return folderId() ? s.db.items[folderId()]?.title || "Folder" : view.startsWith("group=") ? s.db.items[view.slice(6)]?.title || "Group" : names[view] || "Library";
}
function navButton(title, v) {
  const b = button("", () => go(v), "nav" + (view === v ? " active" : ""));
  b.append(icon(v.startsWith("folder=") ? "folder" : v), el("span", title));
  if (view === v) b.setAttribute("aria-current", "page");
  return b;
}
function newItem(kind) {
  const n = input("");
  submit("New " + kind, [label("Name", n)], async () => {
    if (!n.value.trim()) throw Error("Enter a name.");
    await edit("create", {
      kind,
      title: n.value,
      parent: folderId()
    });
  }, "Create");
}
function navigation() {
  const n = $("#navigation"),
    tools = $("#tools");
  n.replaceChildren();
  tools.replaceChildren();
  for (const key of ["library", "quick", "star", "task", "duplicates", "trash"]) {
    const b = navButton(names[key], key);
    n.append(b);
    if (key === "quick") dropTarget(b, "quick");
    if (key === "library") dropTarget(b, "root");
  }
  const h = el("div", "Folders", "section-label");
  h.append(button("＋", () => newItem("folder"), "", "Create folder"));
  n.append(h);
  const folderPaths = folders().map(folder => ({folder, label: path(folder)})).sort((a, b) => a.label.localeCompare(b.label));
  for (const {folder: x, label} of folderPaths) {
    const b = navButton(x.title, "folder=" + x.id);
    b.classList.add("foldernav");
    b.title = label;
    b.style.paddingLeft = Math.min(48, 12 + (label.split(" / ").length - 1) * 12) + "px";
    const line = el("div", undefined, "folder-nav-line");
    dropTarget(b, "inside-folder", x.id);
    line.append(b, itemDrag.handle(x));
    n.append(line);
  }
  for (const key of ["drive", "transfer", "settings"]) tools.append(navButton(names[key], key));
}
function title(name, sub) {
  const d = el("div", undefined, "heading");
  d.append(el("h1", name));
  if (sub) d.append(el("p", sub, "muted"));
  page.append(d);
}
function empty(text, sub) {
  const d = el("div", undefined, "empty");
  d.append(el("h2", text));
  if (sub) d.append(el("p", sub));
  return d;
}
function breadcrumbs() {
  const crumb = $("#crumb");
  const links = [];
  const itemId = folderId() || (view.startsWith("group=") ? view.slice(6) : "");
  let item = s.db.items[itemId];
  const seen = new Set();
  while (item && !seen.has(item.id)) {
    seen.add(item.id);
    links.unshift([item.title, item.kind + "=" + item.id]);
    item = s.db.items[item.parent];
  }
  if (!links.length && view !== "library") links.push([routeName(), view]);
  links.unshift(["Library", "library"]);
  crumb.replaceChildren();
  for (const [i, [name, route]] of links.entries()) {
    if (i) crumb.append(icon("right"));
    const current = i === links.length - 1;
    const part = current ? el("span", name) : button(name, () => go(route));
    if (route === "library") dropTarget(part, "root");
    if (route.startsWith("folder=")) dropTarget(part, "inside-folder", route.slice(7));
    if (current) part.setAttribute("aria-current", "page");
    crumb.append(part);
  }
}
function jump() {
  if (!s || dialog.open) return;
  closeDrawer();
  const entries = Object.entries(names).map(([route, name]) => ({
    name, route, detail: "Workspace", icon: route === "capture" ? "save" : route
  }));
  for (const item of [...folders(), ...groups()]) {
    if (item.id === "recovered") continue;
    const parent = path(s.db.items[item.parent]);
    entries.push({name: item.title, route: item.kind + "=" + item.id, icon: item.kind,
      detail: (item.kind === "folder" ? "Folder" : "Group") + (parent ? " · " + parent : "")});
  }
  showSwitcher(entries, go, modal, close);
}
function render() {
  itemDrag.cancel();
  applyTheme(s.prefs);
  saveWindow.replaceChildren(icon("save"), el("span", s.prefs.keepOpen ? "Save a copy" : "Save & close"));
  saveWindow.title = s.prefs.keepOpen ? "Save this window and keep its tabs open" : "Save this window and close its eligible tabs";
  navigation();
  page.replaceChildren();
  breadcrumbs();
  document.title = routeName() + " · Tab Harbor";
  if (view === "settings") return preferences();
  if (view === "transfer") return transfer();
  if (view === "drive") return drive();
  if (view === "capture") return capturePage();
  if (view === "trash") return trash();
  if (view === "duplicates") return duplicatesPage();
  library();
}
function moveIds(item) {
  if (item.kind !== "tab" || !selected.has(item.id)) return [item.id];
  // Preserve the library order even when checkboxes were clicked in reverse.
  return sortedMoveIds([...selected]);
}
function sortedMoveIds(ids) {
  if (ids.length < 2 || s.db.items[ids[0]]?.kind !== "tab") return ids;
  const wanted = new Set(ids);
  return groups().flatMap(group => group.tabs.filter(tab => wanted.has(tab.id)).map(tab => tab.id));
}
async function performMove(action, params, place, message) {
  const kind = s.db.items[params.ids[0]]?.kind || "item";
  const receipt = await edit(action, params);
  if (!receipt?.count) return say("Already in that position.");
  selected.clear();
  rangeAnchor = "";
  paintSelection?.();
  const result = message || (plural(receipt.count, kind) + " moved to " + place + ".");
  say(result, {label: "Undo", run: async () => {
    await edit("undoDrop", {token: receipt.token});
    say("Previous positions restored.");
  }});
}
async function completeDrop({action, params, place, position}) {
  if (action === "quick") {
    await edit("set", {ids: params.ids, field: "quick", value: true});
    return say("Added to Quick list.");
  }
  if (action === "dropNewGroup") {
    const existing = new Set(groups().filter(g => g.parent === params.parent).map(g => g.title));
    let name = "New group";
    for (let i = 2; existing.has(name); i++) name = "New group " + i;
    return performMove(action, {...params, title: name}, place, "Created “" + name + "” in " + place + ".");
  }
  const anchor = s.db.items[params.before || params.after];
  const result = anchor ? plural(params.ids.length, s.db.items[params.ids[0]].kind) + " placed " + position + " “" + anchor.title + "”." : "";
  return performMove(action, params, place, result);
}
function selectionMenu(ids) {
  const add = xs => {
    for (const id of xs) selected.add(id);
    close();
    render();
  };
  const box = el("div", undefined, "menu");
  box.append(button("Select group links", () => add(ids)), button("Select visible links", () => add(visible)), button("Invert visible selection", () => {
    for (const id of visible) selected.has(id) ? selected.delete(id) : selected.add(id);
    close();
    render();
  }), button("Clear selection", () => {
    selected.clear();
    close();
    render();
  }));
  modal("Select links", [box]);
}
function toggle(id, shift) {
  if (shift && visible.includes(rangeAnchor)) {
    const a = visible.indexOf(id),
      b = visible.indexOf(rangeAnchor);
    for (const k of visible.slice(Math.min(a, b), Math.max(a, b) + 1)) selected.add(k);
  } else if (selected.has(id)) selected.delete(id);else selected.add(id);
  rangeAnchor = id;
  paintSelection?.();
}
function matching() {
  const matches = searchPredicate(query);
  const filter = x => view === "star" ? x.star : view === "quick" ? x.quick : view === "task" ? Boolean(x.task) : true;
  const out = [];
  const specialView = ["star", "quick", "task"].includes(view);
  const includedFolders = new Map();
  function folderMatches(parent) {
    if (!specialView || !parent) return false;
    const checked = new Set();
    let next = s.db.items[parent];
    let pass = false;
    while (next?.kind === "folder" && !next.deleted && !checked.has(next.id)) {
      if (includedFolders.has(next.id)) { pass = includedFolders.get(next.id); break; }
      checked.add(next.id);
      if (filter(next)) { pass = true; break; }
      next = s.db.items[next.parent];
    }
    for (const id of checked) includedFolders.set(id, pass);
    return pass;
  }
  for (const g of groups()) {
    if (folderId() && !M.below(s.db, g, folderId())) continue;
    if (view.startsWith("group=") && g.id !== view.slice(6)) continue;
    const groupPass = filter(g) || folderMatches(g.parent);
    const context = [path(s.db.items[g.parent]), g.title, g.note].join(" ");
    const matchGroup = matches(context);
    const tabs = g.tabs.filter(t => (groupPass || filter(t)) &&
      (matchGroup || matches([context, t.title, t.url, t.note].join(" "), t.url)));
    if (tabs.length || groupPass && matchGroup) out.push({
      ...g,
      collapsed: M.locked(s.db, g) && lockedCollapse.has(g.id) ? lockedCollapse.get(g.id) : g.collapsed,
      tabs
    });
  }
  if (sort === "name") out.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "new") out.sort((a, b) => b.created - a.created);
  if (sort === "size") out.sort((a, b) => b.tabs.length - a.tabs.length || M.order(a, b));
  return out;
}
async function openTabs(ids, e = {}, opts = {}) {
  const r = await request("restore", {
    ids,
    keep: !!(e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1),
    background: !!(e.ctrlKey || e.metaKey || e.button === 1),
    ...opts
  });
  say(plural(r.opened, "tab") + " opened" + (r.failed ? " · " + r.failed + " could not be opened" : ""));
  await refresh();
}
function movePrompt(ids) {
  closeDrawer();
  const kind = s.db.items[ids[0]]?.kind;
  function showPicker(title, nodes, actions) {
    if (kind === "group" && sort !== "manual") {
      nodes.push(el("p", "Choose Manual order in the library to see the group’s new position.", "hint"));
    }
    modal(title, nodes, actions);
  }
  openMovePicker({db: s.db, ids: sortedMoveIds(ids), modal: showPicker, close, onMove: async (...args) => {
    await performMove(...args);
    requestAnimationFrame(() => {
      if (!dialog.open) (page.querySelector('[data-move-id="' + ids[0] + '"]') || page).focus({preventScroll:true});
    });
  }});
}
function movingHelp() {
  const list = el("ul", undefined, "moving-help");
  for (const [lead, detail] of [
    ["Drag a grip", "Use the six dots beside a tab, group or folder. Check several tabs first to move them together."],
    ["Follow the marker", "A line shows the insertion point. A highlighted group or folder receives the items. Tabs dropped on a folder start a new group."],
    ["Choose a position", "Tap a grip or focus it and press Enter for the Move dialog. Choose Manual order in the library to see group positions."],
    ["Cancel or undo", "Press Escape to cancel a drag. Choose Undo after a move to restore the previous positions."]
  ]) {
    const entry = el("li");
    entry.append(el("b", lead), el("span", detail));
    list.append(entry);
  }
  modal("How to move items", [list]);
}
async function trashWithUndo(action, ids) {
  const {count, batch} = await edit(action, {ids});
  if (!count) return;
  say(plural(count, "item") + " moved to Trash.", {label: "Undo", run: async () => {
    await edit("recover", {batch});
    say("Restored to the library.");
  }});
}
function removePrompt(ids) {
  submit("Move to Trash?", [el("p", plural(ids.length, "selected item") + " will be available in Trash.")], async () => {
    await trashWithUndo("trashWithUndo", ids);
    selected.clear();
    render();
  }, "Move to Trash");
}
function itemMenu(x) {
  const commands = el("div", undefined, "menu");
  function action(name, fn) {
    commands.append(button(name, fn));
  }
  function set(name, field, value) {
    action(name, async () => {
      await edit("set", {
        ids: [x.id],
        field,
        value
      });
      close();
    });
  }
  action("Rename", () => {
    const n = input(x.title);
    submit("Rename " + x.kind, [label("Name", n)], () => edit("set", {
      ids: [x.id],
      field: "title",
      value: n.value.trim() || "Untitled"
    }));
  });
  action("Edit note", () => {
    const n = el("textarea");
    n.value = x.note || "";
    submit("Edit note", [label("Note", n)], () => edit("set", {
      ids: [x.id],
      field: "note",
      value: n.value
    }));
  });
  set(x.star ? "Remove star" : "Add star", "star", !x.star);
  set(x.quick ? "Remove from quick list" : "Add to quick list", "quick", !x.quick);
  set(x.task === "todo" ? "Complete task" : "Mark as task", "task", x.task === "todo" ? "done" : "todo");
  if (x.task) set("Clear task", "task", "");
  set(x.locked ? "Unlock" : "Lock", "locked", !x.locked);
  action("Move…", () => movePrompt([x.id]));
  const siblings = M.children(s.db, x.parent, x.kind),
    index = siblings.findIndex(v => v.id === x.id);
  if (index > 0) action("Move up", async () => {
    await performMove("dropItems", {
      ids: [x.id],
      parent: x.parent,
      before: siblings[index - 1].id
    }, "", "Moved “" + x.title + "” up.");
    close();
  });
  if (index >= 0 && index < siblings.length - 1) action("Move down", async () => {
    await performMove("dropItems", {
      ids: [x.id],
      parent: x.parent,
      after: siblings[index + 1].id
    }, "", "Moved “" + x.title + "” down.");
    close();
  });
  if (x.kind === "group") {
    const tabs = M.children(s.db, x.id, "tab");
    action("Copy links", async () => {
      await navigator.clipboard.writeText(tabs.map(t => t.url).join("\n"));
      close();
      say("Links copied.");
    });
    action("Share as web page", () => sharePrompt([{
      ...x,
      tabs
    }]));
    action("Open in new window", async () => {
      close();
      await openTabs(tabs.map(t => t.id), {}, {
        target: "new"
      });
    });
    action("Merge into group…", () => {
      const dest = select(M.all(s.db, "group").filter(g => g.id !== x.id && !M.locked(s.db, g)).map(g => [g.id, path(g)]));
      submit("Merge group", [label("Destination", dest)], () => edit("merge", {
        ids: [x.id],
        parent: dest.value
      }), "Merge");
    });
  }
  if (x.kind === "folder") action("Share folder links", () => sharePrompt(groups().filter(g => M.below(s.db, g, x.id))));
  if (x.kind === "tab") action("Copy link", async () => {
    await navigator.clipboard.writeText(x.url);
    close();
    say("Link copied.");
  });
  action("Move to Trash", () => removePrompt([x.id]));
  modal(x.title, [commands]);
}
function groupCard(g, shown, first) {
  const card = el("article", undefined, "card"),
    head = el("div", undefined, "cardhead"),
    real = g.id !== "recovered";
  if (real) {
    dropTarget(card, "group", g.id);
    dropTarget(head, "group", g.id);
    head.append(itemDrag.handle(g));
  }
  const collapse = button(g.collapsed ? "▸" : "▾", () => {
    if (M.locked(s.db, g)) {
      lockedCollapse.set(g.id, !g.collapsed);
      render();
      return;
    }
    return edit("set", {ids: [g.id], field: "collapsed", value: !g.collapsed});
  }, "icon", g.collapsed ? "Expand group" : "Collapse group");
  collapse.replaceChildren(icon(g.collapsed && !query ? "right" : "down"));
  if (real) head.append(collapse);
  collapse.setAttribute("aria-expanded", String(!g.collapsed || !!query));
  if (query) {
    collapse.disabled = true;
    collapse.title = "Matching groups expand during search";
  }
  const text = el("div", undefined, "grow");
  text.append(el("h2", g.title), el("small", [plural(g.tabs.length, "tab"), g.parent ? path(s.db.items[g.parent]) : "", g.locked ? "Locked" : "", g.task === "todo" ? "To do" : g.task === "done" ? "Done" : "", g.private ? "Private window" : ""].filter(Boolean).join(" · ")));
  const symbol = el("span", undefined, "group-symbol");
  symbol.append(icon("group"));
  head.append(symbol, text);
  if (real) head.append(starButton(g, "group"));
  if (shown.length && shown.length < g.tabs.length) text.append(el("small", "Showing " + (first + 1) + "–" + (first + shown.length) + " of " + g.tabs.length));
  const open = button("Restore", e => openTabs(g.tabs.map(t => t.id), e), "restore-button", "Restore all " + plural(g.tabs.length, "matching tab") + " in " + g.title);
  open.prepend(icon("restore"));
  open.disabled = !g.tabs.length;
  head.append(open);
  if (real) head.append(menuButton(g));
  card.append(head);
  if (g.note) card.append(el("div", g.note, "note"));
  if (!g.collapsed || query) {
    if (!g.tabs.length) card.append(el("div", "Drop saved tabs here.", "note"));
    for (const t of shown) {
      const row = el("div", undefined, "tabrow");
      if (real) dropTarget(row, "tab", t.id);
      const check = input("", "checkbox");
      check.id = "select-" + t.id;
      check.checked = selected.has(t.id);
      check.setAttribute("aria-label", "Select " + t.title);
      check.onclick = e => toggle(t.id, e.shiftKey);
      check.oncontextmenu = e => {
        e.preventDefault();
        selectionMenu(g.tabs.map(t => t.id));
      };
      const fav = el("img", undefined, "fav");
      fav.alt = "";
      fav.loading = "lazy";
      fav.src = chrome.runtime.getURL("/_favicon/?pageUrl=" + encodeURIComponent(t.url) + "&size=32");
      const info = el("div", undefined, "grow"),
        a = el("a", t.title || t.url);
      a.href = t.url;
      a.title = t.url;
      const openLink = e => {
        e.preventDefault();
        openTabs([t.id], e).catch(report);
      };
      a.onclick = openLink;
      a.onauxclick = e => {
        if (e.button === 1) openLink(e);
      };
      info.append(a, el("small", [new URL(t.url).host || t.url, t.note, t.task === "todo" ? "To do" : t.task === "done" ? "Done" : "", t.pin ? "Pinned" : ""].filter(Boolean).join(" · ")));
      row.append(itemDrag.handle(t), check, fav, info, starButton(t, "tab"), menuButton(t));
      card.append(row);
    }
  }
  return card;
}
function starButton(item, kind) {
  const b = button("", () => edit("set", {ids: [item.id], field: "star", value: !item.star}),
    "icon star-button" + (kind === "tab" ? " rowstar" : ""), (item.star ? "Unstar " : "Star ") + item.title);
  b.setAttribute("aria-pressed", String(!!item.star));
  b.append(icon("star"));
  return b;
}
function menuButton(item) {
  const kind = item.kind[0].toUpperCase() + item.kind.slice(1);
  const b = button("", () => itemMenu(item), "icon more-button", kind + " actions for " + item.title);
  b.append(icon("more"));
  return b;
}
function library() {
  const count = groups().reduce((sum, group) => sum + group.tabs.length, 0),
    ng = groups().filter(group => group.id !== "recovered").length;
  title(routeName(), view === "library" ? plural(count, "saved tab") + " in " + plural(ng, "group") : undefined);
  if (folderId() && s.db.items[folderId()] && !s.db.items[folderId()].deleted) page.append(button("Folder actions", () => itemMenu(s.db.items[folderId()])));
  const tools = el("div", undefined, "toolbar"),
    search = input(query, "search");
  search.id = "search";
  search.placeholder = "Search tabs or use site:example.com";
  search.setAttribute("aria-label", "Search saved tabs");
  search.oninput = () => {
    query = search.value;
    pageIndex = 0;
    selected.clear();
    rangeAnchor = "";
    drawResults();
  };
  const wrap = el("div", undefined, "search");
  const shortcut = el("kbd", "/");
  shortcut.setAttribute("aria-hidden", "true");
  wrap.append(icon("search"), search, shortcut);
  const sortSelect = select([["manual", "Manual order"], ["new", "Newest first"], ["name", "Name A–Z"], ["size", "Most tabs first"]], sort);
  sortSelect.setAttribute("aria-label", "Sort groups");
  sortSelect.onchange = () => {
    sort = sortSelect.value;
    pageIndex = 0;
    drawResults();
  };
  tools.append(wrap, sortSelect);
  for (const kind of ["group", "folder"]) {
    const create = button(kind === "group" ? "Group" : "Folder", () => newItem(kind), "create-item", "Create " + kind);
    create.prepend(icon("plus"));
    tools.append(create);
  }
  page.append(tools);
  const results = el("div");
  page.append(results);
  let allFolders = false;
  function drawResults() {
    results.replaceChildren();
    const out = matching();
    const slice = libraryPage(out, pageIndex, !!query);
    pageIndex = slice.current;
    if (query) {
      const summary = el("p", plural(out.reduce((sum, group) => sum + group.tabs.length, 0), "matching tab") + " in " + plural(out.length, "group"), "result-count");
      summary.setAttribute("role", "status");
      results.append(summary);
    }
    let folderCount = 0;
    if ((view === "library" || folderId()) && !query) {
      const grid = el("div", undefined, "folder-grid");
      const direct = folders().filter(x => x.parent === folderId() || !folderId() && x.parent && (!s.db.items[x.parent] || s.db.items[x.parent].deleted));
      const counts = new Map();
      for (const x of [...folders(), ...groups()]) {
        const c = counts.get(x.parent) || {folder: 0, group: 0};
        c[x.kind]++;
        counts.set(x.parent, c);
      }
      folderCount = direct.length;
      for (const f of allFolders ? direct : direct.slice(0, 6)) {
        const row = el("div", undefined, "folderrow");
        const tile = button("", () => go("folder=" + f.id), "folder-pill", "Open folder " + f.title);
        const copy = el("span", undefined, "tile-copy");
        const c = counts.get(f.id);
        const details = c ? [c.folder && plural(c.folder, "folder"), c.group && plural(c.group, "group")].filter(Boolean).join(" · ") : "Empty folder";
        copy.append(el("b", f.title), el("small", details));
        tile.append(icon("folder"), copy);
        dropTarget(row, "folder", f.id);
        row.append(itemDrag.handle(f), tile, menuButton(f));
        grid.append(row);
      }
      if (direct.length) {
        const head = el("div", undefined, "folder-list-head");
        head.append(el("h2", "Folders", "collection-heading"));
        if (direct.length > 6) {
          const more = button(allFolders ? "Show fewer" : "Show all " + direct.length, () => {
            allFolders = !allFolders;
            drawResults();
            $("#folder-count-toggle")?.focus({preventScroll:true});
          }, "text-control");
          more.id = "folder-count-toggle";
          more.setAttribute("aria-expanded", String(allFolders));
          head.append(more);
        }
        results.append(head, grid);
      }
    }
    visible = slice.entries.flatMap(entry => entry.tabs.map(t => t.id));
    for (const id of selected) if (s.db.items[id]?.deleted) selected.delete(id);
    const selectionArea = el("div", undefined, "selection-area");
    if (out.length) results.append(selectionArea);
    paintSelection = () => {
      selectionArea.replaceChildren();
      const check = input("", "checkbox");
      const totalChecked = visible.filter(id => selected.has(id)).length;
      check.checked = !!visible.length && totalChecked === visible.length;
      check.indeterminate = totalChecked > 0 && totalChecked < visible.length;
      check.disabled = !visible.length;
      check.id = "select-page";
      check.onchange = () => {
        for (const id of visible) check.checked ? selected.add(id) : selected.delete(id);
        paintSelection();
        $("#select-page")?.focus({preventScroll: true});
      };
      const control = el("label", undefined, "page-check");
      control.append(check, el("span", "Select page"));
      const header = el("div", undefined, "group-list-head");
      const caption = el("div", undefined, "group-list-caption");
      caption.append(el("h2", "Saved groups", "collection-heading"), button("How to move", movingHelp, "text-control moving-help-button"));
      header.append(caption, control);
      if (!selected.size) selectionArea.append(header);
      for (const id of visible) {
        const box = $("#select-" + id);
        if (box) box.checked = selected.has(id);
      }
      selectionArea.dataset.active = String(!!selected.size);
      if (!selected.size) return;
      const ids = [...selected],
        bar = el("div", undefined, "selection");
      const count = el("b", selected.size + " selected");
      count.setAttribute("role", "status");
      bar.append(control, count, button("Restore", async e => {
        await openTabs(ids, e);
        selected.clear();
        render();
      }), button("Move", () => movePrompt(ids)), button("Star", () => edit("set", {
        ids,
        field: "star",
        value: true
      })), button("Copy", async () => {
        await navigator.clipboard.writeText(ids.map(k => s.db.items[k].url).join("\n"));
        say("Links copied.");
      }), button("Share", () => sharePrompt([{
        title: "Selected links",
        tabs: ids.map(k => s.db.items[k])
      }])), button("Trash", () => removePrompt(ids)), button("Clear", () => {
        selected.clear();
        paintSelection();
      }));
      selectionArea.append(bar);
    };
    paintSelection();
    if (!out.length) {
      const firstVisit = view === "library" && !query && !folderCount;
      const box = empty(query ? "No matching links" : firstVisit ? "Save your first tabs" : "Nothing here yet",
        query ? "Try another title, domain or note." : firstVisit ? "Save an open window or bring in a collection you already use." : undefined);
      if (firstVisit) box.append(flex(button("Choose tabs to save", () => go("capture"), "primary"), button("Import a collection", () => go("transfer"))));
      if (query) box.append(button("Clear search", () => { search.value = ""; search.oninput(); search.focus(); }));
      results.append(box);
    }
    if (slice.pages > 1) results.append(pager(pageIndex, slice.pages, changePage));
    for (const {group, tabs, first} of slice.entries) results.append(groupCard(group, tabs, first));
    if (slice.pages > 1) results.append(pager(pageIndex, slice.pages, changePage));
    if (out.length) {
      const parent = folderId() || (view.startsWith("group=") && s.db.items[view.slice(6)]?.parent) || "";
      const bottom = el("div", "Drop tabs here to create a group", "dropzone");
      dropTarget(bottom, "new-group", parent);
      results.append(bottom);
    }
  }
  function changePage(index) {
    pageIndex = index;
    rangeAnchor = "";
    drawResults();
    results.querySelector(".pager-label")?.focus();
  }
  drawResults();
}
function pager(current, total, change) {
  const nav = el("div", undefined, "pager");
  const prev = button("Previous", () => change(current - 1));
  const next = button("Next", () => change(current + 1));
  prev.disabled = current === 0;
  next.disabled = current + 1 >= total;
  const caption = el("span", "Page " + (current + 1) + " of " + total, "pager-label");
  caption.tabIndex = -1;
  nav.append(prev, caption, next);
  return nav;
}
function duplicatesPage() {
  const sets = duplicateSets(s.db);
  const extras = sets.reduce((sum, tabs) => sum + tabs.length - 1, 0);
  title("Duplicates", extras + (extras === 1 ? " extra copy across " : " extra copies across ") + sets.length + (sets.length === 1 ? " repeated address" : " repeated addresses"));
  if (!sets.length) return page.append(empty("No duplicate addresses"));
  const pages = Math.ceil(sets.length / 20);
  pageIndex = Math.min(pageIndex, pages - 1);
  for (const tabs of sets.slice(pageIndex * 20, (pageIndex + 1) * 20)) {
    const row = el("article", undefined, "panel manage-row duplicate-set");
    const info = el("div", undefined, "grow");
    info.append(el("h3", tabs[0].title || tabs[0].url), el("p", tabs[0].url, "address"), el("small", tabs.length + " copies" + (tabs[0].private ? " · Private window" : "")));
    row.append(info, button("Review copies", () => reviewCopies(tabs)));
    page.append(row);
  }
  if (pages > 1) page.append(pager(pageIndex, pages, index => {
    pageIndex = index;
    render();
    $(".pager-label")?.focus();
  }));
}
function reviewCopies(tabs) {
  const chosen = new Set();
  const suggestion = suggestedCopies(s.db, tabs);
  let index = 0;
  function draw() {
    const location = el("p", tabs[0].url, "address");
    const pick = button("Select plain extras", () => {
      chosen.clear();
      for (const t of suggestion) chosen.add(t.id);
      draw();
    });
    pick.disabled = !suggestion.length;
    const clear = button("Clear", () => { chosen.clear(); draw(); });
    const list = el("div", undefined, "copy-list");
    const remove = button("", async () => {
      remove.disabled = true;
      try {
        await trashWithUndo("cleanCopiesWithUndo", [...chosen]);
        close();
      } catch (error) {
        close();
        await refresh();
        throw error;
      }
    }, "danger");
    function countSelection() {
      clear.disabled = !chosen.size;
      remove.disabled = !chosen.size || chosen.size === tabs.length;
      remove.textContent = "Move to Trash (" + chosen.size + ")";
    }
    for (const t of tabs.slice(index * 40, (index + 1) * 40)) {
      const locked = M.locked(s.db, t);
      const check = input("", "checkbox");
      check.checked = chosen.has(t.id);
      check.disabled = locked;
      check.onchange = () => {
        if (check.checked) chosen.add(t.id); else chosen.delete(t.id);
        countSelection();
      };
      const detail = el("span", undefined, "copy-detail");
      const flags = [locked && "Locked", t.star && "Starred", t.quick && "Quick list", t.task && "Task", t.pin && "Pinned", t.native && "Chrome tab group"].filter(Boolean);
      detail.append(el("b", t.title), el("small", [path(s.db.items[t.parent]) || "Recovered tabs", ...flags, t.note].filter(Boolean).join(" · ")));
      const line = el("label", undefined, "check");
      line.append(check, detail);
      list.append(line);
    }
    if (tabs.length > 40) list.append(pager(index, Math.ceil(tabs.length / 40), next => { index = next; draw(); }));
    countSelection();
    modal("Review duplicate copies", [location, el("p", "Choose copies to move to Trash. Keep at least one. Plain extras have no notes, stars, tasks or other saved flags.", "hint"), flex(pick, clear), list], [remove]);
  }
  draw();
}
function trash() {
  title("Trash", "Recover saved links, groups and folders.");
  const rows = Object.values(s.db.items).filter(M.visibleInTrash).sort((a, b) => b.stamps.deleted[0] - a.stamps.deleted[0]);
  const batches = new Map();
  for (const x of rows) {
    const key = x.bin || x.id;
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(x);
  }
  const pages = Math.max(1, Math.ceil(batches.size / 40));
  pageIndex = Math.min(pageIndex, pages - 1);
  for (const batch of [...batches.values()].slice(pageIndex * 40, (pageIndex + 1) * 40)) {
    const ids = new Set(batch.map(item => item.id));
    const top = batch.find(item => !ids.has(item.parent)) || batch[0];
    const p = el("div", undefined, "panel manage-row");
    p.append(el("span", top.title + " · " + plural(batch.length, "item")), button("Recover", () => edit("recover", {
      ids: [top.id]
    })));
    page.append(p);
  }
  if (!rows.length) page.append(empty("Trash is empty"));
  if (pages > 1) page.append(pager(pageIndex, pages, index => {
    pageIndex = index;
    render();
    $(".pager-label")?.focus();
  }));
}
async function collect(mode, group, source = {}) {
  const w = await chrome.windows.getCurrent();
  const out = await request("capture", {
    windowId: w.id,
    ...source,
    mode,
    group
  });
  say(plural(out.added, "tab") + " saved · " + out.closed + " closed" + (out.duplicates ? " · " + out.duplicates + " duplicate(s) left open" : ""));
  await refresh();
}
function capturePage() {
  title("Save tabs");
  const p = panel("Choose what to save"),
    mode = select(choices, "window"),
    group = select([["", "New or recent group"], ...M.all(s.db, "group").filter(x => !M.locked(s.db, x)).map(g => [g.id, path(g)])]);
  const keepOpen = input("", "checkbox");
  keepOpen.checked = s.prefs.keepOpen;
  const keepLabel = el("label", undefined, "check");
  keepLabel.append(keepOpen, el("span", "Keep browser tabs open"));
  async function source() {
    const {captureSource} = await chrome.storage.session.get("captureSource");
    const windowId = (await chrome.windows.getCurrent()).id;
    return captureSource?.windowId === windowId ? captureSource : {windowId};
  }
  const save = button("", async () => {
    if (save.disabled) return;
    save.disabled = true;
    try {
      await collect(mode.value, group.value, {...await source(), keepOpen: keepOpen.checked});
      await chrome.storage.session.remove("captureSource");
      go("library");
    } finally { save.disabled = false; }
  }, "primary");
  const caption = () => { save.textContent = keepOpen.checked ? "Save a copy" : "Save and close tabs"; };
  keepOpen.onchange = caption;
  caption();
  p.append(label("Tabs", mode), label("Destination", group), keepLabel, captureCount(mode, source), save);
  page.append(p);
}
function preferences() {
  title("Preferences");
  const p = panel("Capture and restore"),
    grid = el("div", undefined, "settings-grid"),
    controls = {};
  const sel = (k, t, opts) => {
    controls[k] = select(opts, s.prefs[k]);
    grid.append(label(t, controls[k]));
  };
  sel("toolbar", "Toolbar click", [["window", "Save this window"], ["popup", "Show capture menu"], ["library", "Open library"]]);
  sel("captureFolder", "Save new windows in", [["", "Library root"], ...folders().filter(f => !M.locked(s.db, f)).map(f => [f.id, path(f)])]);
  sel("target", "Restore tabs into", [["current", "Current window"], ["new", "New window"], ["smart", "New window unless library is alone"]]);
  sel("duplicates", "Duplicate URLs", [["allow", "Save duplicates"], ["skip", "Leave duplicates open"]]);
  sel("theme", "Appearance", [["auto", "Follow system"], ["light", "Light"], ["dark", "Dark"]]);
  sel("density", "Library row spacing", [["comfortable", "Comfortable"], ["compact", "Compact"]]);
  p.append(grid);
  for (const [k, t] of [["keepOpen", "Keep browser tabs open after saving"], ["pinned", "Include pinned tabs in bulk saves"], ["keep", "Keep saved entries after restoring"], ["native", "Remember Chrome tab group names and colors"], ["lazy", "Discard background tabs after restoring"], ["startup", "Open the library when Chrome starts"], ["showAfter", "Show the library after saving tabs"]]) {
    const check = input("", "checkbox");
    check.checked = s.prefs[k];
    controls[k] = check;
    const l = el("label", undefined, "check");
    l.append(check, el("span", t));
    p.append(l);
  }
  const exc = el("textarea");
  exc.value = s.prefs.exclusions;
  controls.exclusions = exc;
  p.append(label("Excluded websites", exc, "Enter one domain per line. Subdomains are included."), button("Save preferences", async () => {
    const data = {};
    for (const [k, n] of Object.entries(controls)) data[k] = n.type === "checkbox" ? n.checked : n.value;
    await request("prefs", {
      prefs: data
    });
    await refresh();
    say("Preferences saved.");
  }, "primary"));
  page.append(p);
  page.append(backupPanel());
  const k = panel("Keyboard shortcuts");
  k.append(el("p", "Press / to search the library. In Chrome’s address bar, type 11, press Space, then enter your search. Hold Ctrl, Cmd, or Shift when restoring to keep a saved copy."), button("Chrome shortcut settings", () => chrome.tabs.create({
    url: "chrome://extensions/shortcuts"
  })));
  page.append(k);
  const help = panel("Setup and recovery");
  help.append(button("Open setup guide", () => chrome.tabs.create({
    url: chrome.runtime.getURL("guide.html")
  })));
  page.append(help);
}
function transfer() {
  title("Import & export");
  renderTransfer({page, db: s.db, groups, submit, edit, go});
}
function downloadPage(collections) {
  const safe = collections.map(g => ({
    ...g,
    tabs: g.tabs.filter(t => M.shareableURL(t.url))
  }));
  const esc = M.escapeHTML;
  const body = safe.map(g => '<section><h2>' + esc(g.title) + '</h2><button data-copy>Copy links</button> <button data-open>Open all</button><ol>' + g.tabs.map(t => '<li><a target="_blank" rel="noopener noreferrer" href="' + esc(t.url) + '">' + esc(t.title) + '</a></li>').join("") + '</ol></section>').join("");
  const code = 'document.onclick=async e=>{const s=e.target.closest("section");if(!s)return;const links=[...s.querySelectorAll("a")];if(e.target.hasAttribute("data-open")){links.forEach(a=>window.open(a.href,"_blank","noopener"));document.querySelector("output").textContent="Allow pop-ups here to open multiple tabs.";}if(e.target.hasAttribute("data-copy")){const t=links.map(a=>a.href).join("\\n");try{await navigator.clipboard.writeText(t);document.querySelector("output").textContent="Links copied.";}catch{const a=document.createElement("textarea");s.append(a);a.value=t;a.select();document.execCommand("copy");}}};';
  download("TabHarbor-shared-links.html", '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shared collection · Tab Harbor</title><style>:root{color-scheme:light dark;font:16px/1.6 system-ui}body{max-width:800px;margin:3rem auto;padding:0 1.5rem}h1{font:2.6rem Georgia}li{padding:.3rem;overflow-wrap:anywhere}button{padding:.5rem .8rem;cursor:pointer}a{color:light-dark(#1c6450,#a2d9be)}</style><small>TAB HARBOR</small><h1>Shared collection</h1>' + body + '<output></output><script>' + code + '</script></html>', "text/html");
}
const shareURL = id => s.cloud.url + "?share=" + id;
function shareResult(id) {
  const url = shareURL(id),
    field = input(url);
  field.readOnly = true;
  const a = el("a", "Open shared page");
  a.href = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  modal("Shared page", [label("Anyone with this link can read the list", field), qrImage(url), a], [button("Copy link", async () => {
    await navigator.clipboard.writeText(url);
    say("Share link copied.");
  }, "primary")]);
}
function sharePrompt(inputGroups) {
  const data = inputGroups.map(g => ({
    title: g.title,
    tabs: g.tabs.filter(t => M.shareableURL(t.url)).map(({
      url,
      title
    }) => ({
      url,
      title
    }))
  })).filter(g => g.tabs.length);
  if (!data.length) throw Error("Choose at least one web link to share.");
  const p = el("p", plural(data.reduce((n, g) => n + g.tabs.length, 0), "web link") + " will be included. Shared pages contain the group names, tab titles and web addresses. Links with embedded usernames or passwords are skipped.");
  const actions = [button("Download HTML", () => downloadPage(data))];
  if (s.cloud?.mode === "bridge") {
    const id = (crypto.randomUUID() + crypto.randomUUID()).replaceAll("-", "");
    const publish = button("Publish link", async () => {
      publish.disabled = true;
      try {
        await request("share", {
          args: {
            id,
            groups: data,
            qr: qrMatrix(shareURL(id))
          }
        });
        shareResult(id);
      } finally {
        publish.disabled = false;
      }
    }, "primary");
    actions.push(publish);
  } else actions.push(button("Set up shared links", () => {
    close();
    go("drive");
  }));
  modal("Share as a web page", [p, el("p", s.cloud?.mode === "bridge" ? "Anyone with the published link can read this snapshot. Revoke it in Google Drive settings." : "Download a standalone page, or connect the Google Drive web app to publish a revocable link.", "hint")], actions);
}
function connect(mode) {
  const key = input("", "password"),
    url = input("", "url"),
    token = input("", "password");
  key.autocomplete = token.autocomplete = "off";
  key.spellcheck = token.spellcheck = false;
  const reveal = button("Show key", () => {
    key.type = key.type === "password" ? "text" : "password";
  });
  const gen = button("Generate key", () => {
    key.value = newKey();
    key.type = "text";
  });
  const copy = button("Copy key", async () => {
    if (!key.value) throw Error("Generate or enter a key first.");
    await navigator.clipboard.writeText(key.value);
    say("Recovery key copied.");
  });
  const nodes = [];
  if (mode === "bridge") {
    url.placeholder = "https://script.google.com/macros/s/…/exec";
    nodes.push(label("Web app URL", url), label("Pairing token", token));
  } else nodes.push(el("p", "Choose the same dedicated subfolder in Google Drive for desktop on each computer."));
  nodes.push(label("Recovery key", key, "For your first device, generate a key and keep a copy. On another device, enter the same key."), flex(gen, reveal, copy));
  const ack = input("", "checkbox"),
    ackLabel = el("label", undefined, "check");
  ackLabel.append(ack, el("span", "I have saved a copy of my recovery key."));
  nodes.push(ackLabel);
  submit(mode === "bridge" ? "Connect Drive web app" : "Connect Drive folder", nodes, async () => {
    if (!ack.checked) throw Error("Save your recovery key before connecting.");
    if (!/^[\w-]{43}$/.test(key.value.trim())) throw Error("Enter or generate a recovery key.");
    let config = {
      mode,
      key: key.value.trim()
    };
    if (mode === "bridge") {
      config.url = endpoint(url.value.trim());
      config.token = token.value.trim();
      if (!/^[a-f0-9]{64}$/.test(config.token)) throw Error("The pairing token contains 64 letters and digits.");
      const ok = await chrome.permissions.request({
        origins: ["https://script.google.com/*", "https://script.googleusercontent.com/*"]
      });
      if (!ok) throw Error("Google web app access is required for this connection.");
    } else {
      const handle = await window.showDirectoryPicker({
        id: "tab-harbor-drive",
        mode: "readwrite"
      });
      config.name = handle.name;
      config.slot = crypto.randomUUID();
      await folderHandle(config.slot, handle);
    }
    await request("connect", {
      config
    });
    await refresh();
    say("Google Drive connected.");
  }, "Connect");
}
function drive() {
  title("Google Drive", "Encrypted backup and sync across your Chrome profiles.");
  const c = s.cloud;
  if (!c) {
    const p = panel("Google Drive for desktop");
    p.append(el("p", "Select a folder already synced by Google Drive. Use the same folder and recovery key on your other computers."), button("Choose Drive folder", () => connect("folder"), "primary"));
    page.append(p);
    const b = panel("Google Drive web app");
    b.append(el("p", "Sync directly to your Google account and publish revocable link collections. Deploy the included personal web app once."), flex(button("Open setup guide", () => chrome.tabs.create({
      url: chrome.runtime.getURL("guide.html")
    })), button("Connect web app", () => connect("bridge"))));
    page.append(b);
    page.append(backupPanel());
    return;
  }
  const top = panel(c.mode === "folder" ? "Drive folder · " + c.name : "Drive web app");
  top.append(el("p", s.status.error || (s.dirty ? "Changes queued. " : "") + (s.status.last ? "Last " + (c.mode === "folder" ? "folder update" : "sync") + " · " + date(s.status.last) : "Waiting for first sync."), s.status.error ? "error" : "muted"));
  if (c.mode === "folder") top.append(el("p", "Google Drive for desktop uploads and downloads the encrypted files in this folder.", "hint"));
  top.append(flex(button("Sync now", async () => {
    try {
      await request("sync");
      say("Sync complete.");
    } finally {
      await refresh();
    }
  }, "primary"), button("Back up now", async () => {
    await request("backup");
    await refresh();
    say("Dated backup saved.");
  }), button("Show recovery key", async () => {
    const k = await request("recovery");
    const f = input(k);
    f.readOnly = true;
    modal("Recovery key", [label("Use this key on your other devices", f)], [button("Copy key", async () => {
      await navigator.clipboard.writeText(k);
      say("Recovery key copied.");
    })]);
  })));
  if (c.mode === "folder") top.append(button("Renew folder access", async () => {
    const {
      cloud
    } = await chrome.storage.local.get("cloud");
    const handle = await folderHandle(cloud.slot);
    if (!handle || (await handle.requestPermission({
      mode: "readwrite"
    })) !== "granted") throw Error("Folder access was not granted.");
    await request("sync");
    await refresh();
  }));
  top.append(button("Disconnect this device", () => submit("Disconnect this device?", [el("p", "Your local library and Drive files stay available. Keep the recovery key for reconnecting.")], async () => {
    await request("disconnect");
    await refresh();
  }, "Disconnect")));
  page.append(top);
  const b = panel("Backup history");
  b.append(el("p", "A dated snapshot is saved on the first write of each day. Restore adds a folder to your current library."), button("Show backups", async () => {
    const list = await request("backups"),
      area = el("div", undefined, "stack");
    if (!list.length) area.append(el("p", "No dated backups yet."));
    for (const x of list) area.append(button("Recover " + date(x.date), () => submit("Recover backup?", [el("p", "Add the saved groups and folders from " + date(x.date) + " as a new folder.")], async () => {
      await request("restoreBackup", {
        id: x.id
      });
      await refresh();
      say("Backup recovered.");
    }, "Recover")));
    modal("Dated backups", [area]);
  }));
  page.append(b);
  page.append(backupPanel());
  const shares = panel("Shared pages");
  if (c.mode === "bridge") {
    shares.append(button("Manage shared pages", async () => {
      const list = await request("shares"),
        area = el("div", undefined, "stack");
      if (!list.length) area.append(el("p", "No published pages."));
      for (const x of list) {
        const row = el("div", undefined, "manage-row");
        row.append(button(x.title || date(x.date), () => shareResult(x.id)), button("Revoke", () => submit("Revoke this link?", [el("p", x.title || date(x.date))], async () => {
          await request("unshare", {
            args: {
              id: x.id
            }
          });
          say("Shared link revoked.");
        }, "Revoke"), "danger"));
        area.append(row);
      }
      modal("Published pages", [area]);
    }));
  } else shares.append(el("p", "Standalone HTML export is available in each group’s menu. To publish revocable pages, switch to the Google Drive web app."), button("Web app setup", () => chrome.tabs.create({
    url: chrome.runtime.getURL("guide.html")
  })));
  page.append(shares);
}
function backupPanel() {
  backupRefreshPending = false;
  return renderBackupSchedules({state: s, refresh: refreshBackupPanel, modal, close});
}
async function refreshBackupPanel() {
  const version = ++backupStateVersion;
  const {backupSettings} = await request("state");
  if (version === backupStateVersion) updateBackupSettings(backupSettings);
}
function updateBackupSettings(settings) {
  backupStateVersion++;
  s.backupSettings = settings;
  backupRefreshPending = true;
  refreshBackupPanelWhenIdle();
}
function refreshBackupPanelWhenIdle() {
  if (!backupRefreshPending || dialog.open || itemDrag.active) return;
  const panel = $("#backup-schedules");
  if (panel) panel.replaceWith(backupPanel());
}
const saveWindow = $("#save");
saveWindow.prepend(icon("save"));
saveWindow.onclick = async () => {
  if (saveWindow.disabled) return;
  saveWindow.disabled = true;
  saveWindow.setAttribute("aria-busy", "true");
  try { await collect("window"); } catch (error) { report(error); }
  finally { saveWindow.disabled = false; saveWindow.setAttribute("aria-busy", "false"); }
};
$("#capture-options").append(icon("down"));
$("#capture-options").onclick = async () => {
  try {
    await chrome.storage.session.remove("captureSource");
    go("capture");
  } catch (error) { report(error); }
};
$("#jump").prepend(icon("search"));
$("#jump").onclick = jump;
$("#jump-key").textContent = /Mac/i.test(navigator.platform) ? "⌘ K" : "Ctrl K";
$("#skip").onclick = e => { e.preventDefault(); page.focus(); };
document.addEventListener("keydown", e => {
  if (!dialog.open && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    jump();
    return;
  }
  if ($("#drawer").open) return;
  if (!dialog.open && e.key === "Escape" && selected.size && $("#search")) {
    selected.clear();
    rangeAnchor = "";
    paintSelection?.();
    return;
  }
  if (dialog.open || ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName)) return;
  if (e.key === "/" && $("#search")) {
    e.preventDefault();
    $("#search").focus();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && $("#search")) {
    e.preventDefault();
    selected = new Set(visible);
    paintSelection?.();
  }
  if (e.key === "Delete" && selected.size) removePrompt([...selected]);
});
window.addEventListener("hashchange", route);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => s && applyTheme(s.prefs));
chrome.storage.onChanged.addListener((change, area) => {
  if (area !== "local" || !s) return;
  if (change.notice?.newValue) {
    say(change.notice.newValue);
    chrome.action.setBadgeText({
      text: ""
    });
  }
  if (change.backupSettings) updateBackupSettings(change.backupSettings.newValue);
  // The next navigation or blur picks up updates deferred during editing.
  if (!change.db && !change.prefs && !change.cloud && !(view === "drive" && change.status)) return;
  refreshPending = true;
  if (["settings", "transfer"].includes(view) && !change.cloud) {
    return;
  }
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (refreshPending && !itemDrag.active && !dialog.open && document.activeElement?.id !== "search") refresh().catch(report);
  }, 100);
});
function refreshWhenIdle() {
  refreshBackupPanelWhenIdle();
  if (!refreshPending || ["settings", "transfer"].includes(view)) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (refreshPending && !itemDrag.active && !dialog.open && document.activeElement?.id !== "search") refresh().catch(report);
  }, 120);
}
dialog.addEventListener("close", refreshWhenIdle);
document.addEventListener("focusout", event => {
  if (event.target.id === "search") refreshWhenIdle();
});
initLinkDrop({getState: () => s, modal, close, edit, say, report});
route();
refresh().then(async () => {
  const {
    notice
  } = await chrome.storage.local.get("notice");
  if (notice) {
    say(notice);
    await chrome.storage.local.remove("notice");
    await chrome.action.setBadgeText({
      text: ""
    });
  }
}).catch(report);
