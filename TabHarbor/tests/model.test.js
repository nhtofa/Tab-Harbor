import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../model.js";
import * as C from "../cloud.js";
import {applyDrop, undoDrop} from "../drop-move.js";
import QRCode from "../vendor/index.js";
function fixture() {
  const db = M.blank(),
    d = M.id(),
    f = M.create(db, d, "folder", {
      title: "Research"
    }),
    g = M.create(db, d, "group", {
      parent: f.id,
      title: "Read"
    }),
    t = M.create(db, d, "tab", {
      title: "Page",
      parent: g.id,
      url: "https://example.org/",
      pos: 0
    });
  return {
    db,
    d,
    f,
    g,
    t
  };
}
test("OneTab text round trip preserves groups, Unicode, and pipes in titles", () => {
  const source = "https://example.org/a | বাংলা | Research\r\n\r\nhttps://example.org/b\ninvalid\njavascript:alert(1)";
  const {
    groups,
    skipped
  } = M.parseText(source);
  assert.equal(groups.length, 2);
  assert.equal(skipped, 2);
  assert.deepEqual(M.parseText(M.asText(groups.map(tabs => ({
    tabs
  })))).groups, groups);
});
test("unsafe schemes remain excluded from imports and public pages", () => {
  for (const s of ["javascript:alert(1)", "data:text/html,hey", "blob:https://test/a", "about:blank", "chrome://quit"]) assert.equal(M.safeURL(s), "");
  assert.ok(M.safeURL("file:///tmp/file.pdf"));
  assert.equal(M.safeURL("file:///tmp/file.pdf", true), "");
  assert.ok(M.safeURL("chrome://settings/"));
  assert.equal(M.shareableURL("https://sample:example@example.org/page"), false);
  assert.equal(M.shareableURL("https://example.org/path@home"), true);
});
test("concurrent independent field edits merge and converge in both orders", () => {
  const {
      db,
      d,
      t
    } = fixture(),
    peer = M.id(),
    other = structuredClone(db);
  M.update(db, d, t, {
    star: true
  });
  M.update(other, peer, other.items[t.id], {
    note: "Review tomorrow"
  });
  const reverse = structuredClone(other);
  M.merge(reverse, db);
  M.merge(db, other);
  assert.deepEqual(reverse, db);
  assert.ok(t.star);
  assert.equal(t.note, "Review tomorrow");
  assert.equal(M.merge(db, other), false);
});
test("same-field conflict has a deterministic tie break; deletion survives a stale peer", () => {
  const {
      db,
      d,
      t
    } = fixture(),
    peer = M.id(),
    other = structuredClone(db);
  M.update(db, d, t, {
    title: "A"
  });
  M.update(other, peer, other.items[t.id], {
    title: "B"
  });
  const reverse = structuredClone(other);
  M.merge(reverse, db);
  M.merge(db, other);
  assert.deepEqual(reverse, db);
  M.deleteItems(db, d, [t.id]);
  M.merge(db, other);
  assert.equal(M.all(db, "tab").length, 0);
});
test("cyclic folder drops, moves into a locked destination and locked deletions are rejected", () => {
  const {
      db,
      d,
      f,
      g,
      t
    } = fixture(),
    f2 = M.create(db, d, "folder", {
      parent: f.id,
      title: "nested"
    });
  assert.throws(() => M.move(db, d, [f.id], f2.id));
  M.update(db, d, g, {
    locked: true
  });
  assert.throws(() => M.move(db, d, [t.id], g.id));
  assert.throws(() => M.deleteItems(db, d, [f.id]));
  assert.equal(M.all(db).length, 4);
});
test("multi-select movement retains order and drag-before reorders", () => {
  const {
      db,
      d,
      g,
      t
    } = fixture(),
    t2 = M.create(db, d, "tab", {
      parent: g.id,
      url: "https://two.test",
      title: "Two",
      pos: 1
    }),
    g2 = M.create(db, d, "group", {
      title: "Next"
    });
  M.move(db, d, [t2.id], g.id, t.id);
  assert.deepEqual(M.children(db, g.id, "tab").map(x => x.id), [t2.id, t.id]);
  M.move(db, d, [t2.id, t.id], g2.id);
  assert.deepEqual(M.children(db, g2.id, "tab").map(x => x.id), [t2.id, t.id]);
});
test("deleted parent racing a new remote tab keeps the tab visible in recovery", () => {
  const {
      db,
      d,
      g
    } = fixture(),
    other = structuredClone(db);
  M.deleteItems(db, d, [g.id]);
  M.create(other, M.id(), "tab", {
    parent: g.id,
    title: "Concurrent",
    url: "https://example.com/new"
  });
  M.merge(db, other);
  assert.equal(M.groupTabs(db)[0].title, "Recovered tabs");
  assert.equal(M.groupTabs(db)[0].tabs[0].title, "Concurrent");
});
test("restoring a snapshot copies hierarchy, locks, notes, and tab metadata to new IDs", () => {
  const {
    db,
    d,
    g,
    t
  } = fixture();
  M.update(db, d, g, {
    locked: true
  });
  M.update(db, d, t, {
    note: "note",
    pin: true
  });
  const source = structuredClone(db),
    newFolder = C.stateCopy(db, d, source, "Recovery", M);
  assert.equal(M.all(db, "tab").length, 2);
  const copy = M.all(db, "tab").find(x => x.id !== t.id);
  assert.equal(copy.note, "note");
  assert.equal(copy.pin, true);
  assert.equal(M.locked(db, copy), true);
  assert.ok(M.below(db, copy, newFolder));
  M.validate(db);
});
test("invalid snapshots fail before merging into a healthy library", () => {
  const {
      db,
      t
    } = fixture(),
    copy = structuredClone(db);
  copy.items[t.id].url = "javascript:foo";
  assert.throws(() => M.merge(db, copy));
  M.validate(db);
  copy.items[t.id].url = t.url;
  copy.items[t.id].stamps.bad = [1, M.id()];
  assert.throws(() => M.merge(db, copy));
});
test("AES-256-GCM round trip, random IVs, wrong key and altered ciphertext", async () => {
  const {
      db
    } = fixture(),
    key = C.newKey();
  C.checkKey(key);
  const p = await C.seal(db, key),
    q = await C.seal(db, key);
  assert.deepEqual(await C.unseal(p, key), db);
  assert.notEqual(p.iv, q.iv);
  assert.ok(!JSON.stringify(p).includes("example.org"));
  await assert.rejects(C.unseal(p, C.newKey()));
  const corrupt = {
    ...p,
    data: (p.data[0] === "A" ? "B" : "A") + p.data.slice(1)
  };
  await assert.rejects(C.unseal(corrupt, key));
});
test("QR generator produces a real square matrix with finder patterns", () => {
  const qr = new QRCode(-1, 1);
  qr.addData("https://script.google.com/macros/s/example/exec?share=" + "a".repeat(64));
  qr.make();
  assert.ok(qr.modules.length >= 21);
  assert.ok(qr.modules.every(r => r.length === qr.modules.length));
  assert.deepEqual(qr.modules[0].slice(0, 7), Array(7).fill(true));
});
test("Drive endpoint validation", () => {
  for (const s of ["http://script.google.com/macros/s/a/exec", "https://example.com/exec", "https://script.google.com/macros/s/a/dev", "https://script.google.com.bad.test/macros/s/a/exec"]) assert.throws(() => C.endpoint(s));
  assert.equal(C.endpoint("https://script.google.com/macros/s/Ab-123/exec"), "https://script.google.com/macros/s/Ab-123/exec");
});

