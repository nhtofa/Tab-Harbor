import * as M from "./model.js";
import { el, $, button, select, label, request, report, choices, applyTheme, captureCount } from "./view.js";
import { icon } from "./icons.js";
async function init() {
  const s = await request("state");
  applyTheme(s.prefs);
  const w = await chrome.windows.getCurrent();
  const area = $("#content"),
    mode = select(choices, "window"),
    target = select([["", "New or recent group"], ...M.all(s.db, "group").filter(x => !M.locked(s.db, x)).map(g => [g.id, g.title])], "");
  $("#open-library").onclick = async () => {
    try { await request("desk", {windowId: w.id}); window.close(); } catch (e) { report(e); }
  };
  area.append(label("Capture", mode), label("Destination", target));
  const keepOpen = el("input");
  keepOpen.type = "checkbox";
  keepOpen.checked = s.prefs.keepOpen;
  const keepLabel = el("label", undefined, "check");
  keepLabel.append(keepOpen, el("span", "Keep browser tabs open"));
  area.append(keepLabel, captureCount(mode, () => ({windowId: w.id})));
  const actions = el("div", undefined, "stack");
  const save = button("", async () => {
    if (save.disabled) return;
    save.disabled = true;
    try {
      await request("capture", {mode: mode.value, group: target.value, keepOpen: keepOpen.checked, windowId: w.id});
      window.close();
    } finally { save.disabled = false; }
  }, "primary");
  function caption() { save.replaceChildren(icon("save"), el("span", keepOpen.checked ? "Save a copy" : "Save and close tabs")); }
  keepOpen.onchange = caption;
  caption();
  actions.append(save);
  area.append(actions);
  const quick = M.all(s.db).filter(x => x.quick).sort(M.order);
  if (quick.length) {
    area.append(el("div", "Quick list", "section-label"));
    const list = el("div", undefined, "stack quick");
    for (const x of quick) list.append(button(x.title, async () => {
      if (x.kind === "tab") await request("restore", {
        ids: [x.id],
        keep: true,
        windowId: w.id
      });else await request("desk", {
        hash: (x.kind === "folder" ? "folder=" : "group=") + x.id
      });
      window.close();
    }));
    area.append(list);
  }
}
init().catch(report);
