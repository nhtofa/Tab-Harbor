// Optional integration test: Playwright and its Chromium binary are development
// tools, not extension dependencies. Uses only disposable profiles and test data.
// Downloads permission is pregranted in a temporary copy because headless Chrome
// cannot answer the native permission dialog. The shipped manifest is untouched.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {chromium} = require(process.env.TAB_HARBOR_PLAYWRIGHT || "playwright");

async function main() {
  const root = path.resolve(__dirname, ".."), temp = fs.mkdtempSync(path.join(os.tmpdir(), "tab-harbor-smoke-"));
  const extension = path.join(temp, "extension"), profile = path.join(temp, "profile"), downloadPath = path.join(temp, "downloads");
  fs.cpSync(root, extension, {recursive: true, filter: source => !path.relative(root, source).split(path.sep).includes("tests")});
  const manifestPath = path.join(extension, "manifest.json"), manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  manifest.permissions = [...new Set([...manifest.permissions, "downloads"])];
  manifest.optional_permissions = (manifest.optional_permissions || []).filter(x => x !== "downloads");
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  fs.mkdirSync(downloadPath);
  fs.mkdirSync(path.join(profile, "Default"), {recursive: true});
  fs.writeFileSync(path.join(profile, "Default", "Preferences"), JSON.stringify({download: {default_directory: downloadPath, prompt_for_download: false}}));
  const errors = [];
  let context;
  async function launch() {
    context = await chromium.launchPersistentContext(profile, {
      headless: true, executablePath: process.env.TAB_HARBOR_BROWSER || undefined,
      args: ["--no-sandbox", "--disable-extensions-except=" + extension, "--load-extension=" + extension],
      viewport: {width: 1280, height: 900}
    });
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", {timeout: 15000});
    const cdp = await context.newCDPSession(context.pages()[0]);
    // Use the profile's Downloads preference. CDP's "allow" override can ignore
    // chrome.downloads filenames; Playwright's own override also renames files.
    await cdp.send("Browser.setDownloadBehavior", {behavior: "default"});
    return worker;
  }
  async function waitForRun(worker, id, runId) {
    for (let attempt = 0; attempt < 120; attempt++) {
      const result = await worker.evaluate(async ({id, runId}) => {
        const {backupSettings} = await chrome.storage.local.get("backupSettings");
        return backupSettings?.history.find(x => x.scheduleId === id && (!runId || x.id === runId));
      }, {id, runId});
      if (result?.status === "error") throw Error(result.error);
      if (result?.status === "success") return result;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    throw Error("The automatic backup did not finish in time.");
  }
  async function checkDownload(worker, run, tabs) {
    const [item] = await worker.evaluate(id => chrome.downloads.search({id}), run.downloadId);
    assert.equal(item.state, "complete");
    assert.ok(item.url.startsWith("blob:chrome-extension://"));
    assert.ok(!item.url.includes("PRIVATE_BACKUP_MARKER"));
    assert.ok(!item.url.includes("example.org"));
    const content = fs.readFileSync(item.filename, "utf8"), database = JSON.parse(content);
    assert.ok(Buffer.byteLength(content) > 2 * 1024 * 1024);
    assert.equal(Object.values(database.items).filter(x => x.kind === "tab" && !x.deleted).length, tabs);
    assert.ok(Object.values(database.items).some(x => x.title === "বাংলা private reference"));
    assert.ok(Object.values(database.items).some(x => x.note.includes("PRIVATE_BACKUP_MARKER")));
    assert.ok(!Object.hasOwn(database, "cloud"));
    assert.equal(path.basename(item.filename), path.basename(run.fileName));
    return {content, database, bytes: Buffer.byteLength(content), url: item.url, filename: item.filename};
  }
  async function runManual(page, worker, scheduleId) {
    const result = await page.evaluate(id => chrome.runtime.sendMessage({op: "backupScheduleRun", id}), scheduleId);
    assert.equal(result.ok, true, result.error);
    return waitForRun(worker, scheduleId, result.value.id);
  }
  try {
    let worker = await launch();
    const id = new URL(worker.url()).host, url = "chrome-extension://" + id + "/desk.html#settings";
    let page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(url);
    await page.getByRole("heading", {name: "Scheduled backups", exact: true}).waitFor();
    const appearance = page.getByText("Appearance", {exact: true}).locator("..").locator("select");
    await appearance.selectOption("light");
    await page.getByRole("button", {name: "Add schedule", exact: true}).click();
    assert.equal(await page.locator("select[name=mode]").inputValue(), "separate");
    await page.locator("select[name=mode]").selectOption("overwrite");
    await page.locator("input[name=name]").fill("Weekday backup");
    assert.equal(await page.locator(".backup-weekdays").isVisible(), false);
    await page.locator("select[name=kind]").selectOption("weekly");
    assert.equal(await page.locator(".backup-weekdays").isVisible(), true);
    await page.locator('input[name=weekday][value="0"]').check();
    await page.locator('input[name=weekday][value="4"]').check();
    await page.locator("input[name=time]").fill("09:00");
    await page.getByRole("button", {name: "Add time", exact: true}).click();
    await page.locator("input[name=time]").nth(1).fill("18:00");
    await page.getByRole("button", {name: "Save schedule", exact: true}).click();
    await page.locator("#dialog").waitFor({state: "hidden"});
    assert.equal(await appearance.inputValue(), "light");
    const saved = await worker.evaluate(async () => (await chrome.storage.local.get("backupSettings")).backupSettings.schedules[0]);
    assert.deepEqual(saved.weekdays, [0, 4]);
    assert.deepEqual(saved.times, ["09:00", "18:00"]);
    assert.equal(saved.enabled, false);
    assert.equal(saved.mode, "overwrite");
    await page.setViewportSize({width: 460, height: 820});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({width: 1280, height: 900});

    await page.evaluate(async () => {
      const M = await import(chrome.runtime.getURL("model.js"));
      const db = M.blank(), device = M.id();
      const folder = M.create(db, device, "folder", {title: "Browser smoke"});
      const group = M.create(db, device, "group", {parent: folder.id, title: "References", locked: true});
      for (let i = 0; i < 1200; i++) M.create(db, device, "tab", {
        parent: group.id, pos: i, title: i ? "Reference " + i : "বাংলা private reference",
        url: "https://example.org/private?item=" + i,
        note: "PRIVATE_BACKUP_MARKER " + "x".repeat(2048), pin: i === 0
      });
      await chrome.storage.local.set({db});
    });
    const rule = await page.evaluate(async () => {
      const result = await chrome.runtime.sendMessage({op: "backupScheduleSave", schedule: {
        name: "Automatic browser test", destination: "local", enabled: true, kind: "once", onceAt: Date.now() + 2000
      }});
      if (!result.ok) throw Error(result.error);
      return result.value;
    });
    await page.close();
    const run = await waitForRun(worker, rule.id), first = await checkDownload(worker, run, 1200);
    assert.equal((await worker.evaluate(() => chrome.runtime.getContexts({contextTypes: ["OFFSCREEN_DOCUMENT"]}))).length, 0);
    page = await context.newPage();
    await page.goto(url);
    const overwriteFirst = await checkDownload(worker, await runManual(page, worker, saved.id), 1200);
    const imported = await page.evaluate(async source => chrome.runtime.sendMessage({op: "edit", action: "importJson", source}), first.database);
    assert.equal(imported.ok, true, imported.error);
    const count = await worker.evaluate(async () => Object.values((await chrome.storage.local.get("db")).db.items).filter(x => x.kind === "tab" && !x.deleted).length);
    assert.equal(count, 2400);
    const overwriteSecond = await checkDownload(worker, await runManual(page, worker, saved.id), 2400);
    assert.equal(overwriteFirst.filename, overwriteSecond.filename);
    assert.notEqual(overwriteFirst.content, overwriteSecond.content);
    const latestFiles = fs.readdirSync(path.dirname(overwriteSecond.filename)).filter(name => name.includes(saved.id));
    assert.deepEqual(latestFiles, [path.basename(overwriteSecond.filename)]);
    const separateSecond = await checkDownload(worker, await runManual(page, worker, rule.id), 2400);
    assert.notEqual(first.filename, separateSecond.filename);
    assert.equal(fs.readFileSync(first.filename, "utf8"), first.content);
    const missed = await page.evaluate(async () => {
      const result = await chrome.runtime.sendMessage({op: "backupScheduleSave", schedule: {
        name: "Restart catch-up", destination: "local", enabled: true, kind: "once", onceAt: Date.now() + 2000
      }});
      if (!result.ok) throw Error(result.error);
      return result.value;
    });
    await context.close();
    context = null;
    await new Promise(resolve => setTimeout(resolve, 2400));
    worker = await launch();
    const recovered = await waitForRun(worker, missed.id), second = await checkDownload(worker, recovered, 2400);
    assert.equal((await worker.evaluate(() => chrome.runtime.getContexts({contextTypes: ["OFFSCREEN_DOCUMENT"]}))).length, 0);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({passed: true, version: manifest.version, extensionId: id,
      checks: ["real UI save and mode selection", "weekly field visibility", "unsaved preferences preserved", "narrow viewport", "automatic backup with UI closed", "opaque download history URL", "JSON restore", "overwrite updates one file", "separate mode retains both files", "browser restart catch-up", "offscreen cleanup"],
      firstBackupBytes: first.bytes, restartBackupBytes: second.bytes, restoredTabs: count,
      permissionMode: "downloads pregranted in a temporary copy; shipped manifest unchanged"}));
  } finally {
    if (context) await context.close();
    fs.rmSync(temp, {recursive: true, force: true});
  }
}
main().catch(error => {console.error(error); process.exitCode = 1;});
