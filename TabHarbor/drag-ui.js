import { below, locked } from "./model.js";
import { el, report, say } from "./view.js";

const INTERNAL = "application/x-tabharbor-items";
const noun = (count, kind) => count + " " + kind + (count === 1 ? "" : "s");

export function dropTarget(node, kind, id = "") {
  node.dataset.dropKind = kind;
  node.dataset.dropId = id;
  return node;
}

// The payload stays inside this library. A string delivered by another page
// cannot start a move or supply record IDs.
export function createDragController({getDB, getIds, manualOrder, pick, commit, finish}) {
  let active, touch, frame = 0, suppressClickUntil = 0;

  function handle(item) {
    const grip = el("button", undefined, "move-handle");
    grip.type = "button";
    grip.dataset.moveId = item.id;
    grip.setAttribute("aria-label", "Move " + item.kind + " " + item.title);
    grip.disabled = locked(getDB(), item);
    grip.draggable = !grip.disabled;
    grip.title = grip.disabled ? "Unlock to move" : "Drag to move, or click to choose a destination";
    const dots = el("span", undefined, "grip-dots");
    dots.setAttribute("aria-hidden", "true");
    grip.append(dots);
    grip.onclick = e => {
      if (e.detail && performance.now() < suppressClickUntil) return;
      pick(getIds(item));
    };
    grip.addEventListener("dragstart", e => {
      if (touch || !begin(item, grip, false)) {
        e.preventDefault();
        return;
      }
      e.stopPropagation();
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData(INTERNAL, "move");
      e.dataTransfer.setDragImage(active.ghost, 12, 16);
    });
    grip.addEventListener("dragend", () => { if (active && !active.pointer) cancel(); });
    grip.addEventListener("pointerdown", e => {
      if (e.pointerType === "mouse" || !e.isPrimary || e.button !== 0) return;
      touch = {id: e.pointerId, x: e.clientX, y: e.clientY, item, grip};
      grip.setPointerCapture(e.pointerId);
    });
    return grip;
  }

  function begin(item, grip, pointer) {
    if (active) cancel();
    const db = getDB();
    const ids = getIds(item);
    if (!ids.length || ids.some(id => !db.items[id] || db.items[id].deleted || locked(db, db.items[id]))) {
      say("Unlock the selected items before moving them.");
      return false;
    }
    const label = ids.length === 1 ? item.title : noun(ids.length, item.kind);
    const ghost = el("div", label, "drag-ghost");
    const banner = el("div", undefined, "drag-status");
    const subject = el("b", label);
    const message = el("span");
    message.setAttribute("role", "status");
    banner.append(subject, message);
    document.body.append(ghost, banner);
    document.body.dataset.dragging = item.kind;
    const idSet = new Set(ids);
    const sources = [...document.querySelectorAll("[data-drop-id]")].filter(node => idSet.has(node.dataset.dropId));
    for (const node of sources) node.dataset.dragSource = "true";
    active = {ids, idSet, kind: item.kind, label, pointer, ghost, banner, message, sources, grip};
    indicate(null);
    return true;
  }

  function hint() {
    if (active.kind === "tab") return "Drop between links, on a group, or on a folder";
    if (active.kind === "folder") return "Drop on a folder to nest, or at a folder card’s edge to reorder";
    return manualOrder() ? "Drop above or below a group, or onto a folder" : "Drop onto a folder. Use Manual order to reorder groups.";
  }

  function destination(node, x, y) {
    const db = getDB(), {ids, idSet, kind} = active;
    for (let target = node?.closest?.("[data-drop-kind]"); target; target = target.parentElement?.closest("[data-drop-kind]")) {
      const type = target.dataset.dropKind, id = target.dataset.dropId;
      const item = db.items[id];
      if (type === "tab" && kind !== "tab") continue;
      if (type === "group" && kind === "folder") continue;
      if (type === "new-group" && kind !== "tab") continue;
      if (id && (!item || item.deleted)) return {reason: "This destination is no longer available"};
      if (idSet.has(id)) return {reason: "Choose a destination outside the selection"};
      if (type === "quick") return {target, position: "inside", action: "quick", params: {ids}, text: "Add to Quick list"};

      let parent, position = "inside", action = "dropItems";
      if (type === "tab" || (type === "group" && kind === "group")) {
        if (kind === "group" && !manualOrder()) return {reason: "Choose Manual order to reorder groups"};
        const box = target.getBoundingClientRect();
        position = y < box.top + box.height / 2 ? "before" : "after";
        parent = item.parent;
      } else if (type === "folder" && kind === "folder") {
        const box = target.getBoundingClientRect(), part = (x - box.left) / box.width;
        position = part < 0.22 ? "before" : part > 0.78 ? "after" : "inside";
        parent = position === "inside" ? id : item.parent;
      } else {
        parent = id || "";
      }
      if (kind === "tab" && position === "inside" && type !== "group") action = "dropNewGroup";
      const container = db.items[parent];
      if (parent && (!container || container.deleted || locked(db, container))) return {reason: "Choose an unlocked destination"};
      if (kind === "folder" && ids.some(key => below(db, container, key))) return {reason: "A folder cannot go inside itself"};
      const params = {ids, parent};
      if (position !== "inside") params[position] = id;
      const place = container?.title || "Library root";
      const text = position !== "inside" ? "Place " + position + " “" + item.title + "”" :
        action === "dropNewGroup" ? "Create a group in " + place : "Move to " + place;
      return {target, position, action, params, place, text};
    }
    return null;
  }

  function indicate(next) {
    const prev = active.over;
    if (prev?.target && prev.target !== next?.target) delete prev.target.dataset.dropPosition;
    if (next?.target) next.target.dataset.dropPosition = next.position;
    active.over = next;
    const text = next?.text || next?.reason || hint();
    if (active.message.textContent !== text) active.message.textContent = text;
  }
  function track(node, x, y) {
    if (!active) return;
    active.point = {x,y};
    indicate(destination(node, x, y));
    if (!frame) frame = requestAnimationFrame(scroll);
  }
  function scroll() {
    frame = 0;
    if (!active?.point) return;
    const {x,y} = active.point;
    const node = document.elementFromPoint(x, y);
    if (!node) return;
    const surface = node.closest("#sidebar") || document.scrollingElement;
    const bounds = surface === document.scrollingElement ? {top: 0, bottom: innerHeight} : surface.getBoundingClientRect();
    const edge = Math.min(72, (bounds.bottom - bounds.top) / 4);
    const distance = y < bounds.top + edge ? y - bounds.top - edge : y > bounds.bottom - edge ? y - bounds.bottom + edge : 0;
    const speed = Math.sign(distance) * Math.ceil(Math.min(1, Math.abs(distance) / edge) * 16);
    if (!speed) return;
    const old = surface.scrollTop;
    surface.scrollTop += speed;
    if (surface.scrollTop !== old) {
      indicate(destination(document.elementFromPoint(x, y), x, y));
      frame = requestAnimationFrame(scroll);
    }
  }

  function cancel() {
    const previousTouch = touch;
    touch = undefined;
    if (previousTouch?.grip.hasPointerCapture(previousTouch.id)) previousTouch.grip.releasePointerCapture(previousTouch.id);
    if (!active) return;
    if (active.pointer) suppressClickUntil = performance.now() + 350;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    if (active.over?.target) delete active.over.target.dataset.dropPosition;
    for (const node of active.sources) delete node.dataset.dragSource;
    active.ghost.remove();
    active.banner.remove();
    delete document.body.dataset.dragging;
    active = undefined;
    finish?.();
  }
  function release(node, x, y) {
    const next = destination(node, x, y);
    suppressClickUntil = performance.now() + 350;
    cancel();
    if (next?.action) Promise.resolve(commit(next)).catch(report);
  }

  document.addEventListener("dragover", e => {
    if (!active || active.pointer) return;
    e.preventDefault();
    track(e.target, e.clientX, e.clientY);
    e.dataTransfer.dropEffect = active.over?.action ? "move" : "none";
  });
  document.addEventListener("drop", e => {
    if (!active || active.pointer) return;
    e.preventDefault();
    release(e.target, e.clientX, e.clientY);
  });
  document.addEventListener("dragleave", e => {
    if (active && !active.pointer && !e.relatedTarget && (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight)) {
      active.point = null;
      indicate(null);
    }
  });
  document.addEventListener("pointermove", e => {
    if (touch?.id !== e.pointerId) return;
    if (!active && Math.hypot(e.clientX - touch.x, e.clientY - touch.y) < 7) return;
    if (!active && !begin(touch.item, touch.grip, true)) { touch = undefined; return; }
    e.preventDefault();
    track(document.elementFromPoint(e.clientX, e.clientY), e.clientX, e.clientY);
  }, {passive: false});
  document.addEventListener("pointerup", e => {
    if (touch?.id !== e.pointerId) return;
    if (active?.pointer) release(document.elementFromPoint(e.clientX, e.clientY), e.clientX, e.clientY);
    touch = undefined;
  });
  document.addEventListener("pointercancel", e => { if (touch?.id === e.pointerId) cancel(); });
  document.addEventListener("lostpointercapture", e => { if (touch?.id === e.pointerId) cancel(); });
  document.addEventListener("keydown", e => {
    if (active && e.key === "Escape") {
      if (active.pointer) e.preventDefault();
      e.stopImmediatePropagation();
      cancel();
    }
  }, true);
  return {handle, cancel, get active() { return !!active; }};
}
