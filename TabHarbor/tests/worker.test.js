import test from "node:test";
import assert from "node:assert/strict";
import { all, children } from "../model.js";
const event = () => ({
  listeners: [],
  addListener(fn) {
    this.listeners.push(fn);
  }
});
let serial = 0;
async function setup(seed) {
  const domain = "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/",
    data = {},
    temp = {},
    alarm = new Map(),
    downloads = [],
    blobUrls = new Map(),
    listeners = event(),
    log = [],
    nativeOps = [],
    groupMeta = new Map(),
    windows = new Map([[1, {
      id: 1,
      incognito: false
    }], [2, {
      id: 2,
      incognito: false
    }]]);
  const tabs = new Map(seed.map((x, i) => [i + 1, {
    id: i + 1,
    windowId: 1,
    index: i,
    url: "https://site" + i + ".test/",
    title: "Page " + i,
    active: i === 0,
    highlighted: i === 0,
    pinned: false,
    incognito: false,
    groupId: -1,
    ...x
  }]));
  let next = 50,
    offscreenOpen = false,
    failWrite = false,
    failCreate = "",
    switchOnRead = 0;
  function storage(obj) {
    return {
      async get(keys) {
        return Object.fromEntries((typeof keys === "string" ? [keys] : keys).filter(k => k in obj).map(k => [k, structuredClone(obj[k])]));
      },
      async set(values) {
        if (failWrite && values.db) throw Error("Disk full");
        Object.assign(obj, structuredClone(values));
        if (values.db) log.push("persist");
      },
      async remove(keys) {
        for (const k of [keys].flat()) delete obj[k];
      }
    };
  }
  const tabsAPI = {
    async query(q) {
      return [...tabs.values()].filter(t => Object.entries(q).every(([k, v]) => t[k] === v)).map(t => ({
        ...t
      }));
    },
    async get(id) {
      if (!tabs.has(id)) throw Error("gone");
      const t = tabs.get(id);
      if (id === switchOnRead) t.url = "https://new-address.test/";
      return {
        ...t
      };
    },
    async create(opts) {
      if (opts.url === failCreate) throw Error("Cannot create tab");
      const id = next++,
        t = {
          id,
          index: id,
          pinned: false,
          groupId: -1,
          ...opts,
          windowId: opts.windowId || 1
        };
      tabs.set(id, t);
      log.push("open:" + id);
      return t;
    },
    async update(id, props) {
      Object.assign(tabs.get(id), props);
      return tabs.get(id);
    },
    async remove(id) {
      tabs.delete(id);
      log.push("close:" + id);
    },
    async group(opts) {
      nativeOps.push(opts);
      return opts.groupId ?? next++;
    },
    async discard(id) {
      log.push("discard:" + id);
    }
  };
  globalThis.chrome = {
    storage: {
      local: storage(data),
      session: storage(temp)
    },
    runtime: {
      id: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      getURL: p => domain + p,
      getContexts: async () => offscreenOpen ? [{documentUrl: domain + "backup-download.html"}] : [],
      sendMessage: async message => {
        assert.equal(message.target, "tab-harbor-backup-download");
        if (!offscreenOpen) throw Error("No backup document");
        if (message.action === "create") {
          const url = "blob:" + domain + crypto.randomUUID();
          blobUrls.set(url, message.content);
          return {url, remaining: blobUrls.size};
        }
        blobUrls.delete(message.url);
        return {remaining: blobUrls.size};
      },
      onMessage: listeners,
      onInstalled: event(),
      onStartup: event()
    },
    windows: {
      getLastFocused: async () => ({
        id: 1
      }),
      getAll: async () => [...windows.values()],
      get: async i => windows.get(i),
      create: async opts => {
        const id = next++;
        const blank = await tabsAPI.create({
          windowId: id,
          url: "about:blank"
        });
        const w = {
          id,
          incognito: opts.incognito,
          tabs: [blank]
        };
        windows.set(id, w);
        return w;
      }
    },
    tabs: tabsAPI,
    tabGroups: {
      get: async i => groupMeta.get(i),
      update: async (i, x) => nativeOps.push(x)
    },
    action: {
      onClicked: event(),
      setPopup: async () => {},
      setTitle: async () => {},
      setBadgeText: async () => {}
    },
    contextMenus: {
      onClicked: event(),
      create() {},
      removeAll: async () => {}
    },
    commands: {
      onCommand: event()
    },
    alarms: {
      onAlarm: event(),
      get: async n => alarm.get(n),
      create: async (n, x) => alarm.set(n, {name: n, scheduledTime: x.when, ...x}),
      clear: async n => alarm.delete(n)
    },
    permissions: {
      contains: async () => true,
      onAdded: event(),
      onRemoved: event()
    },
    offscreen: {
      createDocument: async () => { offscreenOpen = true; },
      closeDocument: async () => { offscreenOpen = false; }
    },
    downloads: {
      onChanged: event(),
      download: async options => {
        const item = {id: downloads.length + 1, filename: "/Downloads/" + options.filename, state: "in_progress", exists: true, options};
        downloads.push(item);
        return item.id;
      },
      search: async query => downloads.filter(x => query.id === undefined || x.id === query.id)
    },
    omnibox: {
      onInputEntered: event(),
      onInputChanged: event()
    }
  };
  async function restartWorker() {
    listeners.listeners.length = 0;
    for (const source of [chrome.runtime.onInstalled, chrome.runtime.onStartup, chrome.alarms.onAlarm, chrome.downloads.onChanged, chrome.permissions.onAdded, chrome.permissions.onRemoved]) source.listeners.length = 0;
    await import("../worker.js?test=" + ++serial);
  }
  await restartWorker();
  async function call(op, params = {}) {
    const res = await new Promise(resolve => listeners.listeners[0]({
      op,
      ...params
    }, {
      id: chrome.runtime.id,
      url: domain + "desk.html"
    }, resolve));
    if (!res.ok) throw Error(res.error);
    return res.value;
  }
  return {
    call,
    restartWorker,
    data,
    tabs,
    log,
    groupMeta,
    nativeOps,
    alarm,
    downloads,
    failWrite: v => failWrite = v,
    failCreate: v => failCreate = v,
    switchOnRead: v => switchOnRead = v
  };
}
test("capture writes storage before closing and leaves pinned, excluded and extension tabs open", async () => {
  const w = await setup([{}, {
    pinned: true
  }, {
    url: "https://sub.excluded.test/"
  }, {
    url: "chrome-extension://aaa/other.html"
  }]);
  await w.call("prefs", {
    prefs: {
      exclusions: "excluded.test"
    }
  });
  const r = await w.call("capture", {
    mode: "window"
  });
  assert.equal(r.added, 1);
  assert.equal(r.closed, 1);
  assert.ok(w.log.indexOf("persist") < w.log.indexOf("close:1"));
  assert.ok(w.tabs.has(2) && w.tabs.has(3) && w.tabs.has(4));
  assert.equal(all(w.data.db, "tab").length, 1);
});

