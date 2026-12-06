import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import * as M from "../model.js";
import * as C from "../cloud.js";
function bridge() {
  const props = new Map(),
    files = new Map();
  const iterator = arr => ({
    hasNext: () => arr.length > 0,
    next: () => arr.shift()
  });
  const folder = {
    getId: () => "root",
    createFile(blob) {
      const id = M.id();
      let trash = false;
      const date = new Date();
      const f = {
        getId: () => id,
        getName: () => blob.name,
        getBlob: () => ({
          getDataAsString: () => blob.data
        }),
        setTrashed(v) {
          trash = v;
        },
        getDateCreated: () => date,
        isTrashed: () => trash,
        live: () => !trash
      };
      files.set(id, f);
      return f;
    },
    getFiles: () => iterator([...files.values()].filter(f => f.live())),
    getFilesByName: name => iterator([...files.values()].filter(f => f.live() && f.getName() === name))
  };
  let logs = [];
  const ctx = vm.createContext({
    console: {
      log: x => logs.push(x)
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: k => props.get(k),
        setProperty: (k, v) => props.set(k, v)
      })
    },
    Utilities: {
      getUuid: M.id,
      newBlob: (data, type, name) => ({
        data,
        name
      })
    },
    DriveApp: {
      createFolder: () => folder,
      getFolderById: () => folder,
      getFileById: id => files.get(id)
    },
    LockService: {
      getScriptLock: () => ({
        waitLock() {},
        releaseLock() {}
      })
    },
    ContentService: {
      MimeType: {
        JSON: "application/json"
      },
      createTextOutput: text => ({
        setMimeType: () => text
      })
    },
    HtmlService: {
      createHtmlOutput: x => x,
      createTemplateFromFile: () => ({
        payload: null,
        evaluate() {
          return {
            setTitle: () => ({
              addMetaTag: () => this.payload
            })
          };
        }
      })
    }
  });
  vm.runInContext(readFileSync(new URL("../google-drive/Code.gs", import.meta.url), "utf8"), ctx);
  ctx.setupTabHarbor_();
  assert.ok(!logs.some(line => line.includes(props.get("token"))));
  const cfg = {
    mode: "bridge",
    token: props.get("token"),
    key: C.newKey(),
    url: "https://script.google.com/macros/s/test/exec"
  };
  const call = async (config, op, params = {}) => {
    const out = JSON.parse(ctx.doPost({
      postData: {
        contents: JSON.stringify({
          token: config.token,
          op,
          ...params
        })
      }
    }));
    if (!out.ok) throw Error(out.error);
    return out.data;
  };
  return {
    cfg,
    call,
    ctx,
    folder,
    files,
    props
  };
}
function lib() {
  const db = M.blank(),
    d = M.id(),
    g = M.create(db, d, "group", {
      title: "Group"
    }),
    t = M.create(db, d, "tab", {
      title: "A",
      url: "https://example.org/",
      parent: g.id
    });
  return {
    db,
    d,
    t,
    g
  };
}
test("real bridge handlers pair, reject an invalid token, commit encrypted data and recover snapshots", async () => {
  const {
      cfg,
      call,
      ctx
    } = bridge(),
    {
      db
    } = lib();
  await assert.rejects(call({
    ...cfg,
    token: "x"
  }, "head"));
  let cache = await C.syncBridge(db, cfg, {
    dirty: true
  }, call);
  assert.ok(cache.version);
  const {
    packet
  } = await call(cfg, "head");
  assert.deepEqual(await C.unseal(packet, cfg.key), db);
  const other = M.blank();
  await C.syncBridge(other, cfg, {
    dirty: true
  }, call);
  assert.deepEqual(other, db);
  const snaps = await call(cfg, "backups");
  assert.equal(snaps.length, 1);
  assert.deepEqual(await C.unseal(await call(cfg, "readBackup", {
    id: snaps[0].id
  }), cfg.key), db);
  const manual = await call(cfg, "backup", {
    packet
  });
  assert.equal((await call(cfg, "backups")).length, 2);
  assert.ok(manual);
  assert.ok(ctx.doGet({
    parameter: {}
  }).includes("connection"));
});
test("concurrent bridge publications converge after compare-and-swap collision", async () => {
  const {
      cfg,
      call
    } = bridge(),
    {
      db,
      d,
      t
    } = lib(),
    d2 = M.id();
  const base = await C.syncBridge(db, cfg, {
      dirty: true
    }, call),
    other = structuredClone(db);
  M.update(db, d, t, {
    note: "left"
  });
  M.update(other, d2, other.items[t.id], {
    star: true
  });
  let collided = false;
  const race = async (c, op, args) => {
    if (op === "commit" && !collided) {
      collided = true;
      await C.syncBridge(other, cfg, {
        ...base,
        dirty: true
      }, call);
    }
    return call(c, op, args);
  };
  await C.syncBridge(db, cfg, {
    ...base,
    dirty: true
  }, race);
  assert.equal(t.note, "left");
  assert.equal(t.star, true);
  const remote = await call(cfg, "head");
  assert.deepEqual(await C.unseal(remote.packet, cfg.key), db);
});
test("wrong-key connection cannot change a live Drive head", async () => {
  const {
      cfg,
      call
    } = bridge(),
    {
      db
    } = lib(),
    base = await C.syncBridge(db, cfg, {
      dirty: true
    }, call);
  await assert.rejects(C.syncBridge(M.blank(), {
    ...cfg,
    key: C.newKey()
  }, {
    dirty: true
  }, call));
  assert.equal((await call(cfg, "head")).version, base.version);
});
test("offline errors keep the previous remote copy and a retry delivers changes", async () => {
  const {
      cfg,
      call
    } = bridge(),
    {
      db,
      d,
      t
    } = lib(),
    base = await C.syncBridge(db, cfg, {
      dirty: true
    }, call);
  M.update(db, d, t, {
    note: "offline change"
  });
  await assert.rejects(C.syncBridge(db, cfg, {
    ...base,
    dirty: true
  }, async () => {
    throw Error("network");
  }));
  assert.equal((await call(cfg, "head")).version, base.version);
  await C.syncBridge(db, cfg, {
    ...base,
    dirty: true
  }, call);
  assert.equal((await C.unseal((await call(cfg, "head")).packet, cfg.key)).items[t.id].note, "offline change");
});
test("published snapshots expose selected web links and revocation makes them unavailable", async () => {
  const {
      cfg,
      call,
      ctx
    } = bridge(),
    id = (M.id() + M.id()).replaceAll("-", "");
  await call(cfg, "share", {
    id,
    groups: [{
      title: "A",
      tabs: [{
        url: "https://example.org",
        title: "R"
      }, {
        url: "https://sample:example@example.org/docs",
        title: "Credential-bearing link"
      }, {
        url: "file:///private",
        title: "X"
      }]
    }]
  });
  assert.equal((await call(cfg, "shares")).length, 1);
  assert.equal(ctx.doGet({
    parameter: {
      share: id
    }
  }).groups[0].tabs.length, 1);
  await call(cfg, "unshare", {
    id
  });
  assert.match(ctx.doGet({
    parameter: {
      share: id
    }
  }), /no longer/);
  assert.equal((await call(cfg, "shares")).length, 0);
});
function memoryDir() {
  const contents = new Map();
  const f = name => ({
    kind: "file",
    getFile: async () => ({
      text: async () => contents.get(name),
      lastModified: Date.now()
    }),
    createWritable: async () => {
      let text;
      return {
        write: async s => {
          text = s;
        },
        close: async () => contents.set(name, text),
        abort: async () => {}
      };
    }
  });
  return {
    getFileHandle: async (name, opts) => {
      if (!contents.has(name) && !opts?.create) throw Error("missing");
      return f(name);
    },
    async *entries() {
      for (const [name] of contents) yield [name, f(name)];
    },
    contents
  };
}
test("two Drive folder writers retain offline edits and dated encrypted backups", async () => {
  const dir = memoryDir(),
    provider = async () => dir,
    cfg = {
      key: C.newKey()
    },
    a = lib(),
    b = lib();
  const ac = await C.syncFolder(a.db, cfg, {
    dirty: true
  }, a.d, provider);
  await C.syncFolder(b.db, cfg, {
    dirty: true
  }, b.d, provider);
  M.update(a.db, a.d, a.t, {
    note: "local"
  });
  await C.syncFolder(a.db, cfg, {
    ...ac,
    dirty: true
  }, a.d, provider);
  await C.syncFolder(b.db, cfg, {
    dirty: false
  }, b.d, provider);
  assert.deepEqual(b.db, a.db);
  assert.equal([...dir.contents.keys()].filter(n => n.startsWith("harbor-device-")).length, 2);
  assert.ok([...dir.contents.keys()].some(n => n.startsWith("harbor-backup-")));
  assert.ok(![...dir.contents.values()].join("").includes("https://example"));
  const before = new Map(dir.contents);
  await assert.rejects(C.syncFolder(M.blank(), {
    key: C.newKey()
  }, {
    dirty: true
  }, M.id(), provider));
  assert.deepEqual(dir.contents, before);
});

