import { $, el, button, input } from "./view.js";
import { icon } from "./icons.js";

export function initDrawer() {
  const sidebar = $("#sidebar"), sheet = $("#drawer"), opener = $("#drawer-open");
  const slot = sidebar.parentElement, small = matchMedia("(max-width: 740px)");
  opener.append(icon("menu"));
  $("#drawer-close").append(icon("close"));
  opener.onclick = () => {
    sheet.append(sidebar);
    sheet.showModal();
    opener.setAttribute("aria-expanded", "true");
    $("#drawer-close").focus();
  };
  const close = () => { if (sheet.open) sheet.close(); };
  $("#drawer-close").onclick = close;
  sheet.addEventListener("click", e => { if (e.target === sheet) close(); });
  sheet.addEventListener("close", () => {
    slot.prepend(sidebar);
    opener.setAttribute("aria-expanded", "false");
    if (small.matches && !$("#dialog").open) opener.focus();
  });
  small.addEventListener("change", () => { if (!small.matches) close(); });
  return close;
}

export function showSwitcher(entries, go, show, close) {
  const field = input("", "search"), list = el("div", undefined, "jump-list");
  const total = el("small", undefined, "jump-count");
  total.setAttribute("role", "status");
  list.id = "jump-results";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Destinations");
  field.id = "jump-search";
  field.placeholder = "Find a folder, group or view";
  field.setAttribute("aria-label", field.placeholder);
  field.setAttribute("role", "combobox");
  field.setAttribute("aria-autocomplete", "list");
  field.setAttribute("aria-expanded", "true");
  field.setAttribute("aria-controls", list.id);
  const wrap = el("div", undefined, "switch-search");
  wrap.append(icon("search"), field);
  let active = 0, results = [];
  function choose(index) {
    if (!results[index]) return;
    close();
    go(results[index].route);
  }
  function highlight(index, scroll = false) {
    active = index;
    results.forEach((_, i) => list.children[i].setAttribute("aria-selected", String(i === active)));
    if (results.length) {
      field.setAttribute("aria-activedescendant", "jump-option-" + active);
      if (scroll) list.children[active]?.scrollIntoView({block:"nearest"});
    } else field.removeAttribute("aria-activedescendant");
  }
  function draw() {
    const q = field.value.trim().toLowerCase();
    const words = q.split(/\s+/);
    const matches = entries.filter(e => words.every(w => (e.name + " " + e.detail).toLowerCase().includes(w)));
    if (q) matches.sort((a,b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)));
    results = matches.slice(0, 24);
    list.replaceChildren();
    results.forEach((entry, i) => {
      const row = button("", () => choose(i), "jump-option");
      row.id = "jump-option-" + i;
      row.tabIndex = -1;
      row.setAttribute("role", "option");
      const words = el("span", undefined, "jump-text");
      words.append(el("b", entry.name), el("small", entry.detail));
      row.append(icon(entry.icon), words);
      list.append(row);
    });
    if (!results.length) list.append(el("p", "No matching destinations.", "no-jumps"));
    total.textContent = matches.length > results.length ? "First 24 of " + matches.length + " destinations" : matches.length + (matches.length === 1 ? " destination" : " destinations");
    highlight(0);
  }
  field.oninput = draw;
  field.onkeydown = e => {
    if (e.key === "Escape" && !e.isComposing) {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (!results.length) return;
    if (["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      highlight((active + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length, true);
    } else if (e.key === "Enter" && !e.isComposing) {
      e.preventDefault();
      choose(active);
    }
  };
  draw();
  show("Jump to", [wrap, list, total]);
  $("#dialog").dataset.kind = "switcher";
  field.focus();
}
