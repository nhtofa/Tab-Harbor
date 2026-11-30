const paths = {
  "file-import": "M6 3h8l4 4v5 M14 3v5h5 M6 3v18h6 M13 17h8m-3-3 3 3-3 3",
  library: "M3 5h4v14H3z M10 5h4v14h-4z M16 6l3-1 4 13-3 1z",
  quick: "m13 2-9 12h7l-1 8 10-13h-7z",
  star: "m12 3 2.7 5.7 6.3.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.3-.9z",
  task: "M20 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h10 M8 11l4 4 9-10",
  duplicates: "M9 9h11v11H9z M15 6V3H3v12h3",
  trash: "M3 6h18 M9 6V3h6v3 M6 6l1 15h10l1-15 M10 10v7 M14 10v7",
  folder: "M3 7V5a1 1 0 0 1 1-1h5l2.5 3H20a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  group: "M7 7V4h13a1 1 0 0 1 1 1v10h-3 M3 8h13a1 1 0 0 1 1 1v11H3z M3 12h14",
  drive: "m9 3-7 12 3 5 7-12z M9 3h6l7 12h-6z M9 15h13l-3 5H6z",
  transfer: "M4 7h15m-4-4 4 4-4 4 M20 17H5m4-4-4 4 4 4",
  settings: "M3 7h4m6 0h8 M3 17h10m6 0h2 M7 7a3 3 0 1 0 6 0 3 3 0 1 0-6 0 M13 17a3 3 0 1 0 6 0 3 3 0 1 0-6 0",
  save: "M12 3v11m-4-4 4 4 4-4 M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0 M15 15l6 6",
  menu: "M3 6h18 M3 12h18 M3 18h18",
  down: "m6 9 6 6 6-6",
  right: "m9 5 7 7-7 7",
  restore: "M6 8h9a5 5 0 1 1 0 10h-3 M10 3 5 8l5 5",
  more: "M5 12h.1 M12 12h.1 M19 12h.1",
  plus: "M12 5v14 M5 12h14",
  close: "m6 6 12 12 M18 6 6 18",
  jump: "M3 7h9a5 5 0 0 1 5 5v5m-5-4 5 5 5-5",
  check: "m4 12 5 5L20 6",
  link: "m10 13 4-4 M8 16l-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 4 0 M13 7l1-1a3 3 0 0 1 5 4l-4 4a3 3 0 0 1-4 0"
};

export function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "ui-icon");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", name === "more" ? "3.4" : "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", paths[name] || paths.group);
  svg.append(path);
  return svg;
}