test("folder backup modes keep separate archives and one recoverable current file per schedule", async () => {
  const dir = memoryDir(), deps = {getDir: async () => dir}, cfg = {mode: "folder", key: C.newKey()};
  const {db, d, t} = lib(), scheduleId = M.id(), otherId = M.id();
  const firstArchive = await C.backup(db, cfg, undefined, deps);
  const secondArchive = await C.backup(db, cfg, {mode: "separate"}, deps);
  assert.notEqual(firstArchive, secondArchive);
  const first = await C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps);
  const other = await C.backup(db, cfg, {mode: "overwrite", scheduleId: otherId}, deps);
  const previous = await C.readBackup(cfg, first, deps);
  M.update(db, d, t, {note: "Newest snapshot"});
  const second = await C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps);
  assert.equal(first, second);
  assert.match(first, /^harbor-backup-latest-/);
  assert.notEqual(first, other);
  assert.equal(dir.contents.size, 4);
  assert.deepEqual(await C.readBackup(cfg, second, deps), db);
  assert.deepEqual(await C.readBackup(cfg, other, deps), previous);
  assert.deepEqual(new Set((await C.snapshots(cfg, deps)).map(x => x.id)), new Set([firstArchive, secondArchive, first, other]));
  assert.ok(![...dir.contents.values()].join("").includes("Newest snapshot"));
  const before = new Map(dir.contents);
  const getHandle = dir.getFileHandle;
  let aborted = false;
  dir.getFileHandle = async (...args) => {
    const handle = await getHandle(...args);
    return {...handle, createWritable: async () => {
      const writer = await handle.createWritable();
      return {...writer,
        write: async text => {await writer.write(text); throw Error("disk full");},
        abort: async () => {aborted = true; await writer.abort();}
      };
    }};
  };
  M.update(db, d, t, {note: "This failed write must not replace the saved file"});
  await assert.rejects(C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps), /disk full/);
  assert.equal(aborted, true);
  assert.deepEqual(dir.contents, before);
});

