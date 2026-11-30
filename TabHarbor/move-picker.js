import * as M from "./model.js";
import {button, el, input, label, select} from "./view.js";
import {icon} from "./icons.js";

function locationName(db, id) {
  const parts = ["Library"];
  const seen = new Set();
  const branch = [];
  let item = db.items[id];
  while (item && !item.deleted && !seen.has(item.id)) {
    seen.add(item.id);
    branch.push(item.title || "Untitled");
    item = db.items[item.parent];
  }
  return parts.concat(branch.reverse()).join(" / ");
}

// Keep the input focused while navigating suggestions. Enter chooses a result.
// A separate confirmation button commits the move.
function searchableList({id, listId, caption, choices, onPick, close}) {
  const root = el("div", undefined, "move-search-panel");
  const field = input("", "search");
  const list = el("div", undefined, "move-options");
  const count = el("small", undefined, "move-result-count");
  const more = button("Show more", () => {
    const firstNew = limit;
    limit += 24;
    draw();
    highlight(firstNew, true);
    field.focus({preventScroll: true});
  }, "text-control");
  const fieldLabel = el("label", caption, "move-field-title");
  field.id = id;
  fieldLabel.htmlFor = id;
  field.placeholder = caption;
  field.autocomplete = "off";
  field.setAttribute("role", "combobox");
  field.setAttribute("aria-controls", listId);
  field.setAttribute("aria-expanded", "true");
  field.setAttribute("aria-autocomplete", "list");
  list.id = listId;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", caption);
  count.setAttribute("role", "status");
  const entry = el("div", undefined, "move-search-entry");
  entry.append(icon("search"), field);
  const footer = el("div", undefined, "move-search-footer");
  footer.append(count, more);
  root.append(fieldLabel, entry, list, footer);
  let visible = [], active = 0, limit = 24;

  function highlight(index, scroll = false) {
    if (!visible.length) {
      field.removeAttribute("aria-activedescendant");
      return;
    }
    active = Math.min(Math.max(index, 0), visible.length - 1);
    for (const [i, row] of Array.from(list.children).entries()) {
      row.setAttribute("aria-selected", String(i === active));
    }
    const row = list.children[active];
    field.setAttribute("aria-activedescendant", row.id);
    if (scroll) row.scrollIntoView({block: "nearest"});
  }

  function draw() {
    const words = field.value.trim().toLocaleLowerCase().split(/\s+/);
    const matches = choices.filter(choice => words.every(word => choice.search.includes(word)));
    visible = matches.slice(0, limit);
    list.replaceChildren();
    for (const [index, choice] of visible.entries()) {
      const row = button("", () => onPick(choice), "move-option");
      row.id = listId + "-" + index;
      row.dataset.destinationId = choice.id;
      row.tabIndex = -1;
      row.setAttribute("role", "option");
      const name = el("span", undefined, "move-option-copy");
      name.append(el("b", choice.title), el("small", choice.detail));
      row.append(icon(choice.icon), name);
      if (choice.current) row.append(el("small", "Current", "move-current"));
      list.append(row);
    }
    if (!visible.length) list.append(el("p", "No matches. Try another name or path.", "move-no-matches"));
    more.hidden = visible.length === matches.length;
    count.textContent = more.hidden
      ? matches.length + (matches.length === 1 ? " result" : " results")
      : "Showing " + visible.length + " of " + matches.length;
    highlight(0);
  }
  field.oninput = () => { limit = 24; draw(); };
  field.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (visible.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault();
      if (event.key === "ArrowDown" && active === visible.length - 1 && !more.hidden) {
        more.click();
      } else {
        highlight(active + (event.key === "ArrowDown" ? 1 : -1), true);
      }
    } else if (visible.length && event.key === "Enter") {
      event.preventDefault();
      onPick(visible[active]);
    }
  };
  draw();
  return {root, field};
}

function entry(id, title, path, detail, iconName, current = false) {
  return {id, title, path, detail, icon: iconName, current,
    search: [title, path, detail].join(" ").toLocaleLowerCase()};
}

