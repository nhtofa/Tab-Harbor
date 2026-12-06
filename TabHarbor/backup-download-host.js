import { BACKUP_DOWNLOAD_TARGET } from "./backup-download-client.js";

export function registerBackupDownloadHost(runtime, urlAPI = URL) {
  const urls = new Set();
  let upload;

  function createUrl(parts, reply) {
    let url;
    try {
      url = urlAPI.createObjectURL(new Blob(parts, {type: "application/json"}));
    } catch {
      reply({remaining: urls.size});
      return;
    }
    urls.add(url);
    reply({url, remaining: urls.size});
  }

  runtime.onMessage.addListener((message, sender, reply) => {
    if (sender?.id !== runtime.id || message?.target !== BACKUP_DOWNLOAD_TARGET) return;

    if (message.action === "create" && typeof message.content === "string") {
      upload = undefined;
      createUrl([message.content], reply);
      return;
    }
    if (message.action === "release" && typeof message.url === "string") {
      if (urls.has(message.url)) {
        urlAPI.revokeObjectURL(message.url);
        urls.delete(message.url);
      }
      reply({remaining: urls.size});
      return;
    }

    const {action, uploadId} = message;
    if (typeof uploadId !== "string" || !uploadId) return;
    if (action === "begin") {
      // A worker restart may have left an unfinished upload in this host.
      upload = {id: uploadId, parts: []};
      reply({accepted: true});
      return;
    }
    if (action === "abort") {
      if (upload?.id === uploadId) upload = undefined;
      reply({remaining: urls.size});
      return;
    }
    if (upload?.id !== uploadId) return;
    if (action === "append" && typeof message.content === "string") {
      upload.parts.push(message.content);
      reply({accepted: true});
    } else if (action === "finish") {
      const {parts} = upload;
      upload = undefined;
      createUrl(parts, reply);
    }
  });
}

if (globalThis.chrome) registerBackupDownloadHost(chrome.runtime);