test("a drop into tied positions re-spaces unlocked rows and leaves locked neighbors untouched", () => {
  const {db, d, g} = fixture();
  const left = M.create(db,d,"tab",{url:"https://left.test",parent:g.id,pos:1,locked:true});
  const same = M.create(db,d,"tab",{url:"https://same.test",parent:g.id,pos:1});
  const right = M.create(db,d,"tab",{url:"https://right.test",parent:g.id,pos:2,locked:true});
  const moving = M.create(db,d,"tab",{url:"https://moving.test",parent:g.id,pos:5});
  const lockedBefore = [structuredClone(left), structuredClone(right)];
  // Insert into their tie whether the locked row sorts before or after its peer.
  const original = M.children(db,g.id,"tab");
  const anchor = original.findLast(row => row.pos===1);
  const expected = original.filter(row => row !== moving).map(row => row.id);
  expected.splice(expected.indexOf(anchor.id),0,moving.id);
  M.move(db,d,[moving.id],g.id,anchor.id);
  assert.deepEqual(M.children(db,g.id,"tab").map(row=>row.id),expected);
  assert.deepEqual([left,right],lockedBefore);
  assert.equal(same.parent,g.id);
});

test("Undo catches a synced position change even when the remaining siblings stay in the same order", () => {
  const {db, d, g, t} = fixture();
  const peer = M.create(db,d,"tab",{url:"https://peer.test",parent:g.id,pos:4});
  const elsewhere = M.create(db,d,"group",{title:"Other"});
  const {receipt} = applyDrop(db,d,{action:"dropItems",ids:[t.id],parent:elsewhere.id});
  const remote = structuredClone(db);
  M.update(remote,M.id(),remote.items[peer.id],{pos:-100});
  M.merge(db,remote);
  assert.throws(() => undoDrop(db,d,receipt,receipt.token), /changed/);
  assert.equal(t.parent,elsewhere.id);
  assert.equal(peer.pos,-100);
});
