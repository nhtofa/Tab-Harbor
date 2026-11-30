import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../model.js";
import { acceptsLinkDrop, importDroppedLinks, parseLinkDrop } from "../link-drop.js";

function seed() {
  const db = M.blank(), d = M.id();
  const folder = M.create(db, d, "folder", {title: "Research"});
  const group = M.create(db, d, "group", {parent: folder.id, title: "Notes"});
  const put = (parent, urls, options = {}) => importDroppedLinks(db, d, {parent, urls, title: "Inbox"}, {...M.defaults, ...options});
  return {db, d, folder, group, put};
}

test("external drags accept URL lists and plain text; file and internal move drags bypass import", () => {
  assert.ok(acceptsLinkDrop({types: ["text/html", "text/uri-list"], files: []}));
  assert.ok(acceptsLinkDrop({types: ["text/plain"]}));
  for (const types of [["Files","text/uri-list"],["application/x-tabharbor-items","text/plain"],["text/html"]]) {
    assert.equal(acceptsLinkDrop({types}), false);
  }
  assert.equal(acceptsLinkDrop({types: ["text/uri-list"], files: [{}]}), false);
});

test("URI list comments and unsupported schemes are excluded; arbitrary plain prose is ignored", () => {
  assert.deepEqual(parseLinkDrop("# selected links\r\nHTTPS://a.test\r\nfile:///tmp/a\r\njavascript:void(0)\r\nhttps://b.test/x#heading", "https://ignore.test"), {
    urls: ["https://a.test/", "https://b.test/x#heading"], skipped: 2
  });
  assert.deepEqual(parseLinkDrop("", " https://a.test/ \nhttps://b.test/?x=1"), {urls: ["https://a.test/", "https://b.test/?x=1"], skipped: 0});
  assert.deepEqual(parseLinkDrop("", "See this link\nhttps://a.test/").urls, []);
  assert.deepEqual(parseLinkDrop("", "https://a.test/path and more").urls, []);
});

test("accepted links append in source order, keep duplicates when configured and create normal stamped records", () => {
  const {db, d, group, put} = seed();
  M.create(db,d,"tab",{parent:group.id, url:"https://start.test/", title:"First", pos:7});
  assert.deepEqual(put(group.id,["https://b.test","https://a.test","https://b.test"]), {group:group.id,added:3,skipped:0});
  assert.deepEqual(M.children(db,group.id,"tab").map(t=>t.url), ["https://start.test/","https://b.test/","https://a.test/","https://b.test/"]);
  assert.equal(M.validate(db),db);
});

test("skip-duplicates rechecks current data and avoids creating empty groups", () => {
  const {db,d,folder,group,put} = seed();
  M.create(db,d,"tab",{parent:group.id,title:"Old",url:"https://EXAMPLE.org:443"});
  const skipped = put(folder.id,["https://example.org/"],{duplicates:"skip"});
  assert.deepEqual(skipped,{added:0,skipped:1,group:""});
  const result = put(folder.id,["https://example.org","https://other.test","https://other.test/"],{duplicates:"skip"});
  assert.equal(result.skipped,2);
  assert.equal(M.children(db,folder.id,"group").length,2);
  assert.equal(db.items[result.group].title,"Inbox");
  assert.equal(M.children(db,result.group,"tab").length,1);
  assert.equal(db.items[put("",["https://root.test/"]).group].parent,"");
});

test("changed or locked destinations and unsafe URLs make no partial writes", () => {
  const {db,d,folder,group,put} = seed();
  let clock = db.clock;
  assert.throws(()=>put("",["https://ok.test/","javascript:void(0)"]),/complete web addresses/);
  assert.equal(db.clock,clock);
  M.update(db,d,folder,{locked:true});
  clock = db.clock;
  assert.throws(()=>put(group.id,["https://ok.test/"]),/unlocked/);
  assert.equal(db.clock,clock);
  M.update(db,d,folder,{locked:false,deleted:true});
  clock = db.clock;
  assert.throws(()=>put(group.id,["https://ok.test/"]),/unavailable/);
  assert.throws(()=>put(M.id(),["https://ok.test/"]),/available/);
  assert.equal(db.clock,clock);
});
