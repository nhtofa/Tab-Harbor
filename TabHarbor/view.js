import QRCode from "./vendor/index.js";
export const el = (tag, text, cls) => {
  const n = document.createElement(tag);
  if (text !== undefined) n.textContent = text;
  if (cls) n.className = cls;
  return n;
};
export const $ = s => document.querySelector(s);
export async function request(op, params = {}) {
  const result = await chrome.runtime.sendMessage({
    op,
    ...params
  });
  if (!result?.ok) throw Error(result?.error || "Tab Harbor could not reach its background worker.");
  return result.value;
}
export function button(text, fn, cls = "", label = "") {
  const b = el("button", text, cls);
  b.type = "button";
  b.addEventListener("click", e => Promise.resolve().then(() => fn(e)).catch(report));
  if (label) {
    b.title = label;
    b.setAttribute("aria-label", label);
  }
  return b;
}
let timer;
export function say(msg, action) {
  const t = $("#toast");
  if (!t) return;
  t.hidden = false;
  t.textContent = msg;
  if (action) {
    const undo = button(action.label, async () => {
      if (undo.disabled) return;
      undo.disabled = true;
      await action.run();
    }, "toast-action");
    t.append(undo);
  }
  clearTimeout(timer);
  timer = setTimeout(() => t.hidden = true, action ? 16000 : 6500);
}
export function report(e) {
  say(e.message || String(e));
  const d = $("dialog[open]");
  if (d) {
    let p = d.querySelector(".dialog-error");
    if (!p) {
      p = el("p", undefined, "error dialog-error");
      p.setAttribute("role", "alert");
      d.append(p);
    }
    p.textContent = e.message || String(e);
  }
}
export function select(choices, value) {
  const n = el("select");
  for (const [v, label] of choices) {
    const o = el("option", label);
    o.value = v;
    n.append(o);
  }
  n.value = value ?? choices[0]?.[0] ?? "";
  return n;
}
export function label(text, control, hint) {
  const l = el("label", undefined, "field");
  l.append(el("span", text), control);
  if (hint) l.append(el("small", hint, "hint"));
  return l;
}
export function input(value = "", type = "text") {
  const n = el("input");
  n.type = type;
  n.value = value;
  return n;
}
export function captureCount(mode, getSource) {
  const wrap = el("div", undefined, "capture-count");
  const status = el("span", "Checking eligible tabs…");
  status.setAttribute("role", "status");
  let latest = 0;
  async function refreshCount() {
    const current = ++latest;
    try {
      const source = await getSource();
      const {eligible, duplicates} = await request("previewCapture", {...source, mode: mode.value});
      if (current !== latest) return;
      status.textContent = (eligible === 1 ? "1 eligible tab" : eligible + " eligible tabs") +
        (duplicates ? " · " + duplicates + (duplicates === 1 ? " duplicate skipped" : " duplicates skipped") : "");
    } catch {
      if (current === latest) status.textContent = "Tab count unavailable";
    }
  }
  wrap.append(status, button("Refresh count", refreshCount, "text-control"));
  mode.addEventListener("change", refreshCount);
  refreshCount();
  return wrap;
}
export function qrMatrix(url) {
  const qr = new QRCode(-1, 1);
  qr.addData(url);
  qr.make();
  return qr.modules.map(row => row.map(v => v ? "1" : "0").join("")).join("\n");
}
export function qrImage(url) {
  const rows = qrMatrix(url).split("\n"),
    n = rows.length,
    c = el("canvas", undefined, "qr");
  c.width = c.height = (n + 8) * 5;
  c.setAttribute("aria-label", "QR code for the shared page");
  const ctx = c.getContext("2d");
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = "black";
  rows.forEach((row, y) => [...row].forEach((b, x) => {
    if (b === "1") ctx.fillRect((x + 4) * 5, (y + 4) * 5, 5, 5);
  }));
  return c;
}
export function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], {
      type
    })),
    a = el("a");
  a.download = name;
  a.href = url;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function applyTheme(prefs) {
  document.documentElement.dataset.density = prefs.density || "comfortable";
  document.documentElement.dataset.theme = prefs.theme === "auto" ? matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light" : prefs.theme;
}
export const choices = [["window", "This window"], ["current", "Current tab"], ["selected", "Highlighted tabs"], ["others", "All except current tab"], ["left", "Tabs to the left"], ["right", "Tabs to the right"], ["all", "All windows"]];