test("backup adapters reject unsupported modes and unsafe schedule IDs before writes", async () => {
  const {db} = lib(), cfg = {mode: "folder", key: C.newKey()};
  const deps = {getDir: async () => {throw Error("must not write");}};
  for (const mode of [null, "", "replace", 2]) {
    await assert.rejects(C.backup(db, cfg, {mode}, deps), /backup mode/i);
  }
  for (const scheduleId of [undefined, "../library", "", 5]) {
    await assert.rejects(C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps), /schedule/i);
  }
});

test("bridge overwrite is isolated from archives, returns a stable ID and restores latest encrypted data", async () => {
  const {cfg, call, files} = bridge(), deps = {call};
  const {db, d, t} = lib(), scheduleId = M.id(), otherId = M.id();
  const archived = await C.backup(db, cfg, undefined, deps);
  const first = await C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps);
  const other = await C.backup(db, cfg, {mode: "overwrite", scheduleId: otherId}, deps);
  const old = structuredClone(db);
  M.update(db, d, t, {note: "Replacement"});
  const second = await C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps);
  assert.equal(first, "latest-" + scheduleId);
  assert.equal(first, second);
  assert.equal([...files.values()].filter(f => f.live()).length, 3);
  assert.deepEqual(await C.readBackup(cfg, first, deps), db);
  assert.deepEqual(await C.readBackup(cfg, other, deps), old);
  assert.deepEqual(await C.readBackup(cfg, archived, deps), old);
  assert.deepEqual(new Set((await C.snapshots(cfg, deps)).map(x => x.id)), new Set([archived, first, other]));
  const before = files.size;
  await assert.rejects(call(cfg, "backupOverwrite", {scheduleId: "../library", packet: await C.seal(db, cfg.key)}), /schedule/i);
  await assert.rejects(call(cfg, "backupOverwrite", {scheduleId, packet: {format: "wrong"}}), /encrypted library/i);
  assert.equal(files.size, before);
});

