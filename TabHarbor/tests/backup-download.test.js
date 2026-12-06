import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { BACKUP_DOWNLOAD_TARGET, createBackupDownloadClient } from "../backup-download-client.js";
import { registerBackupDownloadHost } from "../backup-download-host.js";

const extensionId = "tab-harbor";
const extensionUrl = "chrome-extension://" + extensionId + "/";
const sender = {id: extensionId};
const payload = JSON.stringify({title: "বাংলা notes", note: "private backup content"});
const request = (action, values) => ({target: BACKUP_DOWNLOAD_TARGET, action, ...values});
const mib = 1024 * 1024;

function setup() {
  const live = new Map(), revoked = [], documents = [], messages = [];
  let host, nextUrl = 0, closed = 0, startFailures = 0, createFailure = false, closeOnSend = false;
  let beforeLoad = async () => {}, respond;
  let messageLimit, failingAppend, appendCount = 0;

  function openHost() {
    assert.equal(host, undefined);
    const onMessage = {addListener(listener) { host = listener; }};
    registerBackupDownloadHost({id: extensionId, onMessage}, {
      createObjectURL(blob) {
        if (createFailure) throw Error(payload);
        const url = "blob:" + extensionUrl + ++nextUrl;
        live.set(url, blob);
        return url;
      },
      revokeObjectURL(url) {
        assert.equal(live.delete(url), true);
        revoked.push(url);
      }
    });
  }

  function loseHost() {
    host = undefined;
    live.clear();
  }

  function dispatch(message, from = sender) {
    let result;
    host(message, from, reply => { result = reply; });
    return result;
  }

  const chrome = {
    runtime: {
      getURL: path => extensionUrl + path,
      async getContexts(filter) {
        assert.deepEqual(filter, {contextTypes: ["OFFSCREEN_DOCUMENT"], documentUrls: [extensionUrl + "backup-download.html"]});
        return host ? [{contextType: "OFFSCREEN_DOCUMENT"}] : [];
      },
      async sendMessage(message) {
        messages.push(message);
        if (messageLimit && Buffer.byteLength(JSON.stringify(message)) > messageLimit) {
          throw Error("Message length exceeded maximum allowed length.");
        }
        if (message.action === "append" && ++appendCount === failingAppend) throw Error(payload);
        if (closeOnSend) {
          closeOnSend = false;
          loseHost();
        }
        const available = host && startFailures === 0;
        if (startFailures > 0) startFailures--;
        if (!available) throw Error("Could not establish connection. Receiving end does not exist.");
        return respond ? respond(message) : dispatch(message);
      }
    },
    offscreen: {
      async createDocument(options) {
        documents.push(options);
        await beforeLoad();
        openHost();
      },
      async closeDocument() {
        assert.ok(host);
        assert.equal(live.size, 0);
        closed++;
        loseHost();
      }
    }
  };
  return {
    chrome, live, revoked, documents, messages, openHost, loseHost, dispatch,
    get closed() { return closed; },
    failCreation: () => createFailure = true,
    delayLoad: wait => beforeLoad = wait,
    waitForListener: failures => startFailures = failures,
    loseOnSend: () => closeOnSend = true,
    respondWith: reply => respond = () => reply,
    setMessageLimit: limit => messageLimit = limit,
    failAppend: index => failingAppend = index
  };
}

test("creates an opaque Blob URL for the exact JSON after the host loads", async () => {
  const w = setup(), client = createBackupDownloadClient(w.chrome);
  let ready, beginLoad;
  const loading = new Promise(resolve => { beginLoad = resolve; });
  w.delayLoad(() => new Promise(resolve => { ready = resolve; beginLoad(); }));
  const result = client.create(payload);
  await loading;
  assert.equal(w.messages.length, 0);
  ready();

  const url = await result;
  assert.match(url, /^blob:chrome-extension:\/\/tab-harbor\/\d+$/);
  assert.equal(url.includes(payload), false);
  assert.equal(w.live.get(url).type, "application/json");
  assert.equal(await w.live.get(url).text(), payload);
  assert.deepEqual(w.documents, [{
    url: "backup-download.html", reasons: ["BLOBS"], justification: "Create temporary URLs for local backup files."
  }]);
  assert.deepEqual(w.messages, [request("create", {content: payload})]);
});