test("backup schedules work through the message API and simultaneous lifecycle events start one job", async () => {
  const w = await setup([{}]);
  await w.call("capture", {mode: "window", keepOpen: true});
  const initial = await w.call("state");
  assert.deepEqual(initial.backupSettings.schedules, []);
  const rule = await w.call("backupScheduleSave", {schedule: {
    name: "Worker backup", enabled: true, destination: "local", kind: "daily", times: ["21:00"]
  }});
  const due = Date.now() - 1000;
  w.data.backupSettings.schedules[0].nextRun = due;
  for (const listener of chrome.alarms.onAlarm.listeners) {
    listener({name: "tab-harbor-backups"});
    listener({name: "tab-harbor-backups"});
  }
  for (const listener of chrome.runtime.onStartup.listeners) listener();
  const pending = await w.call("state");
  assert.equal(w.downloads.length, 1);
  assert.equal(pending.backupSettings.history[0].status, "running");
  w.downloads[0].state = "complete";
  await w.restartWorker();
  const recovered = await w.call("state");
  assert.equal(w.downloads.length, 1);
  assert.equal(recovered.backupSettings.history[0].status, "success");
  assert.ok(recovered.backupSettings.schedules[0].lastSuccess > due);
  await w.call("backupScheduleToggle", {id: rule.id, enabled: false});
  assert.equal((await w.call("state")).backupSettings.schedules[0].enabled, false);
  await w.call("backupScheduleDelete", {id: rule.id});
  assert.deepEqual((await w.call("state")).backupSettings.schedules, []);
});
test("disk write failure leaves source tabs open", async () => {
  const w = await setup([{}, {}]);
  w.failWrite(true);
  await assert.rejects(w.call("capture", {
    mode: "window"
  }), /Disk full/);
  assert.equal(w.tabs.size, 2);
  assert.ok(!w.log.some(x => x.startsWith("close")));
});
test("a source that navigates after persistence is left open", async () => {
  const w = await setup([{}]);
  w.switchOnRead(1);
  const r = await w.call("capture", {
    mode: "window"
  });
  assert.equal(r.added, 1);
  assert.equal(r.closed, 0);
  assert.ok(w.tabs.has(1));
});
test("partial restore removes only successfully opened entries", async () => {
  const w = await setup([{}, {}]);
  await w.call("capture", {
    mode: "window"
  });
  const rows = all(w.data.db, "tab");
  w.failCreate(rows[1].url);
  const r = await w.call("restore", {
    ids: rows.map(t => t.id)
  });
  assert.deepEqual(r, {
    opened: 1,
    failed: 1
  });
  assert.deepEqual(all(w.data.db, "tab").map(t => t.id), [rows[1].id]);
  assert.equal(all(w.data.db, "group").length, 1);
});
test("native group title and color and pinned state return on restore", async () => {
  const w = await setup([{
    groupId: 9
  }, {
    groupId: 9
  }, {
    pinned: true
  }]);
  w.groupMeta.set(9, {
    title: "Homework",
    color: "cyan",
    collapsed: false
  });
  await w.call("prefs", {
    prefs: {
      pinned: true
    }
  });
  await w.call("capture", {
    mode: "window"
  });
  const rows = all(w.data.db, "tab");
  await w.call("restore", {
    ids: rows.map(t => t.id),
    keep: true
  });
  assert.equal(all(w.data.db, "tab").length, 3);
  assert.ok(w.nativeOps.some(v => v.title === "Homework" && v.color === "cyan"));
  assert.ok(w.nativeOps.some(v => Number.isInteger(v.groupId)));
  assert.ok([...w.tabs.values()].some(t => t.pinned));
});
test("stored task, note, group lock, quick list, full selection and recovery work through the message layer", async () => {
  const w = await setup([{}]);
  await w.call("capture", {
    mode: "window"
  });
  const g = all(w.data.db, "group")[0],
    t = all(w.data.db, "tab")[0];
  for (const [field, value] of [["task", "todo"], ["note", "draft"], ["quick", true]]) await w.call("edit", {
    action: "set",
    ids: [t.id],
    field,
    value
  });
  await w.call("edit", {
    action: "set",
    ids: [g.id],
    field: "locked",
    value: true
  });
  await w.call("restore", {
    ids: [t.id]
  });
  assert.equal(all(w.data.db, "tab").length, 1);
  await assert.rejects(w.call("edit", {
    action: "delete",
    ids: [t.id]
  }), /Unlock/);
  await w.call("edit", {
    action: "set",
    ids: [g.id],
    field: "locked",
    value: false
  });
  await w.call("edit", {
    action: "delete",
    ids: [g.id]
  });
  assert.equal(all(w.data.db, "tab").length, 0);
  await w.call("edit", {
    action: "recover",
    ids: [g.id]
  });
  assert.equal(children(w.data.db, g.id, "tab")[0].note, "draft");
});
for (const [mode, expected] of [["current", [2]], ["others", [1, 3]], ["left", [1]], ["right", [3]], ["selected", [1, 2]], ["all", [1, 2, 3, 4]]]) {
  test("capture mode " + mode + " selects the intended original tabs", async () => {
    const w = await setup([{
      highlighted: true,
      active: false
    }, {
      highlighted: true,
      active: true
    }, {}, {
      windowId: 2,
      active: true
    }]);
    await w.call("capture", {
      mode,
      windowId: 1,
      tabId: 2
    });
    assert.deepEqual(w.log.filter(s => s.startsWith("close:")).map(s => +s.slice(6)), expected);
  });
}
test("duplicate prevention leaves the duplicate browser tab open", async () => {
  const w = await setup([{
    url: "https://same.test"
  }, {
    url: "https://same.test"
  }]);
  await w.call("prefs", {
    prefs: {
      duplicates: "skip"
    }
  });
  const result = await w.call("capture", {
    mode: "window"
  });
  assert.deepEqual(result, {
    added: 1,
    closed: 1,
    duplicates: 1
  });
  assert.ok(w.tabs.has(2));
});
test("named group capture and new-window restore", async () => {
  const w = await setup([{}]);
  const id = await w.call("edit", {
    action: "create",
    kind: "group",
    title: "Named"
  });
  await w.call("capture", {
    mode: "window",
    group: id
  });
  const [t] = children(w.data.db, id, "tab");
  assert.ok(t);
  await w.call("restore", {
    ids: [t.id],
    target: "new"
  });
  assert.ok([...w.tabs.values()].some(v => v.url === t.url && v.windowId !== 1));
});
test("two queued imports preserve both batches", async () => {
  const w = await setup([]);
  await Promise.all(["a", "b"].map(v => w.call("edit", {
    action: "importText",
    text: "https://" + v + ".test | " + v
  })));
  assert.equal(all(w.data.db, "tab").length, 2);
});
test("capture without closing works as a preference and as a per-save override", async () => {
  const w = await setup([{}, {}]);
  await w.call("prefs", {prefs: {keepOpen: true, showAfter: false}});
  assert.deepEqual(await w.call("capture", {mode:"window"}), {added:2, duplicates:0, closed:0});
  assert.equal(w.tabs.size, 2);
  assert.equal(all(w.data.db, "tab").length, 2);
  assert.deepEqual(await w.call("capture", {mode:"window", keepOpen:false}), {added:2, duplicates:0, closed:2});
});

