import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
const root = fileURLToPath(new URL("../", import.meta.url));
const read = f => readFileSync(join(root, f), "utf8");
test("all manifest entry points, HTML resources and ES module dependencies ship in the package", () => {
  const m = JSON.parse(read("manifest.json"));
  assert.equal(m.manifest_version, 3);
  assert.equal(m.background.type, "module");
  const files = [m.background.service_worker, m.options_page, ...Object.values(m.icons), "desk.html", "guide.html", "popup.html", "backup-download.html"];
  const checked = new Set();
  while (files.length) {
    const file = files.pop();
    if (checked.has(file)) continue;
    assert.ok(existsSync(join(root, file)), file);
    checked.add(file);
    const dir = dirname(file);
    if (file.endsWith(".html")) {
      const src = read(file);
      for (const match of src.matchAll(/(?:src|href)="([^"#]+)(?:#[^"]*)?"/g)) if (!/^https?:/.test(match[1])) files.push(join(dir, match[1]));
    }
    if (file.endsWith(".js")) for (const m of read(file).matchAll(/from\s+["'](\.[^"']+)["']/g)) files.push(join(dir, m[1]));
  }
  assert.ok(checked.has("worker.js") && checked.has("cloud.js") && checked.has(join("vendor", "QRPolynomial.js")));
  assert.ok(!m.host_permissions);
  assert.ok(m.optional_host_permissions.every(url => url.startsWith("https://script.google")));
});
test("Apps Script shared page template produces usable links and QR markup from real model content", () => {
  // Interpret the template control blocks, escaping output as the Apps Script template does.
  const template = readFileSync(new URL("../google-drive/Shared.html", import.meta.url), "utf8");
  let body = "let result='';",
    pos = 0;
  for (const m of template.matchAll(/<\?(=)?([\s\S]*?)\?>/g)) {
    body += "result+=" + JSON.stringify(template.slice(pos, m.index)) + ";";
    body += m[1] ? "result+=escape(" + m[2] + ");" : m[2] + "\n";
    pos = m.index + m[0].length;
  }
  body += "result+=" + JSON.stringify(template.slice(pos)) + ";result;";
  const markup = vm.runInNewContext(body, {
    escape: x => String(x).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;"),
    payload: {
      qr: "101\n010\n101",
      groups: [{
        title: "Quotes & notes",
        tabs: [{
          title: "A < B",
          url: "https://example.org/?a=1&b=2"
        }]
      }]
    }
  });
  assert.match(markup, /Quotes &amp; notes/);
  assert.match(markup, /A &lt; B/);
  assert.ok(markup.includes('href="https://example.org/?a=1&amp;b=2"'));
  assert.equal((markup.match(/<rect /g) || []).length, 5);
  assert.match(markup, /data-copy/);
  assert.match(markup, /data-open/);
});