test("reassembles more than 64 MiB of JSON under a per-message size limit", async () => {
  const w = setup(), client = createBackupDownloadClient(w.chrome);
  w.setMessageLimit(2 * mib);
  const content = '{"note":"' + "x".repeat(64 * mib) + '"}';

  const url = await client.create(content);

  assert.match(url, /^blob:chrome-extension:\/\/tab-harbor\/\d+$/);
  assert.equal(w.live.get(url).type, "application/json");
  assert.equal(w.live.get(url).size, content.length);
  assert.ok(await w.live.get(url).text() === content);
  assert.equal(w.messages[0].action, "begin");
  assert.equal(w.messages.at(-1).action, "finish");
  const chunks = w.messages.slice(1, -1);
  assert.ok(chunks.length > 64);
  assert.ok(chunks.every(message => message.action === "append" && message.content.length <= mib));
  await client.release(url);
  assert.equal(w.closed, 1);
});

test("keeps surrogate pairs intact at a chunk boundary", async () => {
  const w = setup(), client = createBackupDownloadClient(w.chrome);
  const prefix = '{"note":"';
  const content = prefix + "x".repeat(mib - prefix.length - 1) + '😀 বাংলা"}';

  const url = await client.create(content);

  assert.equal(w.live.get(url).size, Buffer.byteLength(content));
  assert.ok(await w.live.get(url).text() === content);
  const chunks = w.messages.filter(message => message.action === "append");
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].content.length, mib - 1);
  assert.ok(chunks[1].content.startsWith("😀"));
});

test("aborts a failed append without closing a host with another download", async () => {
  const w = setup(), client = createBackupDownloadClient(w.chrome);
  const activeUrl = await client.create(payload);
  w.failAppend(2);

  await assert.rejects(client.create("x".repeat(mib + 1)), {message: "Chrome could not prepare the local backup download."});

  const {uploadId} = w.messages.find(message => message.action === "begin");
  assert.deepEqual(w.messages.at(-1), request("abort", {uploadId}));
  assert.equal(w.dispatch(request("finish", {uploadId})), undefined);
  assert.deepEqual([...w.live.keys()], [activeUrl]);
  assert.equal(w.closed, 0);
  const nextUrl = await client.create("x".repeat(mib + 1));
  assert.ok(w.live.has(nextUrl));
});

test("closes a newly opened idle host after a failed append", async () => {
  const w = setup(), client = createBackupDownloadClient(w.chrome);
  w.failAppend(2);

  await assert.rejects(client.create("x".repeat(mib + 1)), {message: "Chrome could not prepare the local backup download."});

  assert.equal(w.messages.at(-1).action, "abort");
  assert.equal(w.closed, 1);
});

test("a new backup replaces unfinished chunks left by a stopped worker", async () => {
  const w = setup();
  w.openHost();
  const abandoned = {uploadId: "abandoned"}, current = {uploadId: "current"};
  w.dispatch(request("begin", abandoned));
  w.dispatch(request("append", {...abandoned, content: "old content"}));

  w.dispatch(request("begin", current));
  assert.equal(w.dispatch(request("append", {...abandoned, content: "stale chunk"})), undefined);
  assert.equal(w.dispatch(request("finish", abandoned)), undefined);
  assert.equal(w.dispatch(request("append", {...current, content: "external"}), {id: "other-extension"}), undefined);
  w.dispatch(request("append", {...current, content: payload}));
  const {url} = w.dispatch(request("finish", current));
  assert.equal(await w.live.get(url).text(), payload);

  w.dispatch(request("begin", abandoned));
  w.dispatch(request("create", {content: "{}"}));
  assert.equal(w.dispatch(request("finish", abandoned)), undefined);
});

test("shares one offscreen document across concurrent downloads and closes after the last release", async () => {
  const w = setup(), client = createBackupDownloadClient(w.chrome);
  const [a, b] = await Promise.all([client.create(payload), client.create("{}")]);
  assert.notEqual(a, b);
  assert.equal(w.documents.length, 1);

  await client.release(a);
  assert.deepEqual([...w.live.keys()], [b]);
  assert.equal(w.closed, 0);

  const [, c] = await Promise.all([client.release(b), client.create("[]")]);
  assert.deepEqual([...w.live.keys()], [c]);
  assert.equal(w.closed, 1);
  assert.equal(w.documents.length, 2);
  await client.release(c);
  assert.deepEqual(w.revoked, [a, b, c]);
  assert.equal(w.closed, 2);
});