test("a rejected bookmark import leaves no partial folder or changed records", async () => {
  const w = await setup([]);
  await w.call("edit", {action:"create",kind:"group",title:"Existing"});
  const before = structuredClone(w.data.db);
  await assert.rejects(w.call("edit", {action:"importBookmarks", title:"New", entries:[
    {kind:"folder",title:"Folder",parent:-1},
    {kind:"tab",title:"Broken",url:"invalid",parent:0}
  ]}), /Unsupported/);
  assert.deepEqual(w.data.db, before);
});
test("capture preview counts the same tabs as capture without saving or closing them", async () => {
  const w = await setup([{url:"https://same.test/"}, {url:"https://same.test/"}, {pinned:true}, {url:"https://skip.test/"}]);
  await w.call("prefs", {prefs:{duplicates:"skip",exclusions:"skip.test",showAfter:false}});
  const before = (await w.call("state")).db;
  assert.deepEqual(await w.call("previewCapture", {mode:"window"}), {eligible:1,duplicates:1});
  assert.deepEqual((await w.call("state")).db, before);
  assert.equal(w.tabs.size, 4);
  assert.deepEqual(w.log, []);
  assert.deepEqual(await w.call("capture", {mode:"window"}), {added:1,duplicates:1,closed:1});
});

test("undo targets the original trash batch after another deletion", async () => {
  const w = await setup([{}, {}]);
  await w.call("capture", {mode:"window"});
  const [a,b] = all(w.data.db, "tab");
  const first = await w.call("edit",{action:"trashWithUndo",ids:[a.id]});
  await w.call("edit",{action:"trashWithUndo",ids:[b.id]});
  await w.call("edit",{action:"recover",batch:first.batch});
  assert.deepEqual(all(w.data.db,"tab").map(t=>t.id),[a.id]);
  await w.call("edit",{action:"trashWithUndo",ids:[a.id]});
  await assert.rejects(w.call("edit",{action:"recover",batch:first.batch}),/no longer/);
  assert.equal(all(w.data.db,"tab").length,0);
});

