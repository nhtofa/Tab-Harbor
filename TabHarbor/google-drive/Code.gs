// Tab Harbor personal Google Drive bridge. Run setupTabHarbor_ in the editor.
// All helpers are private to Apps Script; only the HTTP entry points are public.
function setupTabHarbor_() {
  const p = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    if (!p.getProperty("root")) p.setProperty("root", DriveApp.createFolder("Tab Harbor").getId());
    if (!p.getProperty("token")) p.setProperty("token", random_());
    console.log("Setup complete. Copy the token from Project Settings → Script Properties.");
  } finally {
    lock.releaseLock();
  }
}
function random_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
}
function root_() {
  return DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty("root"));
}
function reply_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
function file_(name) {
  const it = root_().getFilesByName(name);
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed()) return f;
  }
  return null;
}
function data_(file) {
  return JSON.parse(file.getBlob().getDataAsString("UTF-8"));
}
function save_(name, data) {
  return root_().createFile(Utilities.newBlob(JSON.stringify(data), "application/json", name));
}
function goodId_(x) {
  return typeof x === "string" && /^[0-9a-f]{64}$/.test(x);
}
function goodScheduleId_(x) {
  return typeof x === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(x);
}
function latestId_(x) {
  return typeof x === "string" && x.startsWith("latest-") && goodScheduleId_(x.slice(7));
}
function same_(a, b) {
  if (!goodId_(a) || !goodId_(b)) return false;
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function packet_(p) {
  if (!p || p.format !== "tab-harbor-aes-1" || !/^[-\w]{16}$/.test(p.iv) || typeof p.data !== "string" || p.data.length < 20 || p.data.length > 34000000 || !/^[-\w]+$/.test(p.data)) throw Error("Invalid or oversized encrypted library.");
  return {
    format: p.format,
    iv: p.iv,
    data: p.data
  };
}
// Apps Script does not provide the browser URL constructor. Only share explicit
// HTTP(S) addresses without user information or ambiguous control characters.
function shareableTab_(t) {
  if (!t || typeof t.url !== "string" || /[\s\\\u0000-\u001f\u007f]/.test(t.url)) return false;
  const authority = /^https?:\/\/([^/?#]+)/i.exec(t.url);
  return Boolean(authority && !authority[1].includes("@"));
}
function doPost(e) {
  try {
    const a = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    if (!same_(props.getProperty("token"), a.token)) return reply_({
      ok: false,
      error: "Pairing token was rejected."
    });
    const lock = LockService.getScriptLock();
    lock.waitLock(12000);
    try {
      return reply_({
        ok: true,
        data: action_(props, a)
      });
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return reply_({
      ok: false,
      error: String(err.message || err).slice(0, 240)
    });
  }
}
function action_(props, a) {
  const head = JSON.parse(props.getProperty("head") || '{"version":""}');
  switch (a.op) {
    case "head":
      return {
        version: head.version,
        packet: head.version && head.version !== a.known ? data_(DriveApp.getFileById(head.id)) : null
      };
    case "commit":
      {
        if (a.expected !== head.version) return {
          conflict: true
        };
        const p = packet_(a.packet),
          version = random_(),
          day = new Date().toISOString().slice(0, 10);
        if (props.getProperty("backupDay") !== day) {
          save_("backup-" + random_() + ".json", p);
          props.setProperty("backupDay", day);
        }
        const f = save_("library-" + version + ".json", p);
        props.setProperty("head", JSON.stringify({
          version: version,
          id: f.getId()
        }));
        if (head.id) {
          try {
            DriveApp.getFileById(head.id).setTrashed(true);
          } catch (ignore) {}
        }
        return {
          version: version
        };
      }
    case "backup":
      {
        const key = random_();
        save_("backup-" + key + ".json", packet_(a.packet));
        return key;
      }
    case "backupOverwrite":
      {
        if (!goodScheduleId_(a.scheduleId)) throw Error("Invalid backup schedule.");
        const key = "latest-" + a.scheduleId, name = "backup-" + key + ".json";
        // Create first: setContent has a 10 MB limit, below the encrypted packet
        // limit. The pointer publishes one confirmed copy even if cleanup stops.
        const f = save_(name, packet_(a.packet));
        props.setProperty("backup:" + key, f.getId());
        try {
          const previous = root_().getFilesByName(name);
          while (previous.hasNext()) {
            const old = previous.next();
            if (old.getId() !== f.getId() && !old.isTrashed()) old.setTrashed(true);
          }
        } catch (error) {
          throw Error("The current backup was saved, but the previous copy could not be retired. Retry this backup.");
        }
        return key;
      }
    case "backups":
      return list_("backup");
    case "readBackup":
      {
        if (!goodId_(a.id) && !latestId_(a.id)) throw Error("Invalid backup.");
        let f;
        if (latestId_(a.id)) {
          const pointer = props.getProperty("backup:" + a.id);
          if (pointer) {
            try { f = DriveApp.getFileById(pointer); } catch (ignore) {}
          }
        } else f = file_("backup-" + a.id + ".json");
        if (!f || f.isTrashed() || f.getName() !== "backup-" + a.id + ".json") throw Error("Backup unavailable.");
        return data_(f);
      }
    case "share":
      {
        if (!goodId_(a.id) || !Array.isArray(a.groups)) throw Error("Invalid list.");
        const groups = a.groups.map(function (g) {
          return {
            title: String(g.title),
            tabs: g.tabs.filter(shareableTab_).map(t => ({
              url: t.url,
              title: String(t.title)
            }))
          };
        });
        if (!groups.some(g => g.tabs.length)) throw Error("Select a group with web links.");
        if (file_("share-" + a.id + ".json")) return a.id;
        const qr = typeof a.qr === "string" && /^[01]+(?:\n[01]+)*$/.test(a.qr) && a.qr.length < 33000 ? a.qr : "";
        save_("share-" + a.id + ".json", {
          groups: groups,
          qr: qr
        });
        return a.id;
      }
    case "shares":
      return list_("share");
    case "unshare":
      {
        if (!goodId_(a.id)) throw Error("Invalid share.");
        const f = file_("share-" + a.id + ".json");
        if (f) f.setTrashed(true);
        return true;
      }
    default:
      throw Error("Unknown action.");
  }
}
function list_(prefix) {
  const out = [],
    it = root_().getFiles();
  const rx = new RegExp("^" + prefix + "-([0-9a-f]{64}" + (prefix === "backup" ? "|latest-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}" : "") + ")\\.json$");
  const props = PropertiesService.getScriptProperties();
  while (it.hasNext()) {
    const f = it.next(),
      m = rx.exec(f.getName());
    if (m && !f.isTrashed()) {
      if (latestId_(m[1]) && props.getProperty("backup:" + m[1]) !== f.getId()) continue;
      const entry = {
        id: m[1],
        date: f.getDateCreated().getTime()
      };
      if (prefix === "share") entry.title = data_(f).groups.map(g => g.title).join(", ");
      out.push(entry);
    }
  }
  return out.sort((a, b) => b.date - a.date);
}
function doGet(e) {
  const id = e && e.parameter && e.parameter.share;
  if (!goodId_(id)) return HtmlService.createHtmlOutput("Tab Harbor · Google Drive connection");
  const f = file_("share-" + id + ".json");
  if (!f) return HtmlService.createHtmlOutput("This shared list is no longer available.");
  const t = HtmlService.createTemplateFromFile("Shared");
  const payload = data_(f);
  for (const group of payload.groups) group.tabs = group.tabs.filter(shareableTab_);
  t.payload = payload;
  return t.evaluate().setTitle("Tab Harbor · Shared collection").addMetaTag("viewport", "width=device-width, initial-scale=1");
}
