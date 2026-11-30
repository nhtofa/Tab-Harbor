import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../model.js";
import {duplicateSets, suggestedCopies, cleanCopies, libraryPage, searchPredicate} from "../collections.js";
import {importBookmarks, exportBookmarks} from "../bookmarks.js";

test("domain search combines whole hosts, subdomains, phrases and text in any order", () => {
  const match = searchPredicate('manual site:Example.org "repair log"');
  const text = "A repair log for the new manual";
  assert.ok(match(text, "https://docs.example.org/"));
  assert.ok(match(text, "https://example.org/"));
  assert.ok(!match(text, "https://badexample.org/"));
  assert.ok(!match(text, "https://example.org.test/"));
  assert.ok(!match("repair manual log", "https://example.org/"));
  assert.ok(!match(text));
});

test("large groups paginate in order and retain their full restore collection", () => {
  const tabs = Array.from({length: 3210}, (_, i) => ({id: i}));
  const groups = [{tabs: tabs.slice(0, 3), collapsed: true}, {tabs: []}, {tabs}];
  const first = libraryPage(groups, 0, false);
  assert.equal(first.entries[0].tabs.length, 0);
  assert.equal(first.entries[2].tabs.length, 78);
  assert.equal(first.entries[2].group.tabs.length, 3210);
  const result = Array.from({length: first.pages}, (_, i) => libraryPage(groups, i, false).entries.flatMap(e => e.tabs));
  assert.deepEqual(result.flat(), tabs);
  assert.equal(libraryPage(groups, 900, false).current, first.pages - 1);
  assert.equal(libraryPage(groups, 0, true).entries[0].tabs.length, 3);
});

test("duplicate suggestions protect metadata, locks, private copies, queries and fragments", () => {
  const db = M.blank(), dev = M.id();
  const group = M.create(db, dev, "group", {});
  const locked = M.create(db, dev, "group", {locked: true});
  const add = (extra = {}) => M.create(db, dev, "tab", {parent: group.id, url: "https://example.com", ...extra});
  const plain = add({url:"https://example.com/"}), noted = add({note:"Keep me"});
  const lockedTab = add({parent:locked.id});
  for (const key of [{quick:true},{star:true},{task:"todo"},{pin:true},{native:"{}"},{private:true},{url:"https://example.com/?v=1"},{url:"https://example.com/#one"}]) add(key);
  const sets = duplicateSets(db);
  assert.equal(sets.length, 1);
  assert.equal(sets[0].length, 8);
  assert.deepEqual(suggestedCopies(db, sets[0]).map(t => t.id), [plain.id]);
  assert.throws(() => cleanCopies(db, dev, sets[0].map(t => t.id)), /at least one/);
  assert.throws(() => cleanCopies(db, dev, [plain.id, lockedTab.id]), /Unlock/);
  assert.equal(db.items[plain.id].deleted, false);
  assert.equal(cleanCopies(db, dev, [plain.id]), 1);
  assert.ok(db.items[plain.id].bin);
  assert.ok(!db.items[noted.id].deleted);
  assert.throws(() => cleanCopies(db, dev, [plain.id]), /changed/);
});

test("if every copy is plain, the earliest copy stays", () => {
  const db = M.blank(), d = M.id();
  for (const created of [5, 2, 9]) M.create(db, d, "tab", {url:"https://example.org", created});
  const [set] = duplicateSets(db);
  assert.deepEqual(suggestedCopies(db, set).map(tab => tab.created), [5, 9]);
});

test("bookmark transfer preserves nested and empty folders, named groups, escaping and record order", () => {
  const db = M.blank(), device = M.id();
  const {id, tabs} = importBookmarks(db, device, [
    {kind:"folder", title:"Top & More", parent:-1},
    {kind:"folder", title:"Empty", parent:0},
    {kind:"group", title:"Saved group", parent:0},
    {kind:"tab", title:"A < B", parent:2, url:"https://example.org/?x=1&y=2"},
    {kind:"tab", title:"Loose", parent:0, url:"https://example.net/"}
  ], "Import");
  assert.equal(tabs, 2);
  const [top] = M.children(db, id, "folder");
  assert.equal(top.title, "Top & More");
  assert.deepEqual(M.children(db, top.id, "group").map(g => g.title), ["Saved group", "Bookmarks"]);
  M.validate(db);
  const html = exportBookmarks(db);
  assert.match(html, /Top &amp; More/);
  assert.match(html, /A &lt; B/);
  assert.match(html, /x=1&amp;y=2/);
  assert.match(html, /DATA-TAB-HARBOR="group">Saved group/);
  assert.match(html, />Empty<\/H3>/);
});