async function dragFixture() {
  const worker = await setup([]);
  const edit = (action, params) => worker.call("edit", {action, ...params});
  const text = [["A", "B", "C"], ["D", "E"], ["F"]]
    .map(names => names.map(name => "https://tabs.test/" + name + " | " + name).join("\n"))
    .join("\n\n");
  await edit("importText", {text});
  const tab = Object.fromEntries(all(worker.data.db, "tab").map(x => [x.title, x.id]));
  const parent = name => worker.data.db.items[tab[name]].parent;
  const order = (id, kind = "tab") => children(worker.data.db, id, kind).map(x => x.id);
  const create = (kind, title, parent = "") => edit("create", {kind, title, parent});
  return {worker, edit, tab, groups: [parent("A"), parent("D"), parent("F")], order, create};
}

test("a multi-group tab drop honors the supplied order and Undo restores placement across worker restarts", async () => {
  const {worker, edit, groups, tab, order} = await dragFixture();
  const [source, destination, other] = groups;
  const before = groups.map(id => order(id));
  const result = await edit("dropItems", {
    ids: [tab.C, tab.A, tab.F], parent: destination, before: tab.E
  });
  assert.equal(result.count, 3);
  assert.equal(result.parent, destination);
  assert.ok(result.token);
  assert.deepEqual(order(source), [tab.B]);
  assert.deepEqual(order(other), []);
  assert.deepEqual(order(destination), [tab.D, tab.C, tab.A, tab.F, tab.E]);
  await edit("set", {ids: [tab.A], field: "note", value: "Added after moving"});
  await worker.restartWorker();
  const undone = await edit("undoDrop", {token: result.token});
  assert.equal(undone.count, 3);
  assert.deepEqual(groups.map(id => order(id)), before);
  assert.equal(worker.data.db.items[tab.A].note, "Added after moving");
  await assert.rejects(edit("undoDrop", {token: result.token}));
});

