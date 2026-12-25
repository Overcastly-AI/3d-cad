/** The pieces the mock-ups are assembled from. */
const own = (d) => (size) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true">${d}</svg>`;
/** Icons the design package does not have yet, on its grid and stroke. */
const NEW = {
  Part: own('<path d="M12 3 L20 7.5 V16.5 L12 21 L4 16.5 V7.5 Z M4 7.5 L12 12 L20 7.5 M12 12 V21"/>'),
  Assembly: own('<path d="M8 3 L13 5.7 V11.3 L8 14 L3 11.3 V5.7 Z M3 5.7 L8 8.5 L13 5.7 M8 8.5 V14 M16.5 11.5 L21 14 V18.5 L16.5 21 L12 18.5 V14 Z M12 14 L16.5 16.4 L21 14 M16.5 16.4 V21"/>'),
  Search: own('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15 L20 20"/>'),
  Filter: own('<path d="M4 6 H20 M7.5 12 H16.5 M10.5 18 H13.5"/>'),
  Right: own('<path d="M9 6 L15 12 L9 18"/>'),
  List: own('<path d="M4 5 H20 V19 H4 Z M4 9.5 H20 M9 9.5 V19 M4 14.2 H20"/>'),
  Export: own('<path d="M12 15 V4 M8 8 L12 4 L16 8 M5 13 V20 H19 V13"/>'),
  Shared: own('<path d="M6 5 V12 H18 M6 12 V19 H18"/><circle cx="6" cy="4.5" r="1.6"/><path d="M15 9 L18 12 L15 15 M15 16 L18 19 L15 22"/>'),
};