test("reuses an existing host after worker restart and recreates a missing host", async () => {
  const w = setup();
  const first = await createBackupDownloadClient(w.chrome).create(payload);
  const client = createBackupDownloadClient(w.chrome);
  await client.release(first);
  assert.deepEqual(w.revoked, [first]);
  assert.equal(w.closed, 1);
  assert.equal(w.documents.length, 1);

  const second = await client.create(payload);
  w.loseHost();
  await client.release(second);
  assert.deepEqual(w.revoked, [first]);
  assert.equal(w.documents.length, 2);

  const third = await client.create(payload);
  assert.deepEqual([...w.live.keys()], [third]);
  assert.equal(w.documents.length, 3);
});

test("retries while an existing host starts or when it vanishes between discovery and messaging", async () => {
  const w = setup(), client = createBackupDownloadClient(w.chrome);
  w.openHost();
  w.waitForListener(1);
  const first = await client.create(payload);
  assert.ok(w.live.has(first));
  assert.equal(w.documents.length, 0);

  w.loseOnSend();
  const second = await client.create(payload);
  assert.deepEqual([...w.live.keys()], [second]);
  assert.equal(w.documents.length, 1);
});

test("rejects unavailable hosts and unsafe responses without including private data in errors", async () => {
  const w = setup(), client = createBackupDownloadClient(w.chrome);
  w.waitForListener(50);
  await assert.rejects(client.create(payload), /Chrome could not prepare the local backup download\./);
  assert.equal(w.messages.length, 3);
  assert.equal(w.closed, 1);

  w.waitForListener(0);
  w.respondWith({url: "data:application/json," + payload, remaining: 0});
  await assert.rejects(client.create(payload), error => {
    assert.equal(error.message.includes(payload), false);
    return /Chrome could not prepare the local backup download\./.test(error.message);
  });
  assert.equal(w.closed, 2);
});

test("preserves existing URLs when a preexisting host does not respond", async () => {
  const w = setup(), client = createBackupDownloadClient(w.chrome);
  const first = await client.create(payload);
  w.waitForListener(50);
  await assert.rejects(client.create("{}"), /Chrome could not prepare the local backup download\./);
  assert.equal(w.closed, 0);
  assert.deepEqual([...w.live.keys()], [first]);
});

test("reports Blob creation failure safely and closes an idle host", async () => {
  const w = setup(), client = createBackupDownloadClient(w.chrome);
  w.failCreation();
  await assert.rejects(client.create(payload), {message: "Chrome could not prepare the local backup download."});
  assert.equal(w.closed, 1);
  assert.equal(w.live.size, 0);
});

test("host ignores unrelated and invalid messages and revokes only URLs it owns", () => {
  const w = setup();
  w.openHost();

  assert.equal(w.dispatch(request("create", {content: payload}), {id: "other-extension"}), undefined);
  assert.equal(w.dispatch({target: "another-feature", action: "create", content: payload}), undefined);
  assert.equal(w.dispatch(request("unexpected", {content: payload})), undefined);
  assert.equal(w.dispatch(request("create", {content: {payload}})), undefined);
  assert.equal(w.dispatch(request("release", {url: {}})), undefined);
  assert.equal(w.live.size, 0);

  const {url, remaining} = w.dispatch(request("create", {content: payload}));
  assert.equal(remaining, 1);
  assert.equal(w.dispatch(request("release", {url}), {id: "other-extension"}), undefined);
  assert.deepEqual(w.dispatch(request("release", {url: "blob:" + extensionUrl + "unknown"})), {remaining: 1});
  assert.deepEqual(w.revoked, []);
  assert.deepEqual(w.dispatch(request("release", {url})), {remaining: 0});
  assert.deepEqual(w.dispatch(request("release", {url})), {remaining: 0});
  assert.deepEqual(w.revoked, [url]);
});

test("offscreen document loads the host from an external module", async () => {
  const html = await readFile(new URL("../backup-download.html", import.meta.url), "utf-8");
  assert.match(html, /<script type="module" src="backup-download-host\.js"><\/script>/);
  assert.equal([...html.matchAll(/<script\b/g)].length, 1);
});