export function openMovePicker({db, ids, modal, close, onMove}) {
  const moving = [...new Set(ids)].map(id => db.items[id]);
  if (!moving.length || moving.some(item => !item || item.deleted)) throw Error("The selection has changed. Select the items again.");
  const kind = moving[0].kind;
  if (moving.some(item => item.kind !== kind)) throw Error("Choose one type of item at a time.");
  if (moving.some(item => M.locked(db, item))) throw Error("Unlock the selected items before moving them.");
  const movedIds = moving.map(item => item.id);
  const movingSet = new Set(movedIds);
  const origins = new Set(moving.map(item => item.parent));
  const parent = moving[0].parent;
  const count = moving.length;
  const title = "Move " + (count === 1 ? kind : count + " " + kind + "s");
  const origin = origins.size === 1
    ? (!parent || (db.items[parent] && !db.items[parent].deleted) ? locationName(db, parent) : "Recovered items")
    : origins.size + " locations";
  const root = el("div", undefined, "move-picker");
  const from = el("div", undefined, "move-source");
  if (count === 1) from.append(el("b", moving[0].title || "Untitled"));
  from.append(el("small", "From " + origin));
  root.append(from);
  const to = el("div"), placement = el("div", undefined, "move-placement");
  root.append(to, placement);
  const choices = [];
  for (const x of M.all(db)) {
    if (x.kind === "tab" || (x.kind === "group" && kind !== "tab") || M.locked(db, x)) continue;
    if (kind === "folder" && moving.some(item => M.below(db, x, item.id))) continue;
    const path = locationName(db, x.id);
    const detail = x.kind === "group" ? "Group · " + locationName(db, x.parent)
      : (kind === "tab" ? "New group in " : "Folder · ") + (kind === "tab" ? path : locationName(db, x.parent));
    choices.push(entry(x.id, x.title || "Untitled", path, detail, x.kind, origins.has(x.id)));
  }
  choices.sort((a,b) => Number(b.icon === "group") - Number(a.icon === "group") || a.path.localeCompare(b.path));
  const library = entry("", "Library root", "Library", kind === "tab" ? "Create a group at the top level" : "Top level", "library", origins.has(""));
  if (kind === "tab") choices.push(library); else choices.unshift(library);
  let chosen = null, siblings = [], reference = null, position = "end", busy = false;
  const groupName = input("New group");
  groupName.id = "move-group-name";

  const confirm = button("Move here", async () => {
    if (busy || confirm.disabled) return;
    busy = true;
    confirm.disabled = true;
    const target = chosen;
    const params = {ids: movedIds, parent: target.id};
    const create = newGroup();
    if (create) params.title = groupName.value.trim();
    else if (position === "start" && siblings.length) params.before = siblings[0].id;
    else if (position === "before" || position === "after") params[position] = reference.id;
    try {
      await onMove(create ? "dropNewGroup" : "dropItems", params, create ? params.title : target.path);
      if (root.isConnected) close();
    } finally {
      busy = false;
      updateConfirm();
    }
  }, "primary");
  confirm.id = "move-confirm";
  function newGroup() { return kind === "tab" && chosen && chosen.icon !== "group"; }
  function updateConfirm() {
    confirm.disabled = busy || !chosen || (newGroup() && !groupName.value.trim()) ||
      ((position === "before" || position === "after") && !reference);
    confirm.textContent = newGroup() ? "Create group and move" : "Move here";
  }
  groupName.oninput = updateConfirm;
  groupName.onkeydown = event => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      confirm.focus();
    }
  };

  function showDestinations() {
    chosen = null;
    reference = null;
    position = "end";
    placement.replaceChildren();
    to.replaceChildren(destinations.root);
    updateConfirm();
    destinations.field.focus();
  }
  function summary(labelText, name, change) {
    const box = el("div", undefined, "move-picked");
    const text = el("span", undefined, "move-picked-copy");
    text.append(el("small", labelText), el("b", name));
    box.append(text, button("Change", change, "text-control", "Change " + labelText.toLowerCase()));
    return box;
  }
  function choose(target) {
    chosen = target;
    reference = null;
    position = "end";
    to.replaceChildren(summary("Destination", target.path, showDestinations));
    placement.replaceChildren();
    if (newGroup()) {
      placement.append(label("New group name", groupName));
      groupName.focus();
      groupName.select();
    } else {
      siblings = M.children(db, target.id, kind).filter(x => !movingSet.has(x.id));
      if (siblings.length) {
        const pos = select([["end","Last"],["start","First"],["before","Before an item"],["after","After an item"]], position);
        pos.id = "move-position";
        const anchor = el("div");
        placement.append(label("Position in manual order", pos), anchor);
        const showAnchors = () => {
          const lookup = searchableList({id:"move-anchor-search", listId:"move-anchors",
            caption:"Find a " + kind, close,
            choices:siblings.map((x,i) => entry(x.id, x.title || "Untitled", target.path,
              "Position " + (i+1) + (x.url ? " · " + x.url : ""), kind === "tab" ? "link" : kind)),
            onPick(item) {
              reference = item;
              anchor.replaceChildren(summary("Reference item", item.title, () => {
                reference = null;
                updateConfirm();
                showAnchors();
              }));
              updateConfirm();
              confirm.focus();
            }});
          anchor.replaceChildren(lookup.root);
          lookup.field.focus();
        };
        pos.onchange = () => {
          position = pos.value;
          reference = null;
          anchor.replaceChildren();
          if (position === "before" || position === "after") showAnchors();
          updateConfirm();
        };
        pos.focus();
      }
    }
    updateConfirm();
    if (!newGroup() && !siblings.length) confirm.focus();
  }
  const destinations = searchableList({id:"move-search", listId:"move-destinations",
    caption:"Find a destination", choices, onPick:choose, close});
  to.append(destinations.root);
  updateConfirm();
  modal(title, [root], [confirm]);
  root.closest("dialog").dataset.kind = "move";
  destinations.field.focus();
}