test("drops support after-anchors, unchanged positions and moving groups or nested folders to the root", async () => {
  const {worker, edit, groups, tab, create, order} = await dragFixture();
  const [source] = groups;
  await edit("dropItems", {ids: [tab.A], parent: source, after: tab.C});
  assert.deepEqual(order(source), [tab.B, tab.C, tab.A]);
  const noop = await edit("dropItems", {ids: [tab.A], parent: source, after: tab.C});
  assert.equal(noop.count, 0);
  assert.equal(noop.token, "");
  const outer = await create("folder", "Outer");
  const inner = await create("folder", "Inner", outer);
  await edit("dropItems", {ids: [source], parent: inner});
  assert.deepEqual(order(inner, "group"), [source]);
  const result = await edit("dropItems", {ids: [inner], parent: "", before: outer});
  assert.deepEqual(order("", "folder"), [inner, outer]);
  assert.equal(worker.data.db.items[source].parent, inner);
  await edit("undoDrop", {token: result.token});
  assert.deepEqual(order("", "folder"), [outer]);
  assert.deepEqual(order(outer, "folder"), [inner]);
  assert.deepEqual(order(source), [tab.B, tab.C, tab.A]);
  await edit("dropItems", {ids: [source], parent: ""});
  assert.equal(worker.data.db.items[source].parent, "");
});

