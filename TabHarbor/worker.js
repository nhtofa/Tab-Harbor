import * as M from "./model.js";
import * as C from "./cloud.js";
import { cleanCopies, searchPredicate } from "./collections.js";
import { importBookmarks } from "./bookmarks.js";
import { applyDrop, undoDrop } from "./drop-move.js";
import { importDroppedLinks } from "./link-drop.js";
import { createBackupManager, BACKUP_ALARM, emptyBackupSettings } from "./scheduled-backups.js";
import { createBackupDownloadClient, BACKUP_DOWNLOAD_TARGET } from "./backup-download-client.js";
const store = chrome.storage.local;
const deskURL = chrome.runtime.getURL("desk.html");
const modes = {
  window: "This window",
  current: "Current tab",
  selected: "Highlighted tabs",
  others: "Other tabs in this window",
  left: "Tabs to the left",
  right: "Tabs to the right",
  all: "All windows"
};
let queue = Promise.resolve();
const backupDownloads = createBackupDownloadClient(chrome);
const backups = createBackupManager({
  chrome,
  getState: state,
  createDownloadURL: backupDownloads.create,
  releaseDownloadURL: backupDownloads.release,
  backupDrive: async (s, options) => {
    await sync(s);
    return C.backup(s.db, s.cloud, options);
  }
});
function series(fn) {
  const p = queue.then(fn, fn);
  queue = p.catch(() => {});
  return p;
}
async function state() {
  const row = await store.get(["db", "device", "prefs", "cloud", "cache", "status", "backupSettings"]);
  if (!row.device) {
    row.device = M.id();
    await store.set({
      device: row.device
    });
  }
  return {
    ...row,
    db: row.db || M.blank(),
    prefs: {
      ...M.defaults,
      ...row.prefs
    },
    cache: row.cache || {
      dirty: true
    }
  };
}
async function schedule() {
  if (!(await chrome.alarms.get("flush"))) await chrome.alarms.create("flush", {
    when: Date.now() + 2000
  });
}
async function saved(s, local = {}) {
  s.cache = {
    ...s.cache,
    dirty: true
  };
  await store.set({
    db: s.db,
    cache: s.cache,
    ...local
  });
  if (s.cloud) await schedule();
}
function publicState(s) {
  return {
    db: s.db,
    prefs: s.prefs,
    cloud: s.cloud ? {
      mode: s.cloud.mode,
      name: s.cloud.name || "",
      url: s.cloud.url || ""
    } : null,
    status: s.status || {},
    backupSettings: s.backupSettings || emptyBackupSettings(),
    dirty: s.cache.dirty
  };
}
async function desk(windowId, hash = "") {
  let w = windowId;
  if (w === undefined) w = (await chrome.windows.getLastFocused({
    windowTypes: ["normal"]
  })).id;
  const list = await chrome.tabs.query({
    windowId: w
  });
  const t = list.find(t => t.url?.split("#")[0] === deskURL);
  if (t) {
    const props = {
      active: true
    };
    if (hash) props.url = deskURL + "#" + hash;
    await chrome.tabs.update(t.id, props);
    return t.id;
  }
  return (await chrome.tabs.create({
    windowId: w,
    url: deskURL + (hash ? "#" + hash : ""),
    active: true
  })).id;
}
function eligible(t, p, manual) {
  const url = M.safeURL(t.pendingUrl || t.url);
  if (!url || url.startsWith("chrome://newtab")) return false;
  const host = new URL(url).hostname.toLowerCase();
  const excluded = p.exclusions.toLowerCase().split(/[\s,]+/).filter(Boolean).some(d => host === d || host.endsWith("." + d));
  return manual || (!t.pinned || p.pinned) && !excluded;
}
async function capture(s, a, preview = false) {
  const w = a.windowId ?? (await chrome.windows.getLastFocused({
    windowTypes: ["normal"]
  })).id;
  const mode = a.mode || "window",
    wins = mode === "all" ? (await chrome.windows.getAll({
      windowTypes: ["normal"]
    })).map(x => x.id) : [w];
  const existing = new Set(M.all(s.db, "tab").map(x => x.url)),
    close = [],
    newGroups = [];
  let added = 0,
    duplicates = 0;
  if (a.group && (s.db.items[a.group]?.kind !== "group" || s.db.items[a.group].deleted || M.locked(s.db, s.db.items[a.group]))) throw Error("Choose an unlocked group.");
  const defaultFolder = s.db.items[s.prefs.captureFolder];
  const parent = defaultFolder?.kind === "folder" && !defaultFolder.deleted && !M.locked(s.db, defaultFolder) ? defaultFolder.id : "";
  for (const wid of wins) {
    const tabs = (await chrome.tabs.query({
      windowId: wid
    })).sort((a, b) => a.index - b.index);
    let focus = tabs.find(t => t.id === a.tabId) || tabs.find(t => t.active);
    if (focus?.url?.startsWith(deskURL) && !a.tabId && mode !== "window" && mode !== "all") focus = tabs.filter(t => M.safeURL(t.pendingUrl || t.url)).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0] || focus;
    if (!focus) continue;
    const range = tabs.filter(t => ({
      current: t.id === focus.id,
      others: t.id !== focus.id,
      selected: a.highlightedIds ? a.highlightedIds.includes(t.id) : t.highlighted,
      left: t.index < focus.index,
      right: t.index > focus.index,
      all: true,
      window: true
    })[mode] && eligible(t, s.prefs, mode === "current"));
    let group = a.group ? s.db.items[a.group] : null;
    if (!group && mode === "current") group = M.all(s.db, "group").filter(x => x.parent === parent && !M.locked(s.db, x) && Boolean(x.private) === Boolean(focus.incognito)).sort(M.order)[0];
    const native = new Map();
    let pos = group ? M.children(s.db, group.id, "tab").reduce((max, x) => Math.max(max, x.pos), -1) + 1 : 0;
    for (const t of range) {
      const url = M.safeURL(t.pendingUrl || t.url);
      if (mode !== "current" && s.prefs.duplicates === "skip" && existing.has(url)) {
        duplicates++;
        continue;
      }
      if (preview) {
        added++;
        existing.add(url);
        continue;
      }
      if (!group) {
        group = M.create(s.db, s.device, "group", {
          parent,
          title: "Window · " + new Date().toLocaleDateString(undefined, {
            month: "short",
            day: "numeric"
          }),
          pos: -Date.now() + newGroups.length,
          private: !!t.incognito
        });
        newGroups.push(group.id);
      }
      let tag = {};
      if (s.prefs.native && t.groupId >= 0) {
        if (!native.has(t.groupId)) {
          const ng = await chrome.tabGroups.get(t.groupId).catch(() => null);
          native.set(t.groupId, ng ? {
            native: M.id(),
            title: ng.title || "",
            color: ng.color,
            collapsed: ng.collapsed
          } : {});
        }
        const n = native.get(t.groupId);
        if (n.native) tag = {
          native: JSON.stringify(n)
        };
      }
      M.create(s.db, s.device, "tab", {
        parent: group.id,
        title: t.title || url,
        url,
        pos: pos++,
        pin: t.pinned,
        private: !!t.incognito,
        ...tag
      });
      close.push({
        id: t.id,
        url,
        wid
      });
      existing.add(url);
      added++;
    }
  }
  if (preview) return {eligible: added, duplicates};
  if (!added) {
    if (s.prefs.showAfter) await desk(w);
    return {
      added,
      duplicates,
      closed: 0
    };
  }
  // A failed durable write must leave every original tab open.
  await saved(s);
  if (a.keepOpen ?? s.prefs.keepOpen) {
    if (s.prefs.showAfter) await desk(w);
    return { added, duplicates, closed: 0 };
  }
  if (s.prefs.showAfter || close.length === (await chrome.tabs.query({})).length) await desk(w);
  let closed = 0;
  for (const c of close) {
    const t = await chrome.tabs.get(c.id).catch(() => null);
    if (t && M.safeURL(t.pendingUrl || t.url) === c.url) {
      try {
        await chrome.tabs.remove(c.id);
        closed++;
      } catch {}
    }
  }
  return {
    added,
    closed,
    duplicates
  };
}
async function restore(s, a) {
  const ids = [...new Set(a.ids || [])];
  const rows = ids.map(k => s.db.items[k]).filter(x => x?.kind === "tab" && !x.deleted && M.safeURL(x.url));
  if (!rows.length) return {
    opened: 0,
    failed: 0
  };
  const base = a.windowId ?? (await chrome.windows.getLastFocused({
    windowTypes: ["normal"]
  })).id;
  const baseWin = await chrome.windows.get(base);
  const target = a.target || s.prefs.target;
  const wins = new Map(),
    blanks = [],
    native = new Map();
  let opened = 0,
    failed = 0,
    first;
  for (const t of rows) {
    try {
      const priv = Boolean(t.private || baseWin.incognito);
      let wid = wins.get(priv);
      if (wid === undefined) {
        const makeNew = priv !== Boolean(baseWin.incognito) || target === "new" || target === "smart" && (await chrome.tabs.query({
          windowId: base
        })).length > 1;
        if (makeNew) {
          const w = await chrome.windows.create({
            url: "about:blank",
            incognito: priv
          });
          wid = w.id;
          const blank = w.tabs?.[0];
          if (blank) blanks.push(blank.id);
        } else wid = base;
        wins.set(priv, wid);
      }
      const result = await chrome.tabs.create({
        windowId: wid,
        url: t.url,
        active: false,
        pinned: !!t.pin
      });
      opened++;
      first ??= result.id;
      if (t.native && !t.pin && s.prefs.native) {
        try {
          const n = JSON.parse(t.native),
            key = wid + "/" + n.native;
          let g = native.get(key);
          if (g === undefined) {
            g = await chrome.tabs.group({
              tabIds: [result.id],
              createProperties: {
                windowId: wid
              }
            });
            native.set(key, g);
            await chrome.tabGroups.update(g, {
              title: n.title,
              color: n.color,
              collapsed: !!n.collapsed
            });
          } else await chrome.tabs.group({
            tabIds: [result.id],
            groupId: g
          });
        } catch {}
      }
      if (s.prefs.lazy && result.id !== first) await chrome.tabs.discard(result.id).catch(() => {});
      if (!a.keep && !s.prefs.keep && !M.locked(s.db, t)) M.update(s.db, s.device, t, {
        deleted: true,
        bin: M.id()
      });
    } catch {
      failed++;
    }
  }
  for (const b of blanks) await chrome.tabs.remove(b).catch(() => {});
  if (first !== undefined && !a.background) await chrome.tabs.update(first, {
    active: true
  }).catch(() => {});
  for (const k of new Set(rows.map(x => x.parent))) {
    const g = s.db.items[k];
    if (g && !g.deleted && !M.locked(s.db, g) && !M.children(s.db, k, "tab").length) M.update(s.db, s.device, g, {
      deleted: true,
      bin: M.id()
    });
  }
  await saved(s);
  return {
    opened,
    failed
  };
}
function amend(s, a) {
  const db = s.db,
    d = s.device,
    ids = [...new Set(a.ids || [])];
  const rows = ids.map(k => db.items[k]).filter(Boolean);
  switch (a.action) {
    case "create":
      {
        if (!["folder", "group"].includes(a.kind)) throw Error("Choose a group or folder.");
        const p = db.items[a.parent];
        if (a.parent && (p?.kind !== "folder" || p.deleted || M.locked(db, p))) throw Error("Folder unavailable.");
        return M.create(db, d, a.kind, {
          title: (a.title || "Untitled").trim() || "Untitled",
          parent: a.parent || "",
          pos: -Date.now()
        }).id;
      }
    case "set":
      {
        if (!["title", "note", "star", "quick", "task", "locked", "collapsed"].includes(a.field)) throw Error("Unknown field.");
        const bool = ["star", "quick", "locked", "collapsed"].includes(a.field);
        if (bool ? typeof a.value !== "boolean" : typeof a.value !== "string") throw Error("Invalid value.");
        if (a.field === "task" && !["", "todo", "done"].includes(a.value)) throw Error("Invalid task.");
        for (const x of rows) {
          if (M.locked(db, x) && !(a.field === "locked" && x.locked && !M.locked(db, db.items[x.parent]))) throw Error("Unlock the item first.");
        }
        for (const x of rows) M.update(db, d, x, {
          [a.field]: a.value
        });
        break;
      }
    case "move":
      M.move(db, d, ids, a.parent || "", a.before);
      break;
    case "moveNew":
      {
        const folder = a.parent || "";
        if (folder && (db.items[folder]?.kind !== "folder" || M.locked(db, db.items[folder]))) throw Error("Folder unavailable.");
        const g = M.create(db, d, "group", {
          title: a.title || "New group",
          parent: folder,
          pos: -Date.now()
        });
        M.move(db, d, ids, g.id);
        return g.id;
      }
    case "merge":
      {
        const g = db.items[a.parent];
        if (g?.kind !== "group" || g.deleted || M.locked(db, g)) throw Error("Group unavailable.");
        for (const x of rows) {
          if (x.kind !== "group" || x === g || M.locked(db, x)) throw Error("Choose another unlocked group.");
          M.move(db, d, M.children(db, x.id, "tab").map(t => t.id), g.id);
          M.deleteItems(db, d, [x.id]);
        }
        break;
      }
    case "delete":
      return M.deleteItems(db, d, ids);
    case "cleanCopies":
      return cleanCopies(db, d, ids);
    case "trashWithUndo":
    case "cleanCopiesWithUndo": {
      const first = rows.find(row => !row.deleted);
      const count = a.action === "cleanCopiesWithUndo" ? cleanCopies(db, d, ids) : M.deleteItems(db, d, ids);
      return {count, batch: first?.bin || ""};
    }
    case "importBookmarks":
      return importBookmarks(db, d, a.entries, a.title);
    case "importDroppedLinks":
      return importDroppedLinks(db, d, a, s.prefs);
    case "recover":
      {
        const bins = new Set(rows.filter(x => x.deleted && x.bin).map(x => x.bin));
        if (a.batch) {
          if (!M.validId(a.batch) || !Object.values(db.items).some(x => x.deleted && x.bin === a.batch)) throw Error("This batch is no longer in Trash.");
          bins.add(a.batch);
        }
        for (const x of Object.values(db.items)) if (x.deleted && (ids.includes(x.id) || bins.has(x.bin))) {
          M.update(db, d, x, {
            deleted: false
          });
          let p = db.items[x.parent];
          const seen = new Set();
          while (p?.deleted && !seen.has(p.id)) {
            seen.add(p.id);
            M.update(db, d, p, {
              deleted: false
            });
            p = db.items[p.parent];
          }
        }
        break;
      }
    case "importText":
      {
        const {
          groups,
          skipped
        } = M.parseText(a.text);
        if (!groups.length) throw Error("No supported URLs found. Use one URL per line.");
        let n = 0;
        for (const tabs of groups) {
          const g = M.create(db, d, "group", {
            title: "Imported group " + ++n,
            pos: -Date.now() + n,
            parent: a.parent || ""
          });
          tabs.forEach((t, i) => M.create(db, d, "tab", {
            ...t,
            parent: g.id,
            pos: i
          }));
        }
        return {
          groups: n,
          skipped,
          tabs: groups.flat().length
        };
      }
    case "mergeJson":
      M.merge(db, a.source);
      return;
    case "importJson":
      return C.stateCopy(db, d, a.source, "Imported library", M);
    default:
      throw Error("Unknown library action.");
  }
}
async function sync(s) {
  if (!s.cloud) throw Error("Connect Google Drive first.");
  try {
    const cache = s.cloud.mode === "folder" ? await C.syncFolder(s.db, s.cloud, s.cache, s.device) : await C.syncBridge(s.db, s.cloud, s.cache);
    const status = {
      last: Date.now(),
      error: ""
    };
    await store.set({
      db: s.db,
      cache,
      status
    });
    s.cache = cache;
    s.status = status;
  } catch (err) {
    await store.set({
      status: {
        last: s.status?.last || 0,
        error: err.message
      }
    });
    throw err;
  }
}
async function toolbar(p) {
  await chrome.action.setPopup({
    popup: p.toolbar === "popup" ? "popup.html" : ""
  });
  await chrome.action.setTitle({
    title: p.toolbar === "window" ? "Save this window to Tab Harbor" : "Open Tab Harbor"
  });
}
async function dispatch(a) {
  const s = await state();
  switch (a.op) {
    case "state":
      return publicState(s);
    case "desk":
      return desk(a.windowId, a.hash);
    case "capture":
      return capture(s, a);
    case "previewCapture":
      return capture(s, a, true);
    case "restore":
      return restore(s, a);
    case "edit":
      {
        if (a.action === "dropItems" || a.action === "dropNewGroup") {
          const {result, receipt} = applyDrop(s.db, s.device, a);
          if (receipt) await saved(s, {dropUndo: receipt});
          return result;
        }
        if (a.action === "undoDrop") {
          const {dropUndo: receipt} = await store.get("dropUndo");
          const result = undoDrop(s.db, s.device, receipt, a.token);
          await saved(s, {dropUndo: null});
          return result;
        }
        const out = amend(s, a);
        await saved(s);
        return out;
      }
    case "prefs":
      {
        const p = {
          ...s.prefs
        };
        for (const [k, v] of Object.entries(a.prefs)) if (Object.hasOwn(M.defaults, k) && typeof v === typeof M.defaults[k]) p[k] = v;
        await store.set({
          prefs: p
        });
        await toolbar(p);
        return;
      }
    case "connect":
      {
        const cfg = a.config;
        C.checkKey(cfg.key);
        if (cfg.mode === "bridge") {
          C.endpoint(cfg.url);
          if (!/^[a-f0-9]{64}$/.test(cfg.token)) throw Error("Enter the pairing token from setup.");
        } else if (cfg.mode !== "folder" || !M.validId(cfg.slot)) throw Error("Choose a Google Drive folder.");
        const next = {
          ...s,
          cloud: cfg,
          cache: {
            dirty: true
          }
        };
        const cache = cfg.mode === "folder" ? await C.syncFolder(next.db, cfg, next.cache, s.device) : await C.syncBridge(next.db, cfg, next.cache);
        await store.set({
          db: next.db,
          cloud: cfg,
          cache,
          status: {
            last: Date.now(),
            error: ""
          }
        });
        return;
      }
    case "sync":
      await sync(s);
      return;
    case "disconnect":
      await store.remove(["cloud", "status", "cache"]);
      return;
    case "recovery":
      return s.cloud?.key;
    case "backup":
      await sync(s);
      return C.backup(s.db, s.cloud);
    case "backupScheduleSave":
      return backups.save(a.schedule);
    case "backupScheduleDelete":
      return backups.remove(a.id);
    case "backupScheduleToggle":
      return backups.toggle(a.id, a.enabled);
    case "backupScheduleRun":
      return backups.runNow(a.id);
    case "backups":
      if (!s.cloud) throw Error("Connect a Drive folder or web app first.");
      return C.snapshots(s.cloud);
    case "restoreBackup":
      {
        const src = await C.readBackup(s.cloud, a.id);
        C.stateCopy(s.db, s.device, src, "Recovered · " + new Date().toLocaleDateString(), M);
        await saved(s);
        return;
      }
    case "share":
    case "unshare":
    case "shares":
      {
        if (s.cloud?.mode !== "bridge") throw Error("Connect the Google Drive web app to publish or manage a shared page.");
        return C.rpc(s.cloud, a.op, a.args || {});
      }
    default:
      throw Error("Unknown request.");
  }
}
chrome.runtime.onMessage.addListener((a, sender, send) => {
  if (a?.target === BACKUP_DOWNLOAD_TARGET) return;
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(""))) return;
  series(() => dispatch(a)).then(value => send({
    ok: true,
    value
  }), e => send({
    ok: false,
    error: e.message
  }));
  return true;
});
async function menus() {
  await chrome.contextMenus.removeAll();
  const put = (id, title, parentId) => chrome.contextMenus.create({
    id,
    title,
    contexts: ["all"],
    ...(parentId ? {
      parentId
    } : {})
  });
  put("library", "Open library");
  put("save", "Save tabs");
  for (const [k, v] of Object.entries(modes)) put(k, v, "save");
  put("named", "Save to a named group…");
  put("exclude", "Exclude this website");
}
function event(fn) {
  series(fn).catch(async e => {
    await store.set({
      notice: e.message
    });
    await chrome.action.setBadgeText({
      text: "!"
    });
  });
}
chrome.runtime.onInstalled.addListener(() => event(async () => {
  const s = await state();
  await toolbar(s.prefs);
  await menus();
  await chrome.alarms.create("periodic", {
    periodInMinutes: 2
  });
  await backups.tick();
}));
chrome.runtime.onStartup.addListener(() => event(async () => {
  const s = await state();
  await toolbar(s.prefs);
  if (!(await chrome.alarms.get("periodic"))) await chrome.alarms.create("periodic", {
    periodInMinutes: 2
  });
  if (s.prefs.startup) await desk();
  await backups.tick();
  if (s.cloud) await sync(s);
}));
chrome.action.onClicked.addListener(t => event(async () => {
  const s = await state();
  if (s.prefs.toolbar === "library") await desk(t.windowId);else await capture(s, {
    windowId: t.windowId,
    tabId: t.id
  });
}));
chrome.contextMenus.onClicked.addListener((info, t) => event(async () => {
  const s = await state(),
    k = info.menuItemId;
  if (k === "library") return desk(t.windowId);
  if (k === "named") {
    const highlightedIds = (await chrome.tabs.query({
      windowId: t.windowId,
      highlighted: true
    })).map(x => x.id);
    await chrome.storage.session.set({
      captureSource: {
        windowId: t.windowId,
        tabId: t.id,
        highlightedIds
      }
    });
    return desk(t.windowId, "capture");
  }
  if (k === "exclude") {
    const u = M.safeURL(t.url, true);
    if (u) {
      const host = new URL(u).hostname;
      await store.set({
        prefs: {
          ...s.prefs,
          exclusions: [...new Set((s.prefs.exclusions + "\n" + host).trim().split(/\s+/))].join("\n")
        }
      });
    }
    return;
  }
  if (k in modes) await capture(s, {
    mode: k,
    windowId: t.windowId,
    tabId: t.id
  });
}));
chrome.commands.onCommand.addListener((k, t) => event(async () => k === "library" ? desk(t?.windowId) : capture(await state(), {
  mode: k,
  windowId: t?.windowId,
  tabId: t?.id
})));
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === BACKUP_ALARM) return event(() => backups.tick());
  if (["periodic", "flush"].includes(alarm.name)) series(async () => {
    if (alarm.name === "periodic") await backups.tick();
    const s = await state();
    if (s.cloud) await sync(s);
  }).catch(() => {});
});
let watchingDownloads = false;
function watchDownloads() {
  if (watchingDownloads || !chrome.downloads?.onChanged) return;
  chrome.downloads.onChanged.addListener(delta => event(() => backups.downloadChanged(delta)));
  watchingDownloads = true;
}
watchDownloads();
chrome.permissions.onAdded.addListener(() => {
  watchDownloads();
  event(() => backups.tick());
});
chrome.permissions.onRemoved.addListener(() => event(() => backups.tick()));
chrome.omnibox.onInputChanged.addListener((q, suggest) => {
  state().then(s => {
    const matches = searchPredicate(q);
    suggest(M.all(s.db, "tab").filter(x => matches([x.title, x.url, x.note].join(" "), x.url)).slice(0, 7).map(x => ({
      content: "tab:" + x.id,
      description: M.escapeHTML(x.title) + " <dim>" + M.escapeHTML(x.url) + "</dim>"
    })));
  });
});
chrome.omnibox.onInputEntered.addListener((text, disposition) => event(async () => {
  const s = await state(),
    t = text.startsWith("tab:") ? s.db.items[text.slice(4)] : null;
  if (t && !t.deleted) return restore(s, {
    ids: [t.id],
    keep: true,
    background: disposition === "newBackgroundTab"
  });
  return desk(undefined, "search=" + encodeURIComponent(text));
}));
// Alarms may be lost on browser restart/update. Register listeners first, then
// recover persisted jobs and arm the next occurrence on every worker start.
event(() => backups.tick());