test("bridge overwrite preserves the last confirmed backup when replacement creation or publication fails", async () => {
  const {cfg, call, folder, props} = bridge(), deps = {call}, {db, d, t} = lib(), scheduleId = M.id();
  const id = await C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps), old = structuredClone(db);
  M.update(db, d, t, {note: "New data"});
  const create = folder.createFile;
  folder.createFile = () => {throw Error("Drive unavailable");};
  await assert.rejects(C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps), /Drive unavailable/);
  assert.deepEqual(await C.readBackup(cfg, id, deps), old);
  folder.createFile = create;
  const set = props.set.bind(props);
  props.set = () => {throw Error("Properties unavailable");};
  await assert.rejects(C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps), /Properties unavailable/);
  assert.deepEqual(await C.readBackup(cfg, id, deps), old);
  props.set = set;
  await C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps);
  assert.deepEqual(await C.readBackup(cfg, id, deps), db);
  assert.equal((await C.snapshots(cfg, deps)).length, 1);
});

test("bridge cleanup failures remain visible and the current replacement stays recoverable", async () => {
  const {cfg, call, files} = bridge(), deps = {call}, {db, d, t} = lib(), scheduleId = M.id();
  const id = await C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps);
  const oldFile = [...files.values()][0], retire = oldFile.setTrashed;
  oldFile.setTrashed = () => {throw Error("cannot trash");};
  M.update(db, d, t, {note: "Replacement must stay available"});
  await assert.rejects(C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps), /previous copy.*retir/i);
  assert.deepEqual(await C.readBackup(cfg, id, deps), db);
  assert.equal((await C.snapshots(cfg, deps)).length, 1);
  oldFile.setTrashed = retire;
  await C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps);
  assert.equal([...files.values()].filter(f => f.live()).length, 1);
});

test("bridge overwrite keeps encrypted packets above 10 MB supported", async () => {
  const {cfg, call} = bridge(), deps = {call}, {db, d, t} = lib(), scheduleId = M.id();
  await C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps);
  M.update(db, d, t, {note: "x".repeat(8 * 1024 * 1024)});
  const id = await C.backup(db, cfg, {mode: "overwrite", scheduleId}, deps);
  const packet = await call(cfg, "readBackup", {id});
  assert.ok(JSON.stringify(packet).length > 10 * 1024 * 1024);
  assert.deepEqual(await C.unseal(packet, cfg.key), db);
  assert.equal((await C.snapshots(cfg, deps)).length, 1);
});

test("older bridges give clear overwrite setup guidance without silently creating archives", async () => {
  const {db} = lib(), cfg = {mode: "bridge", key: C.newKey()}, ops = [];
  await assert.rejects(C.backup(db, cfg, {mode: "overwrite", scheduleId: M.id()}, {call: async (c, op) => {
    ops.push(op);
    throw Error("Unknown action.");
  }}), /update.*Code\.gs.*redeploy/i);
  assert.deepEqual(ops, ["backupOverwrite"]);
});
