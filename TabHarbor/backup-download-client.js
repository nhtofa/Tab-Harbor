export const BACKUP_DOWNLOAD_TARGET = "tab-harbor-backup-download";
const DOCUMENT = "backup-download.html";
const CREATE_ERROR = "Chrome could not prepare the local backup download.";
const NO_RECEIVER = "Could not establish connection. Receiving end does not exist.";
// Chrome caps serialized extension messages at 64 MiB. Even if every code
// unit is escaped in JSON, this bound leaves room for the message envelope.
const CHUNK_LENGTH = 1024 * 1024;

export function createBackupDownloadClient(api) {
  // Serialize the document check, messaging, and close so a release cannot
  // close the host while another backup is creating a URL.
  let queue = Promise.resolve();
  function enqueue(task) {
    const result = queue.then(task);
    queue = result.catch(() => {});
    return result;
  }

  async function hasDocument() {
    const contexts = await api.runtime.getContexts({
      contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [api.runtime.getURL(DOCUMENT)]
    });
    return contexts.length > 0;
  }

  function isBackupUrl(url) {
    return typeof url === "string" && url.startsWith("blob:" + api.runtime.getURL(""));
  }

  async function send(action, values) {
    try {
      return await api.runtime.sendMessage({target: BACKUP_DOWNLOAD_TARGET, action, ...values});
    } catch (error) {
      if (error?.message !== NO_RECEIVER) throw error;
    }
  }

  async function transfer(uploadId, content) {
    for (let offset = 0; offset < content.length;) {
      let end = Math.min(offset + CHUNK_LENGTH, content.length);
      const lastUnit = content.charCodeAt(end - 1);
      // Blob encodes each part separately. Keep a trailing high surrogate
      // with the next part so it can be encoded with its low surrogate.
      if (end < content.length && lastUnit >= 0xd800 && lastUnit <= 0xdbff) end--;
      const response = await send("append", {uploadId, content: content.slice(offset, end)});
      if (response?.accepted !== true) throw Error(CREATE_ERROR);
      offset = end;
    }
    return send("finish", {uploadId});
  }

  async function create(content) {
    if (typeof content !== "string") throw Error(CREATE_ERROR);
    let uploadId, remaining;
    let openedDocument = false;
    try {
      if (content.length > CHUNK_LENGTH) uploadId = crypto.randomUUID();
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!await hasDocument()) {
          // Chrome resolves this after the document's initial page load.
          await api.offscreen.createDocument({
            url: DOCUMENT, reasons: ["BLOBS"], justification: "Create temporary URLs for local backup files."
          });
          openedDocument = true;
        }
        let response = uploadId ? await send("begin", {uploadId}) : await send("create", {content});
        if (response !== undefined) {
          if (uploadId && response?.accepted === true) response = await transfer(uploadId, content);
          if (isBackupUrl(response?.url)) return response.url;
          remaining = response?.remaining;
          break;
        }
        // An existing document can still be starting or have just closed.
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 25));
      }
    } catch {
      // Browser and Blob errors may include details from the request.
    }
    if (uploadId) {
      try {
        const response = await send("abort", {uploadId});
        remaining = response?.remaining ?? remaining;
      } catch {
        // The host may have closed while the transfer was in progress.
      }
    }
    if (remaining === 0 || (remaining === undefined && openedDocument)) {
      try { await api.offscreen.closeDocument(); } catch {}
    }
    throw Error(CREATE_ERROR);
  }

  async function release(url) {
    try {
      if (!isBackupUrl(url) || !await hasDocument()) return;
      const response = await send("release", {url});
      if (response?.remaining === 0) await api.offscreen.closeDocument();
    } catch {
      // A lost document has already released its object URLs.
    }
  }

  return {
    create: content => enqueue(() => create(content)),
    release: url => enqueue(() => release(url))
  };
}
