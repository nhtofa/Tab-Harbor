import { blank, merge, validate, validId } from "./model.js";
const encode = new TextEncoder();
function base64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 16384) s += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(s).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}
function bytes(s) {
  return Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
}
export const newKey = () => base64(crypto.getRandomValues(new Uint8Array(32)));
export function checkKey(key) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(key) || base64(bytes(key)) !== key) throw Error("Enter the complete 43-character recovery key.");
}
async function aes(key) {
  checkKey(key);
  return crypto.subtle.importKey("raw", bytes(key), "AES-GCM", false, ["encrypt", "decrypt"]);
}
export async function seal(db, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const raw = await crypto.subtle.encrypt({
    name: "AES-GCM",
    iv
  }, await aes(key), encode.encode(JSON.stringify(db)));
  return {
    format: "tab-harbor-aes-1",
    iv: base64(iv),
    data: base64(new Uint8Array(raw))
  };
}
export async function unseal(packet, key) {
  if (packet?.format !== "tab-harbor-aes-1" || typeof packet.data !== "string" || typeof packet.iv !== "string") throw Error("Unrecognized encrypted backup.");
  let plain;
  try {
    plain = await crypto.subtle.decrypt({
      name: "AES-GCM",
      iv: bytes(packet.iv)
    }, await aes(key), bytes(packet.data));
  } catch {
    throw Error("The recovery key does not match this backup, or the file is damaged.");
  }
  return validate(JSON.parse(new TextDecoder().decode(plain)));
}
export function endpoint(url) {
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) throw Error("Use the deployed Google Apps Script URL ending in /exec.");
  return url;
}
export async function rpc(config, op, params = {}, transport = fetch) {
  const res = await transport(endpoint(config.url), {
    method: "POST",
    redirect: "follow",
    credentials: "omit",
    headers: {
      "Content-Type": "text/plain;charset=UTF-8"
    },
    body: JSON.stringify({
      op,
      token: config.token,
      ...params
    }),
    signal: AbortSignal.timeout(25000)
  });
  if (!res.ok) throw Error("Google Drive connection failed (HTTP " + res.status + ").");
  let msg;
  try {
    msg = await res.json();
  } catch {
    throw Error("Google returned a sign-in or error page. Check the web app deployment and access settings.");
  }
  if (!msg.ok) throw Error(msg.error || "Google Drive rejected the request.");
  return msg.data;
}
// Only the worker writes the database. The Drive bridge independently checks the
// revision under a server-side lock before publishing an encrypted replacement.
export async function syncBridge(db, cfg, cache, call = rpc) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const remote = await call(cfg, "head", {
      known: cache.version || ""
    });
    if (remote.packet) merge(db, await unseal(remote.packet, cfg.key));
    if (!cache.dirty && remote.version && !remote.packet) return {
      version: remote.version,
      dirty: false
    };
    if (!cache.dirty && remote.packet) return {
      version: remote.version,
      dirty: false
    };
    const result = await call(cfg, "commit", {
      expected: remote.version,
      packet: await seal(db, cfg.key)
    });
    if (result.conflict) {
      cache = {
        dirty: true,
        version: ""
      };
      continue;
    }
    return {
      version: result.version,
      dirty: false
    };
  }
  throw Error("Another device is still saving. Your changes are queued for the next sync.");
}
async function handlesDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("harbor-folders", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("handles");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
export async function folderHandle(slot, handle) {
  const db = await handlesDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("handles", handle ? "readwrite" : "readonly");
      const s = tx.objectStore("handles");
      const req = handle ? s.put(handle, slot) : s.get(slot);
      tx.oncomplete = () => resolve(handle || req.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
async function directory(cfg) {
  const dir = await folderHandle(cfg.slot);
  if (!dir || (await dir.queryPermission({
    mode: "readwrite"
  })) !== "granted") throw Error("Open Drive settings and grant folder access again.");
  return dir;
}
async function readFile(dir, name) {
  return JSON.parse(await (await (await dir.getFileHandle(name)).getFile()).text());
}
async function writeFile(dir, name, data) {
  const f = await dir.getFileHandle(name, {
    create: true
  });
  const out = await f.createWritable();
  try {
    await out.write(JSON.stringify(data));
    await out.close();
  } catch (e) {
    await out.abort().catch(() => {});
    throw e;
  }
}
const headName = /^harbor-device-[0-9a-f-]{36}\.json$/;
const backupName = /^harbor-backup-(?:[\dT_Z-]+|latest)-[0-9a-f-]{36}\.json$/;
const suffixDate = () => new Date().toISOString().replace(/[:.]/g, "_");
export async function syncFolder(db, cfg, cache, device, getDir = directory) {
  if (!validId(device)) throw Error("Invalid device.");
  const dir = await getDir(cfg),
    versions = {};
  let incoming = false;
  for await (const [name, file] of dir.entries()) {
    if (file.kind !== "file" || !headName.test(name)) continue;
    const envelope = await readFile(dir, name);
    versions[name] = envelope.rev;
    if (!envelope.rev || cache.versions?.[name] !== envelope.rev) incoming = merge(db, await unseal(envelope.packet, cfg.key)) || incoming;
  }
  const name = "harbor-device-" + device + ".json";
  if (cache.dirty || incoming || !versions[name]) {
    const packet = await seal(db, cfg.key);
    const rev = crypto.randomUUID();
    await writeFile(dir, name, {
      rev,
      packet
    });
    versions[name] = rev;
    const day = new Date().toISOString().slice(0, 10);
    if (cache.day !== day) {
      await writeFile(dir, "harbor-backup-" + day + "-" + device + ".json", packet);
      cache = {
        ...cache,
        day
      };
    }
  }
  return {
    versions,
    dirty: false,
    day: cache.day || ""
  };
}
export async function backup(db, cfg, options = {}, {call = rpc, getDir = directory} = {}) {
  const mode = options.mode === undefined ? "separate" : options.mode;
  if (mode !== "separate" && mode !== "overwrite") throw Error("Choose a valid backup mode.");
  if (mode === "overwrite" && !validId(options.scheduleId)) throw Error("Choose a valid backup schedule.");
  const packet = await seal(db, cfg.key);
  if (cfg.mode === "bridge") {
    if (mode === "separate") return call(cfg, "backup", {packet});
    try {
      return await call(cfg, "backupOverwrite", {packet, scheduleId: options.scheduleId.toLowerCase()});
    } catch (error) {
      if (/^Unknown action\.?$/i.test(String(error?.message || error))) {
        throw Error("Update the Google Drive bridge's Code.gs and redeploy the web app to use overwrite backups.");
      }
      throw error;
    }
  }
  const name = mode === "overwrite"
    ? "harbor-backup-latest-" + options.scheduleId.toLowerCase() + ".json"
    : "harbor-backup-" + suffixDate() + "-" + crypto.randomUUID() + ".json";
  await writeFile(await getDir(cfg), name, packet);
  return name;
}
export async function snapshots(cfg, {call = rpc, getDir = directory} = {}) {
  if (cfg.mode === "bridge") return call(cfg, "backups");
  const dir = await getDir(cfg),
    list = [];
  for await (const [name, handle] of dir.entries()) if (handle.kind === "file" && backupName.test(name)) list.push({
    id: name,
    date: (await handle.getFile()).lastModified
  });
  return list.sort((a, b) => b.date - a.date);
}
export async function readBackup(cfg, id, {call = rpc, getDir = directory} = {}) {
  if (cfg.mode === "bridge") return unseal(await call(cfg, "readBackup", {
    id
  }), cfg.key);
  if (!backupName.test(id)) throw Error("Invalid backup name.");
  return unseal(await readFile(await getDir(cfg), id), cfg.key);
}
export function stateCopy(db, device, source, title, api) {
  validate(source);
  const folder = api.create(db, device, "folder", {
    title,
    pos: -Date.now()
  });
  const entries = Object.values(source.items).filter(x => !x.deleted);
  const ids = new Map();
  for (const x of entries) ids.set(x.id, crypto.randomUUID());
  let lost;
  for (const x of entries) {
    const {
      id: oldId,
      stamps,
      kind,
      ...props
    } = x;
    let parent = ids.get(x.parent);
    if (!parent && kind === "tab") {
      lost ||= api.create(db, device, "group", {
        parent: folder.id,
        title: "Recovered tabs"
      });
      parent = lost.id;
    }
    const r = api.create(db, device, kind, {
      ...props,
      parent: parent || folder.id
    });
    delete db.items[r.id];
    r.id = ids.get(oldId);
    db.items[r.id] = r;
  }
  return folder.id;
}
