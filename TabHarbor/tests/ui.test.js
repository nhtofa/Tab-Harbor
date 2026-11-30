import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../model.js";
class Element {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.listeners = {};
    this.style = {};
    this.dataset = {};
    this.attributes = {};
    this.value = "";
    this.hidden = false;
    this.classList = {
      add: () => {},
      remove: () => {}
    };
  }
  append(...items) {
    this.children.push(...items);
  }
  prepend(...items) {
    this.children.unshift(...items);
  }
  replaceChildren(...items) {
    this.children = items;
  }
  addEventListener(k, fn) {
    this.listeners[k] = fn;
  }
  setAttribute(k, v) {
    this.attributes[k] = v;
  }
  get textContent() {
    return this.text || "";
  }
  set textContent(v) {
    this.text = v;
  }
  querySelector() {
    return null;
  }
  focus() {}
  select() {}
  setSelectionRange() {}
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
  find(fn) {
    if (fn(this)) return this;
    for (const x of this.children) {
      const result = x.find?.(fn);
      if (result) return result;
    }
  }
}
test("dashboard, group actions, search and every main navigation screen render from the real UI module", async () => {
  const db = M.blank(),
    device = M.id();
  const g = M.create(db, device, "group", {
    title: "Reference"
  });
  M.create(db, device, "tab", {
    url: "https://example.com",
    title: "Manual",
    parent: g.id
  });
  const nodes = Object.fromEntries(["dialog", "dialog-body", "page", "crumb", "navigation", "tools", "save", "toast", "drawer", "sidebar", "drawer-open", "drawer-close", "jump", "jump-key", "skip", "capture-options"].map(k => [k, new Element(k === "dialog" ? "dialog" : "div")]));
  nodes.sidebar.parentElement = new Element("div");
  const state = {
      db,
      prefs: M.defaults,
      cloud: null,
      status: {},
      dirty: false
    },
    changes = {};
  globalThis.document = {
    querySelector: q => nodes[q.slice(1)] || nodes.page.find(n => q === "#" + n.id),
    createElement: tag => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
    documentElement: new Element("html"),
    addEventListener() {}
  };
  globalThis.window = {
    scrollTo() {},
    addEventListener: (k, fn) => {
      changes[k] = fn;
    }
  };
  globalThis.location = {
    hash: ""
  };
  globalThis.matchMedia = () => ({
    matches: false,
    addEventListener() {}
  });
  globalThis.chrome = {
    runtime: {
      getURL: x => "chrome-extension://test/" + x,
      sendMessage: async ({
        op
      }) => ({
        ok: true,
        value: op === "state" ? state : null
      })
    },
    storage: {
      local: {
        get: async () => ({})
      },
      onChanged: {
        addListener() {}
      }
    }
  };
  await import("../desk.js?ui");
  await new Promise(r => setImmediate(r));
  const find = (root, text) => root.find(n => n.textContent === text);
  assert.ok(find(nodes.page, "Manual"));
  assert.ok(find(nodes.page, "Reference"));
  const menu = nodes.page.find(n => n.attributes["aria-label"] === "Group actions for Reference");
  menu.listeners.click({});
  await new Promise(r => setImmediate(r));
  assert.equal(nodes.dialog.open, true);
  for (const label of ["Share as web page", "Merge into group…", "Edit note", "Add to quick list"]) assert.ok(find(nodes["dialog-body"], label));
  nodes.dialog.close();
  const search = nodes.page.find(n => n.id === "search");
  search.value = "absent";
  search.oninput();
  assert.ok(find(nodes.page, "No matching links"));
  for (const [route, expected] of [["settings", "Capture and restore"], ["drive", "Google Drive for desktop"], ["transfer", "OneTab text"], ["trash", "Trash is empty"], ["capture", "Choose what to save"], ["task", "Nothing here yet"]]) {
    location.hash = "#" + route;
    changes.hashchange();
    assert.ok(find(nodes.page, expected), route);
  }
  state.cloud = {
    mode: "folder",
    name: "Drive Test"
  };
  location.hash = "#drive";
  changes.hashchange();
  assert.ok(find(nodes.page, "Renew folder access"));
  assert.ok(find(nodes.page, "Show backups"));
});
