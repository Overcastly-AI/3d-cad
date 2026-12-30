/** The compact frame: one top row, tighter panels, and the Output drawer. */
import { css as baseCss } from "../workspace-redesign/mock-css.mjs";
import { kit as base } from "../workspace-redesign/kit.mjs";

const svg = (d, size = 16, w = 1.6) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="square" aria-hidden="true">${d}</svg>`;
const first = '<path d="M6 5 V19 M18 6 L10 12 L18 18 Z"/>';
const back = '<path d="M16 6 L8 12 L16 18 Z"/>';
const next = '<path d="M8 6 L16 12 L8 18 Z"/>';
const last = '<path d="M18 5 V19 M6 6 L14 12 L6 18 Z"/>';

export const css = (c, v) => `${baseCss(c)}
.top{height:40px;flex:none;display:flex;align-items:center;background:${c.anvil};border-bottom:1px solid ${c.hairline};padding-right:8px;overflow:hidden}
.home{width:40px;height:40px;display:flex;align-items:center;justify-content:center;color:${c.brass};flex:none}
.top .docname{margin:0 6px 0 0;height:32px;padding:0 6px;white-space:nowrap}
.set{display:flex;align-items:center;height:40px;padding:0 3px;border-left:1px solid ${c.hairline}}
.set .tool{height:32px;width:32px;min-width:32px;padding:0;flex:none} .set .tool.word{width:auto;padding:0 8px 0 7px;font:500 12px/1 "Hanken Grotesk",sans-serif;letter-spacing:0;margin:0}
.set .all{width:24px;height:32px;display:flex;align-items:center;justify-content:center;color:${c.gauge};flex:none}
.set .named{display:flex;align-items:center;gap:6px;height:32px;padding:0 8px;font-weight:500;white-space:nowrap}
.set .cmd{padding:0 10px;font-weight:600;color:${c.brassHover}}
.top .find{margin:0 8px 0 auto;width:148px;flex:0 1 148px;height:28px;overflow:hidden;white-space:nowrap}
.top .set[style]~.find.small{margin-left:0}
.top .find.small{width:32px;flex:none;border:0;background:none;justify-content:center;padding:0}
.out{display:flex;align-items:center;gap:7px;height:28px;padding:0 10px;border:1px solid ${c.etch};border-radius:2px;background:${c.carbide};font-weight:500;white-space:nowrap;flex:none}
.out[aria-expanded=true]{border-color:${c.brass};color:${c.brassHover}}
.out .part{color:${c.gauge};font-weight:400}
.top .avatar{width:28px;height:28px;margin-left:8px;flex:none}
.mid{flex:1;display:flex;min-height:0}
.stage{background-size:var(--w) auto;background-position:0 0}
.panel{width:264px;top:8px} .left{left:8px;max-height:calc(100% - 16px)} .right{right:8px}
.search{height:28px;padding-left:9px} .search button{width:26px;height:26px}
.tree{padding:2px 0} .row .tw{width:20px} .row .ic{margin-right:6px}
.head{display:flex;align-items:baseline;gap:8px;padding:6px 6px 0 10px} .head h2{line-height:24px;flex:1;white-space:nowrap}
.head button{width:24px;height:24px;display:flex;align-items:center;justify-content:center;color:${c.gauge};align-self:center}
.mat{height:32px;margin:4px 10px 0;width:calc(100% - 20px);gap:8px;padding:0 8px 0 6px} .ball{width:20px;height:20px}
.mat .two{display:flex;gap:8px;white-space:nowrap}
.mass{padding:7px 10px 3px} .mass .v{font-size:18px;line-height:22px}
.kv{min-height:20px;padding:0 10px} .fold{height:26px;margin-top:4px;padding:0 10px 0 6px}
.foot{height:28px;margin-top:4px;padding:0 10px}
.note2{padding:6px 10px;border-top:1px solid ${c.hairline};margin-top:4px;color:${c.gauge}}
.rail{bottom:8px} .rail .cell{height:32px;padding:0 9px;display:flex;align-items:center;font:400 10px/14px "Fragment Mono",monospace;letter-spacing:.12em;text-transform:uppercase;color:${c.gauge}}
.rail .unitcell{text-transform:none;letter-spacing:.04em;font-size:12px;color:${c.mist};gap:6px}
.drawer{width:288px;flex:none;background:${c.anvil};border-left:1px solid ${c.hairline};display:flex;flex-direction:column;overflow:hidden}
.drawer .dhead{display:flex;align-items:center;height:36px;padding:0 6px 0 12px;border-bottom:1px solid ${c.hairline};flex:none}
.drawer .dhead h2{font:600 14px/20px "Hanken Grotesk",sans-serif;flex:1}
.drawer .dhead button{width:28px;height:28px;display:flex;align-items:center;justify-content:center;color:${c.gauge}}
.drawer section{padding:10px 12px 12px;border-bottom:1px solid ${c.hairline}}
.drawer h3{font:600 12px/16px "Hanken Grotesk",sans-serif;margin-bottom:8px;display:flex} .drawer h3 .dim{font-weight:400;margin-left:auto}
.go{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:32px;border-radius:2px;background:${c.brass};color:${c.carbide};font-weight:600}
.go kbd{background:none;border-color:${c.carbide}66;color:${c.carbide}}
.go.quiet{background:none;border:1px solid ${c.etch};color:${c.mist}}
.fmts{margin:8px -12px 0} .fmt{display:flex;align-items:center;gap:10px;width:100%;height:28px;padding:0 12px;text-align:left}
.fmt svg{color:${c.gauge}} .fmt b{width:38px;font-weight:600} .fmt .dim{white-space:nowrap}
.fmt.hot{background:${c.hairline}80}
.opt{margin-top:8px} .opt .lab{color:${c.gauge};margin-bottom:3px}
.opt .seg{display:flex} .opt .seg button{flex:1 1 auto;min-width:0;height:26px;padding:0 4px;white-space:nowrap}
.warn{padding:8px 10px;margin-bottom:10px;border:1px dashed ${c.etch};color:${c.mist}} .warn b{font-weight:600}
.warn button{display:block;height:24px;color:${c.brass};font-weight:500;margin-top:2px}
.bar2{height:4px;background:${c.carbide};margin:2px 0 8px} .bar2 i{display:block;height:4px;background:${c.brass}}
.pair{display:flex;gap:8px;margin-top:10px} .pair button{flex:1}
/* the timeline strip */
.strip{--cut:${v.blendPreview.concave};position:relative;height:32px;flex:none;display:flex;background:${c.anvil};border-top:1px solid ${c.hairline};z-index:3}
.keys{display:flex;flex:none;padding:0 4px;border-right:1px solid ${c.hairline}}
.keys button{width:26px;height:31px;display:flex;align-items:center;justify-content:center;color:${c.mist}} .keys button[aria-disabled]{color:${c.etch}}
.strip .way{display:flex;align-items:stretch;gap:0;padding:0 8px;overflow:visible;min-width:0}
.sp{position:relative;width:25px;height:31px;flex:none;display:flex;align-items:center;justify-content:center;color:${c.aluminum}}
.sp.cut{color:var(--cut)} .sp.ref,.sp.edge{color:${c.gauge}}
.sp.add::before,.sp.cut::before{content:"";position:absolute;left:7px;right:7px;height:2px;background:currentColor}
.sp.add::before{top:2px} .sp.cut::before{bottom:2px}
.sp.off svg{opacity:.38} .sp.off::before{opacity:0} .sp.offd::after{content:"";position:absolute;left:5px;right:5px;top:15px;height:1.5px;background:${c.mist};transform:rotate(-45deg)}
.sp.bad{color:${c.flag};background:${c.flag}2E;box-shadow:inset 0 -3px 0 ${c.flag}} .sp.bad::before{opacity:0}
.sp.hot{background:${c.hairline};color:${c.mist}} .sp.sel{box-shadow:inset 0 0 0 1px ${c.brass}}
.fold2{display:flex;align-items:center;flex:none;background:${c.carbide};margin:0 3px;padding-right:3px}
.fold2 .fn{height:31px;display:flex;align-items:center;gap:4px;padding:0 6px 0 4px;white-space:nowrap;font-weight:500;color:${c.mist}} .fold2 .fn svg{color:${c.gauge}}
.fold2 .fn .ct{color:${c.gauge};font:400 11px/1 "Fragment Mono",monospace;margin-left:2px}
.after{display:flex;align-items:stretch;flex:none;opacity:1;background:repeating-linear-gradient(135deg,transparent 0 5px,${c.hairline}99 5px 6px);margin-left:-3px;padding-left:3px}
.after .sp{color:${c.etch}} .after .sp.bad{color:${c.flag}} .after .fold2{background:${c.carbide}B3} .after .fn{color:${c.gauge}}
.hand{position:relative;flex:none;height:31px;min-width:52px;padding:0 8px;margin:0 3px;display:flex;align-items:center;justify-content:center;gap:5px;background:${c.brass};color:${c.carbide};font:400 12px/1 "Fragment Mono",monospace;border-radius:2px;white-space:nowrap}
.hand::before{content:"";position:absolute;left:50%;margin-left:-5px;top:-6px;border:5px solid transparent;border-top:0;border-bottom:6px solid ${c.brass}}
.hand.end{background:none;color:${c.brass};box-shadow:inset 0 0 0 1px ${c.brass}} .hand.end::before{display:none}
.shotlab{position:absolute;left:0;right:0;font:600 13px/20px "Hanken Grotesk",sans-serif}
`;

export function kit(glyph) {
  const k = base(glyph);
  const { ic, tool, row, group, kv } = k;
  const tools = (label, list) =>
    `<div class="set" role="group" aria-label="${label}">${list.join("")}</div>`;
  /** The caret opens the whole group with names, as its heading does today. */
  const all = (label) =>
    `<button class="all" aria-label="${label}: all tools" title="${label}: all tools">${ic("CaretDown", 12)}</button>`;
  const t = (icon, label, named, off) =>
    tool(icon, label, { text: named, off }).replace(
      'class="tool"',
      `class="tool${named ? " word" : ""}"`,
    );
  const history = tools("History", [t("Undo", "Undo"), t("Redo", "Redo", false, true)]);
  /** words: 0 none, 1 Sketch, 2 the common ones; tight folds Sheet metal. */
  const part = (words, tight = false) => [
    history,
    tools("Create", [
      t("sketch", "Sketch", words > 0),
      t("extrude", "Extrude", words > 1),
      t("revolve", "Revolve"),
      t("sweep", "Sweep"),
      t("loft", "Loft"),
      t("datum", "Plane"),
      t("import_step", "Import STEP", false, true),
      all("Create"),
    ]),
    tools("Modify", [
      t("fillet", "Fillet", words > 1),
      t("chamfer", "Chamfer"),
      t("hole", "Hole", words > 1),
      t("shell", "Shell"),
      t("draft", "Draft"),
      t("pattern", "Pattern"),
      t("mirror", "Mirror"),
      t("parameters", "Parameters"),
      all("Modify"),
    ]),
    tools("Sheet metal", [
      t("sheet_metal_base_flange", "Base flange"),
      ...(tight
        ? []
        : [
            t("sheet_metal_edge_flange", "Edge flange", false, true),
            t("flat_pattern", "Flat pattern", false, true),
          ]),
      all("Sheet metal"),
    ]),
    tools("Inspect", [
      t("measure", "Measure", words > 1),
      t("cut_list", "Cut list"),
      all("Inspect"),
    ]),
  ];
  const addon = tools("Construction", [
    `<button class="named" aria-haspopup="menu">Construction${ic("CaretDown", 12)}</button>`,
  ]);
  const assembly = (words) => [
    history,
    tools("Component", [
      t("Add", "Add part", true),
      t("Fastener", "Fastener", words > 0),
      t("Move", "Move", false, true),
      t("Duplicate", "Copy", false, true),
      t("LinearPattern", "Pattern"),
      t("Mirror", "Mirror"),
    ]),
    tools("Joints", [t("Joint", "Joint", true), all("Joints")]),
    tools("Inspect", [t("measure", "Check interference")]),
    tools("Document", [t("DrawingSheet", "Drawing", words > 0)]),
  ];
  const sketch = (words) => [
    history,
    tools("Draw", [
      t("Line", "Line", words > 0),
      t("Rect", "Rectangle", words > 0),
      t("Circle", "Circle", words > 0),
      t("Arc", "Arc"),
      t("Spline", "Spline"),
      t("Point", "Point"),
      t("Project", "Project"),
      all("Draw"),
    ]),
    tools("Modify", [
      t("Trim", "Trim"),
      t("Extend", "Extend"),
      t("Offset", "Offset"),
      t("Mirror", "Mirror"),
      t("Fillet", "Fillet"),
      t("Chamfer", "Chamfer"),
      all("Modify"),
    ]),
    tools("Constrain", [
      t("Distance", "Dimension", words > 0),
      t("Parallel", "Parallel"),
      t("Perpendicular", "Perpendicular"),
      t("Equal", "Equal"),
      t("Construction", "Construction"),
      all("Constrain"),
    ]),
    tools("Finish", [t("Check", "Finish sketch", true)]),
  ];
  const drawing = () => [
    history,
    tools("Views", [
      t("DrawingSheet", "Standard views", true, true),
      t("Section", "Section view", true),
      t("Redo", "Update from the part", true),
    ]),
    tools("Annotate", [
      t("Distance", "Dimension", true),
      t("Note", "Note", true),
      t("List", "Parts list", true),
    ]),
  ];
  const command = (name) => [
    `<div class="set"><span class="cmd">${name}</span></div>`,
    `<div class="set" style="margin-left:auto;border-left:1px solid #2C3747"><button class="named">Cancel<kbd>Esc</kbd></button></div>`,
    `<div class="set"><button class="named" style="color:#EFC98A">OK<kbd>Enter</kbd></button></div>`,
  ];

  const mark = `<svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d="M7 1.5H11M5 5H13M3 8.5H15M1 12H17" stroke="currentColor" stroke-width="1.6"/></svg>`;
  const output = ({ open = false, partial = false } = {}) =>
    `<button class="out" aria-label="Output: export or render${partial ? ". The file would be partial" : ""}" aria-expanded="${open}" title="Export or render (Ctrl+E)">${ic("Export", 14)}Output${partial ? '<span class="part">partial</span>' : ""}</button>`;
  const top = ({ name, sets, small = false, out = output(), back: from = "Parts" }) =>
    `<header class="top"><button class="home" aria-label="Loft. Back to ${from}" title="Back to ${from}">${mark}</button><button class="docname" aria-label="${name}: document menu">${name}${ic("CaretDown", 12)}</button>${sets.join("")}<button class="find${small ? " small" : ""}" aria-label="Search commands" title="Search commands (/)">${ic("Search", 14)}${small ? "" : "<span>Search</span><kbd>/</kbd>"}</button>${out}<button class="avatar" aria-label="Account: engineer@example.com">E</button></header>`;

  const material = (name, note, ball = "") =>
    `<button class="mat" aria-label="Material: ${name}. Change"><span class="ball ${ball}"></span><span class="two"><span style="font-weight:500">${name}</span><span class="dim">${note}</span></span><span class="chev">${ic("CaretDown", 14)}</span></button>`;
  const panel = (kind, name, parts) =>
    `<aside class="panel right" aria-label="Properties"><div class="head"><h2>${name}</h2><span class="eb">${kind}</span><button aria-label="Close the panel">${ic("Right", 12)}</button></div>${parts.join("")}</aside>`;
  const smallPanel = panel("Part", "Motor mount bracket", [
    material("Aluminum 6061", "2,700 kg/m³"),
    k.mass("250.6828", "g"),
    kv("Size", "100 × 60 × 70", "mm"),
    kv("Volume", "92,845.49", "mm³"),
    kv("Surface area", "29,005.17", "mm²"),
    k.fold("Details"),
  ]);

  /** The unit is the last word of the view bar; it opens Document settings. */
  const rail = (unit = "mm") =>
    `<div class="rail" role="toolbar" aria-label="View">${["ViewHome", "ViewFit"].map((v) => tool(v, v)).join("")}<i></i>${["ViewFront", "ViewTop", "ViewRight", "ViewIso"].map((v) => tool(v, v)).join("")}<i></i><button class="cell">Persp</button><button class="cell">Shaded</button><i></i><button class="cell unitcell" aria-label="Lengths are in ${unit}. Open Document settings" title="Lengths are in ${unit}. Open Document settings">${unit}</button></div>`;

  // --- the drawer ----------------------------------------------------------
  const FORMATS = {
    solid: [
      ["Step", "STEP", "Other CAD and machine shops"],
      ["Stl", "STL", "3D printing, shape only"],
      ["ThreeMf", "3MF", "3D printing, keeps the units"],
      ["Glb", "GLB", "Viewing and sharing"],
    ],
    sheet: [
      ["SheetExport", "PDF", "Printing and the shop floor"],
      ["SheetExport", "SVG", "Web pages and documents"],
      ["SheetExport", "DXF", "Other CAD, cutting machines"],
    ],
  };
  const pick = (label, options, chosen) =>
    `<div class="opt"><div class="lab">${label}</div>${k.pick(label, options, chosen)}</div>`;
  const exports = ({ kind = "solid", lastUsed = "STEP", warn = "", hot = "" }) =>
    `<section aria-label="Export"><h3>Export</h3>${warn}<button class="go">Export ${lastUsed} again<kbd>Enter</kbd></button><div class="fmts">${FORMATS[
      kind
    ]
      .map(
        ([icon, name, note]) =>
          `<button class="fmt${hot === name ? " hot" : ""}">${ic(icon)}<b>${name}</b><span class="dim">${note}</span></button>`,
      )
      .join("")}</div></section>`;
  const render = ({ under = null } = {}) =>
    `<section aria-label="Render"><h3>Render</h3>${pick("Size", ["Screen", "1920 × 1080", "4K"], "Screen")}${pick("Quality", ["Draft", "Good", "Best"], under ? "Draft" : "Good")}${pick("Background", ["Studio", "White", "Transparent"], "Studio")}<div style="height:12px"></div>${
      under
        ? `<div class="bar2" role="progressbar" aria-valuenow="${under.percent}" aria-label="Picture progress"><i style="width:${under.percent}%"></i></div><div>${under.text}</div><div class="dim">The view is held until you stop or close.</div><div class="pair"><button class="go quiet">Stop<kbd style="color:inherit">Esc</kbd></button><button class="go">Save as PNG</button></div>`
        : `<button class="go quiet">${ic("Render", 14)}Render this view</button>`
    }</section>`;
  const drawer = (sections) =>
    `<aside class="drawer" aria-label="Output"><div class="dhead"><h2>Output</h2><button aria-label="Close Output" title="Close (Esc)">${ic("Close", 14)}</button></div>${sections.join("")}</aside>`;

  // --- the timeline strip ---------------------------------------------------
  const keys = (atStart, atEnd) =>
    `<div class="keys" role="toolbar" aria-label="Build steps">${[
      [first, "Back to the start (Shift+[)", atStart],
      [back, "One step back ([)", atStart],
      [next, "One step forward (])", atEnd],
      [last, "Forward to the end (Shift+])", atEnd],
    ]
      .map(
        ([d, label, off]) =>
          `<button aria-label="${label}" title="${label}"${off ? ' aria-disabled="true"' : ""}>${svg(d, 15)}</button>`,
      )
      .join("")}</div>`;
  const kindOf = ({ type, op }) =>
    type === "datum" || type === "sketch"
      ? "ref"
      : type === "fillet" || type === "chamfer"
        ? "edge"
        : op === "cut"
          ? "cut"
          : "add";
  const step = (s, extra = "") =>
    `<button class="sp ${kindOf(s)}${s.status === "suppressed" ? " off offd" : ""}${s.status === "error" ? " bad" : ""}${s.status === "skipped" ? " off" : ""} ${extra}" aria-label="${s.name}${s.status === "error" ? ", failed" : s.status === "suppressed" ? ", suppressed" : s.status === "skipped" ? ", waiting" : ""}">${ic(s.type, 16)}</button>`;
  const handle = (at, count) =>
    `<div class="hand${at === count ? " end" : ""}" role="slider" tabindex="0" aria-label="Built up to" aria-valuemin="0" aria-valuemax="${count}" aria-valuenow="${at}">${at === count ? `${at} steps` : `${at} of ${count}`}</div>`;
  const strip = (inner, { atStart = false, atEnd = false } = {}) =>
    `<div class="strip" role="group" aria-label="Timeline">${keys(atStart, atEnd)}<div class="way" data-scrolls>${inner}</div></div>`;
  const smallStrip = (steps) =>
    strip(steps.map((s) => step(s)).join("") + handle(steps.length, steps.length), { atEnd: true });

  const frame = ({ header, plate, width = 1440, left = "", right = "", bare = false, drawer: d = "", time = "", over = "", unit = "mm" }) =>
    `<div class="frame">${header}<div class="mid"><main class="stage" style="--w:${width}px;background-image:url(assets/${plate})">${left}${right}${bare ? "" : rail(unit)}</main>${d}</div>${time}${over}</div>`;

  return { ...k, svg, part, addon, assembly, sketch, drawing, command, top, output, material, panel, smallPanel, rail, exports, render, drawer, keys, kindOf, step, handle, strip, smallStrip, frame, row, group };
}