export function kit(glyph) {
  const ic = (name, size = 16) =>
    name === "Folder"
      ? glyph("DividerTab", size)
      : (NEW[name]?.(size) ?? glyph(name, size));
  const esc = (s) => s.replace(/</g, "&lt;").replace(/>/g, "&gt;");

  const tool = (icon, label, { text = false, off = false } = {}) =>
    `<button class="tool" aria-label="${label}"${off ? ' aria-disabled="true"' : ""}>${ic(icon)}${text ? `<span>${label}</span>` : ""}</button>`;
  const tools = (name, more, items) =>
    `<div class="grp" role="group" aria-label="${name}"><div class="eb">${name}${more ? ic("CaretDown", 10) : ""}</div><div class="tools">${items.join("")}</div></div>`;
  const find = `<button class="find" aria-label="Search commands">${ic("Search", 14)}<span>Search commands</span><kbd>/</kbd></button>`;
  const t = { text: true };
  const history = tools("History", false, [
    tool("Undo", "Undo"),
    tool("Redo", "Redo", { off: true }),
  ]);

  const partBand = ({ building = "", labels = true } = {}) => {
    const t = { text: labels };
    return `<div class="band">${[
      history,
      tools("Create", true, [
        tool("sketch", "Sketch", t),
        tool("extrude", "Extrude", t),
        tool("revolve", "Revolve"),
        tool("sweep", "Sweep"),
        tool("loft", "Loft"),
        tool("datum", "Plane"),
        tool("import_step", "Import STEP", { off: true }),
      ]),
      tools("Modify", true, [
        tool("hole", "Hole", t),
        tool("fillet", "Fillet", t),
        tool("chamfer", "Chamfer"),
        tool("shell", "Shell"),
        tool("draft", "Draft"),
        tool("pattern", "Pattern"),
        tool("mirror", "Mirror"),
        tool("parameters", "Parameters"),
      ]),
      tools("Sheet metal", true, [
        tool("sheet_metal_base_flange", "Base flange"),
        tool("sheet_metal_edge_flange", "Edge flange", { off: true }),
        tool("flat_pattern", "Flat pattern", { off: true }),
      ]),
      tools("Inspect", true, [
        tool("measure", "Measure"),
        tool("section", "Section view"),
        tool("cut_list", "Cut list"),
      ]),
      building,
      find,
    ].join("")}</div>`;
  };

  const sketchBand = () =>
    `<div class="band">${[
      history,
      tools("Draw", true, [
        tool("Line", "Line", t),
        tool("Rect", "Rectangle", t),
        tool("Circle", "Circle", t),
        tool("Arc", "Arc"),
        tool("Spline", "Spline"),
        tool("Point", "Point"),
        tool("Project", "Project"),
      ]),
      tools("Modify", true, [
        tool("Trim", "Trim"),
        tool("Extend", "Extend"),
        tool("Offset", "Offset"),
        tool("Mirror", "Mirror"),
        tool("Fillet", "Fillet"),
        tool("Chamfer", "Chamfer"),
      ]),
      tools("Constrain", true, [
        tool("Distance", "Dimension", t),
        tool("Parallel", "Parallel"),
        tool("Perpendicular", "Perpendicular"),
        tool("Equal", "Equal"),
        tool("Construction", "Construction"),
      ]),
      tools("Finish", false, [tool("Check", "Finish sketch", t)]),
      find,
    ].join("")}</div>`;

  const drawingBand = () =>
    `<div class="band">${[
      history,
      tools("Views", false, [
        tool("DrawingSheet", "Standard views", { ...t, off: true }),
        tool("Section", "Section view", t),
        tool("Redo", "Update from the part", t),
      ]),
      tools("Annotate", false, [
        tool("Distance", "Dimension", t),
        tool("Note", "Note", t),
        tool("List", "Parts list", t),
      ]),
      find,
    ].join("")}</div>`;

  const assemblyBand = () =>
    `<div class="band">${[
      history,
      tools("Component", false, [
        tool("Add", "Add part", t),
        tool("Fastener", "Fastener", t),
        tool("Move", "Move", { off: true }),
        tool("Duplicate", "Copy", { off: true }),
        tool("LinearPattern", "Pattern"),
        tool("Mirror", "Mirror"),
      ]),
      tools("Joint", true, [tool("Joint", "Joint", t)]),
      tools("Inspect", false, [
        tool("measure", "Check interference"),
        tool("List", "Parts list", t),
        tool("cut_list", "Cut list"),
      ]),
      tools("Document", false, [tool("DrawingSheet", "Drawing", t)]),
      find,
    ].join("")}</div>`;

  /** The eye shows on hover and focus, and stays while the item is hidden. */
  const ends = (name, { pin, hov, off, hidden, eye = true }) =>
    [
      pin ? `<span class="pin">${ic("Pin", 14)}</span>` : "",
      hidden
        ? `<button aria-label="Show ${esc(name)}">${ic("EyeOff")}</button>`
        : hov && eye && !off
          ? `<button aria-label="Hide ${esc(name)}">${ic("Eye")}</button>`
          : "",
      hov ? `<button aria-label="Menu for ${esc(name)}">${ic("More")}</button>` : "",
    ].join("");
  const row = (icon, name, o = {}) => {
    const level = o.level ?? 1;
    const cls = ["row"];
    for (const c of ["sub", "sel", "hov", "bad", "off", "hidden"]) if (o[c]) cls.push(c);
    if (o.group) cls.push("group");
    const kids = o.open !== undefined;
    const said = [
      name,
      o.times ? `${o.times} of them` : "",
      o.count ? `${o.count}` : "",
      o.pin ? "grounded" : "",
      o.hidden ? "hidden" : "",
      o.bad ? "failed" : "",
    ];
    return `<div class="${cls.join(" ")}" role="treeitem" aria-level="${level}"${kids ? ` aria-expanded="${o.open}"` : ""}${o.sel ? ' aria-selected="true"' : ""} tabindex="${o.sel ? 0 : -1}" aria-label="${esc(said.filter(Boolean).join(", "))}" style="padding-left:${(level - 1) * 14}px">
<span class="tw">${kids ? ic(o.open ? "CaretDown" : "Right", 12) : ""}</span>${icon ? `<span class="ic">${ic(icon)}</span>` : ""}<span class="nm">${esc(name)}</span>${o.times ? `<span class="ct">×${o.times}</span>` : ""}${o.count ? `<span class="ct">${o.count}</span>` : ""}<span class="end">${o.end ?? ends(name, o)}</span></div>${o.after ?? ""}`;
  };
  const group = (name, o = {}) =>
    row(null, name, { open: true, ...o, group: true });

  const tree = (name, rows, issue = "") =>
    `<section class="panel left" aria-label="Browser">
<div class="search">${ic("Search", 14)}<span class="ph">Find in ${name}</span><button aria-label="Filter">${ic("Filter", 14)}</button><button aria-label="New folder">${ic("Folder", 14)}</button></div>${issue}
<div class="tree" role="tree" aria-label="${name}" data-scrolls>${rows.join("\n")}</div></section>`;

  const kv = (key, v, u = "") =>
    `<div class="kv"><span class="k">${key}</span><span class="v">${v}</span>${u ? `<span class="u">${u}</span>` : ""}</div>`;
  const panel = (kind, name, parts, foot = "") =>
    `<aside class="panel right" aria-label="Properties"><div class="head"><div class="eb">${kind}</div><h2>${name}</h2></div>${parts.join("")}${foot}</aside>`;
  const material = (name, note, ball = "") =>
    `<button class="mat" aria-label="Material: ${name}. Change"><span class="ball ${ball}"></span><span><span style="display:block;font-weight:500">${name}</span><span class="dim">${note}</span></span><span class="chev">${ic("CaretDown", 14)}</span></button>`;
  const mass = (v, u) =>
    `<div class="mass"><span class="k">Mass</span><span class="v">${v}</span><span class="dim">${u}</span></div>`;
  const fold = (name) =>
    `<button class="fold" aria-expanded="false">${ic("Right", 12)}${name}</button>`;

  const link = (label) => `<button class="link">${label}</button>`;
  /** What is selected is not the part, so the part's mass stays in view. */
  const partFoot = (value, whole = "Whole part") =>
    `<div class="foot"><span class="dim">${whole}</span><span class="grow"></span><span class="num">${value}</span></div>`;

  /** Too many features for names: one mark each, under its folder's name. */
  const marks = (at, runs) =>
    `<div class="time" role="group" aria-label="Timeline"><div class="cap"><div class="eb">Timeline</div><div class="num">${at}</div></div><div class="way many" data-scrolls>${runs
      .map(
        ({ name, items }) =>
          `<div class="run${name ? " named" : ""}">${name ? `<span class="rn">${name}</span>` : ""}${items
            .map(
              ([icon, label, state = ""]) =>
                `<button class="mk ${state}" aria-label="${label}${state === "bad" ? ", failed" : state === "wait" ? ", waiting" : ""}" title="${label}">${ic(icon, 14)}</button>`,
            )
            .join("")}</div>`,
      )
      .join("")}<div class="stop" role="slider" aria-label="Roll back" aria-valuetext="At the end"></div></div></div>`;

  const item = (
    label,
    { keys = "", note = "", icon = "", more = false, danger = false, sel = false, off = false } = {},
  ) =>
    `<button role="menuitem" class="mi${danger ? " danger" : ""}${sel ? " hot" : ""}"${off ? ' aria-disabled="true"' : ""}${more ? ` aria-haspopup="menu" aria-expanded="${sel}"` : ""}>${icon ? ic(icon) : ""}<span class="ml"><span>${label}</span>${note ? `<span class="dim mn">${note}</span>` : ""}</span>${keys ? `<kbd>${keys}</kbd>` : ""}${more ? ic("Right", 12) : ""}</button>`;
  const sep = `<div class="rule"></div>`;
  /** The first line names what the menu acts on. */
  const who = (icon, name, note = "") =>
    `<div class="who">${ic(icon, 14)}<span>${name}</span>${note ? `<span class="dim">${note}</span>` : ""}</div>`;
  const pointer = (x, y) =>
    `<svg class="ptr" style="left:${x}px;top:${y}px" width="16" height="22" viewBox="0 0 16 22" aria-hidden="true"><path d="M1 1 V17 L5 13.4 L7.6 20 L10.4 18.9 L7.8 12.4 H13 Z" fill="#fff" stroke="#0F141A" stroke-width="1.2"/></svg>`;
  const menu = (label, at, items) =>
    `<div class="menu" role="menu" aria-label="${label}" style="${at}">${items.join("")}</div>`;

  const pick = (label, options, chosen) =>
    `<div class="seg" role="radiogroup" aria-label="${label}">${options.map((o) => `<button role="radio" aria-checked="${o === chosen}">${o}</button>`).join("")}</div>`;
  const drop = (label, value) =>
    `<button class="drop" aria-label="${label}: ${value}">${value}${ic("CaretDown", 12)}</button>`;
  const toggle = (label, on) =>
    `<button class="sw" role="switch" aria-checked="${on}" aria-label="${label}"><span></span></button>`;
  const line = (label, control, note = "") =>
    `<div class="line"><div class="lt"><div>${label}</div>${note ? `<div class="dim">${note}</div>` : ""}</div>${control}</div>`;
  const dialog = ({ title, scope, width, height, nav, body }) =>
    `<div class="scrim"><div class="dialog" role="dialog" aria-modal="true" aria-label="${title}" style="width:${width}px;height:${height ? `${height}px` : "auto"}"><div class="dh"><h1>${title}</h1><span class="dim">${scope}</span><span class="grow"></span><button class="sq" aria-label="Close">${ic("Close")}</button></div><div class="db">${nav ? `<nav aria-label="Settings">${nav.map(([n, on]) => `<button${on ? ' aria-current="page"' : ""}>${n}</button>`).join("")}</nav>` : ""}<div class="dc">${body}</div></div></div></div>`;

  const timeline = (at, stations) =>
    `<div class="time" role="group" aria-label="Timeline"><div class="cap"><div class="eb">Timeline</div><div class="num">${at}</div></div><div class="way" data-scrolls>${stations
      .map(
        ([icon, name]) =>
          `<button class="st" aria-label="${name}">${ic(icon)}${name}</button>`,
      )
      .join("")}<div class="stop" role="slider" aria-label="Roll back" aria-valuetext="At the end"></div></div></div>`;

  const rail = `<div class="rail" role="toolbar" aria-label="View">${["ViewHome", "ViewFit"].map((v) => tool(v, v)).join("")}<i></i>${["ViewFront", "ViewTop", "ViewRight", "ViewIso"].map((v) => tool(v, v)).join("")}<i></i><button class="tool eb">Persp</button></div>`;

  const frame = ({ drawer, name, unit = "mm", band, plate, left, right, time = "", exporting, over = "", bare = false }) => `
<div class="frame">
<header class="bar"><span style="color:#E3A64B">${mark}</span><span class="word">LOFT</span><span class="crumb">${drawer}</span><span class="dim">${ic("Right", 10)}</span><button class="docname" aria-label="${name}: document menu">${name}${ic("CaretDown", 12)}</button><button class="unit" aria-label="Units: ${unit}. Open document settings" title="Units: open document settings"><span class="dim">Units</span>${unit}</button><span class="grow"></span>${exporting ?? `<button class="btn" aria-label="Export">${ic("Export", 14)}Export${ic("CaretDown", 12)}</button>`}<button class="avatar" aria-label="Account: engineer@example.com">E</button></header>
${band}
<main class="stage" data-plate="${plate}">${left}${right}${bare ? "" : rail}</main>${time}${over}
</div>
<style>.stage{background-image:url(assets/${plate}-1440.jpg);background-size:1440px 900px;background-position:0 -100px}
@media(max-width:1300px){.stage{background-image:url(assets/${plate}-1280.jpg);background-size:1280px 720px}}</style>`;

  return { who, pointer, sketchBand, drawingBand, link, partFoot, marks, item, sep, menu, pick, drop, toggle, line, dialog, ic, tool, tools, find, history, partBand, assemblyBand, row, group, tree, kv, panel, material, mass, fold, timeline, rail, frame };
}

const mark = `<svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d="M7 1.5H11M5 5H13M3 8.5H15M1 12H17" stroke="currentColor" stroke-width="1.6"/></svg>`;
