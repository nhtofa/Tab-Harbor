import * as M from "./model.js";
import { parseBookmarks, exportBookmarks } from "./bookmarks.js";
import { icon } from "./icons.js";
import { el, button, input, label, select, say, download } from "./view.js";

const count = (n, word) => n + " " + word + (n === 1 ? "" : "s");

export function renderTransfer({ page, db, groups, submit, edit, go }) {
  const section = el("div", undefined, "transfer-surface");
  const panel = (heading, css = "") => {
    const node = el("section", undefined, "panel transfer-panel " + css);
    node.append(el("h2", heading));
    section.append(node);
    return node;
  };
  const imports = panel("Import a file", "import-panel");
  const zone = el("div", undefined, "file-drop");
  zone.id = "file-drop";
  const mark = el("span", undefined, "file-drop-mark");
  mark.append(icon("file-import"));
  const words = el("div", undefined, "file-drop-copy");
  const zoneTitle = el("b", "Drop your file here");
  words.append(zoneTitle, el("small", "Library JSON, OneTab text or bookmarks HTML"));
  const chooser = input("", "file");
  chooser.id = "import-file";
  chooser.accept = ".json,.txt,.html,.htm,application/json,text/plain,text/html";
  chooser.hidden = true;
  const browse = button("Choose file", () => chooser.click());
  const status = el("p", "", "transfer-status");
  status.setAttribute("role", "status");
  zone.append(mark, words, browse, chooser);
  imports.append(zone, status);
  page.append(section);

  function previewText(raw, name) {
    const {groups, skipped} = M.parseText(raw);
    if (!groups.length) throw Error("No links found. Use one URL per line, with a blank line between groups.");
    const total = groups.reduce((sum, tabs) => sum + tabs.length, 0);
    const summary = [count(total, "link"), count(groups.length, "group"), count(skipped, "skipped line")].join(" · ");
    submit("Preview text import", [el("p", name, "preview-filename"), el("p", summary)], async () => {
      const result = await edit("importText", {text: raw});
      go("library");
      say(count(result.tabs, "link") + " imported.");
    }, "Import links");
  }

  async function preview(file, current) {
    const raw = (await file.text()).replace(/^\uFEFF/, "");
    if (!current() || !section.isConnected) return;
    const base = file.name.replace(/\.[^.]+$/, "");
    const ext = file.name.split(".").pop().toLowerCase();
    const fileName = el("p", file.name, "preview-filename");
    if (ext === "json" || (!["html", "htm"].includes(ext) && raw.trimStart().startsWith("{"))) {
      let json;
      try { json = JSON.parse(raw); } catch { throw Error("This JSON file could not be read. Choose a Tab Harbor library export."); }
      const source = M.validate(json);
      const summary = ["folder", "group", "tab"].map(kind => count(M.all(source, kind).length, kind)).join(" · ");
      const mode = select([["importJson", "Copy into a new folder"], ["mergeJson", "Merge edits and Trash by original ID"]], "importJson");
      submit("Preview library import", [fileName, el("p", summary), label("How to import", mode)], async () => {
        const id = await edit(mode.value, {source});
        go(id ? "folder=" + id : "library");
        say("Library imported.");
      }, "Import library");
    } else if (["html", "htm"].includes(ext) || file.type === "text/html") {
      const {entries, skipped} = parseBookmarks(raw);
      const name = input(base || "Imported bookmarks");
      const summary = ["folder", "group", "tab"].map(kind => count(entries.filter(e => e.kind === kind).length, kind === "tab" ? "link" : kind));
      summary.push(skipped + " unsupported links skipped");
      submit("Preview bookmark import", [fileName, el("p", summary.join(" · ")), label("New folder name", name)], async () => {
        const result = await edit("importBookmarks", {entries, title: name.value.trim()});
        go("folder=" + result.id);
        say(count(result.tabs, "bookmark") + " imported.");
      }, "Import bookmarks");
    } else {
      previewText(raw, file.name);
    }
  }

  let serial = 0;
  async function readFiles(files) {
    const turn = ++serial;
    const current = () => turn === serial;
    status.dataset.error = "false";
    try {
      if (files.length !== 1) throw Error("Choose one file at a time to preview its contents.");
      const [file] = files;
      if (!/\.(json|txt|html?)$/i.test(file.name) && !["application/json", "text/plain", "text/html"].includes(file.type))
        throw Error("Choose a .json, .txt or .html export.");
      status.textContent = "Reading " + file.name + "…";
      await preview(file, current);
      if (current()) status.textContent = "";
    } catch (error) {
      if (current()) {
        status.dataset.error = "true";
        status.textContent = error.message;
      }
    }
  }
  chooser.onchange = () => {
    const files = Array.from(chooser.files);
    chooser.value = "";
    if (files.length) readFiles(files);
  };
  function fileEvent(event) { return Array.from(event.dataTransfer?.types || []).includes("Files"); }
  function active(value) {
    zone.dataset.over = String(value);
    zoneTitle.textContent = value ? "Release to preview" : "Drop your file here";
  }
  section.addEventListener("dragover", event => {
    if (!fileEvent(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    active(true);
  });
  section.addEventListener("dragleave", event => {
    if (!section.contains(event.relatedTarget)) active(false);
  });
  section.addEventListener("drop", event => {
    if (!fileEvent(event)) return;
    event.preventDefault();
    event.stopPropagation();
    active(false);
    readFiles(Array.from(event.dataTransfer.files));
  });

  const paste = panel("OneTab text");
  const text = el("textarea");
  text.rows = 3;
  text.placeholder = "https://example.com | Example page";
  paste.append(label("Paste links", text, "Use a blank line between groups."), button("Preview links", () => previewText(text.value, "Pasted links")));

  const exports = panel("Export your collection");
  function format(title, description, caption, action) {
    const row = el("div", undefined, "export-format");
    const copy = el("div");
    copy.append(el("b", title), el("small", description));
    row.append(copy, button(caption, action));
    exports.append(row);
  }
  format("Full library", "Folders, tabs, notes, flags and Trash.", "Download library JSON",
    () => download("TabHarbor-library.json", JSON.stringify(db, null, 2), "application/json"));
  format("Browser bookmarks", "Folder hierarchy and live links.", "Download bookmarks HTML",
    () => download("TabHarbor-bookmarks.html", exportBookmarks(db), "text/html"));
  format("OneTab text", "Links and titles, separated into groups.", "Download all as text",
    () => download("TabHarbor-links.txt", M.asText(groups()), "text/plain"));
  exports.append(button("Copy all links and titles", async () => {
    await navigator.clipboard.writeText(M.asText(groups()));
    say("List copied.");
  }, "text-control"));
}