test("incompatible, missing, locked, cyclic and stale drop destinations leave the library intact", async () => {
  const {worker, edit, groups, tab, create} = await dragFixture();
  const [source, destination] = groups;
  const outer = await create("folder", "Outer");
  const inner = await create("folder", "Inner", outer);
  const locked = await create("group", "Locked group", inner);
  await edit("set", {ids: [inner], field: "locked", value: true});
  const snapshot = structuredClone(worker.data.db);
  for (const request of [
    {ids: [tab.A], parent: crypto.randomUUID()},
    {ids: [tab.A], parent: outer},
    {ids: [tab.A], parent: locked},
    {ids: [locked], parent: outer},
    {ids: [outer], parent: inner},
    {ids: [tab.A], parent: destination, before: tab.B},
    {ids: [tab.A], parent: source, after: crypto.randomUUID()},
    {ids: [tab.A, crypto.randomUUID()], parent: destination},
    {ids: [tab.A, outer], parent: source}
  ]) {
    await assert.rejects(edit("dropItems", request));
    assert.deepEqual(worker.data.db, snapshot);
  }
  await edit("set", {ids: [inner], field: "locked", value: false});
  await assert.rejects(edit("dropItems", {ids: [outer], parent: inner}));
});

test("Undo of a new drop group restores the original tab order, and preserves later group contents on conflict", async () => {
  const {worker, edit, groups, tab, create, order} = await dragFixture();
  const [source] = groups;
  const folder = await create("folder", "Desk");
  const drop = () => edit("dropNewGroup", {ids: [tab.B, tab.A], parent: folder, title: "Research"});
  const first = await drop();
  assert.equal(first.count, 2);
  assert.equal(worker.data.db.items[first.parent].title, "Research");
  assert.deepEqual(order(folder, "group"), [first.parent]);
  assert.deepEqual(order(first.parent), [tab.B, tab.A]);
  await edit("undoDrop", {token: first.token});
  assert.deepEqual(order(folder, "group"), []);
  assert.deepEqual(order(source), [tab.A, tab.B, tab.C]);
  const second = await drop();
  await edit("move", {ids: [tab.E], parent: second.parent});
  await assert.rejects(edit("undoDrop", {token: second.token}));
  assert.deepEqual(order(folder, "group"), [second.parent]);
  assert.deepEqual(order(second.parent), [tab.B, tab.A, tab.E]);
});

test("Undo rejects a moved item's subsequent structural edit without rolling it back", async () => {
  const {worker, edit, groups, tab} = await dragFixture();
  const [, destination, newest] = groups;
  const {token} = await edit("dropItems", {ids: [tab.A], parent: destination});
  await edit("move", {ids: [tab.A], parent: newest});
  const beforeUndo = structuredClone(worker.data.db);
  await assert.rejects(edit("undoDrop", {token}));
  assert.deepEqual(worker.data.db, beforeUndo);
});

test("only the newest queued move can be undone, and a failed write preserves that move and its Undo", async () => {
  const {worker, edit, groups, tab, order} = await dragFixture();
  const [source, destination, other] = groups;
  const [first, last] = await Promise.all([
    edit("dropItems", {ids: [tab.A], parent: destination}),
    edit("dropItems", {ids: [tab.F], parent: source})
  ]);
  assert.notEqual(first.token, last.token);
  await assert.rejects(edit("undoDrop", {token: first.token}));
  const before = structuredClone(worker.data.db);
  worker.failWrite(true);
  await assert.rejects(edit("dropNewGroup", {ids: [tab.B], parent: "", title: "Failed group"}), /Disk full/);
  await assert.rejects(edit("undoDrop", {token: last.token}), /Disk full/);
  assert.deepEqual(worker.data.db, before);
  worker.failWrite(false);
  await edit("undoDrop", {token: last.token});
  assert.deepEqual(order(source), [tab.B, tab.C]);
  assert.deepEqual(order(destination), [tab.D, tab.E, tab.A]);
  assert.deepEqual(order(other), [tab.F]);
});
