/** The four mock-ups of one file with several parts. Sizes match plates.mjs. */
import { kit } from "../workspace-redesign/kit.mjs";

const stroke = (d) => (size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="square" aria-hidden="true">${d}</svg>`;
const linkMark = stroke('<path d="M10 14 L14 10 M11 6.5 L13.5 4 A4.2 4.2 0 0 1 20 10.5 L17.5 13 M13 17.5 L10.5 20 A4.2 4.2 0 0 1 4 13.5 L6.5 11"/>');
const drawerMark = stroke('<path d="M4 5 H20 V19 H4 Z M14.5 5 V19"/>');

export function scenes(glyph) {
  const k = kit(glyph);
  const { tree, row, group, panel, kv, material, mass, tool, tools, item, sep } = k;
  const t = { text: true };

  /** Decided 2026-12-30: no Units button, Render and Export in a drawer. */
  const frame = ({ inside, ...o }) =>
    k
      .frame({
        drawer: "Designs",
        name: "Motor mount",
        ...o,
        exporting: `${inside ? `<button class="btn">${k.ic("Check", 14)}Back to the whole design</button>` : ""}<button class="btn" aria-label="Open the drawer: Render and Export" aria-expanded="false">${drawerMark(14)}Output</button>`,
      })
      .replace(
        /<button class="unit".*?<\/button>/,
        inside
          ? `<span class="dim">${k.ic("Right", 10)}</span><span class="inside">${k.ic("Part", 14)}${inside}</span>`
          : "",
      ) + style;

  const designBand = `<div class="band">${[
    k.history,
    tools("Component", true, [
      tool("Add", "New component", t),
      `<button class="tool" aria-label="Link a part">${linkMark()}<span>Link a part</span></button>`,
      tool("Fastener", "Fastener", t),
      tool("Move", "Move"),
      tool("Duplicate", "Copy"),
      tool("LinearPattern", "Pattern"),
      tool("Mirror", "Mirror"),
    ]),
    tools("Joint", true, [tool("Joint", "Joint", t)]),
    tools("Inspect", true, [
      tool("measure", "Check interference"),
      tool("List", "Parts list", t),
      tool("cut_list", "Cut list"),
    ]),
    tools("Document", false, [tool("DrawingSheet", "Drawing", t)]),
    k.find,
  ].join("")}</div>`;
  /** The part toolbar, with New component first. */
  const partBand = k
    .partBand()
    .replace(
      '<div class="grp" role="group" aria-label="Create">',
      `${tools("Component", false, [tool("Add", "New component", t)])}<div class="grp" role="group" aria-label="Create">`,
    );

  const linked = `<span class="lk" title="Linked from another file">${linkMark(14)}</span>`;
  const tag = (text, x, y, live = false) =>
    `<div class="dimtag${live ? " live" : ""}" style="left:${x}px;top:${y}px">${text}</div>`;

  // --- 1. the second part, drawn in place -----------------------------------
  const place = frame({
    inside: "Motor plate",
    band: k.sketchBand(),
    plate: "sketch",
    left: tree("Motor mount", [
      group("Origin", { open: false }),
      group("Components", { count: 2 }),
      row("Part", "Bracket", {
        level: 2,
        open: false,
        off: true,
        end: `<span class="word1">Ghosted</span><span class="pin">${k.ic("Pin", 14)}</span>`,
      }),
      row("Part", "Motor plate", { level: 2, open: true, end: `<span class="word1 on">Editing</span>` }),
      row("sketch", "Plate outline", { level: 3, sel: true }),
      group("Joints", { count: 1 }),
      row("Joint", "Motor plate on Bracket", { level: 2, end: `<span class="word1">Rigid</span>` }),
    ]),
    right: panel("Sketch", "Plate outline", [
      `<div class="kv"><span class="k">Drawn on</span>${k.link("Front face of Bracket")}</div>`,
      kv("Size", "100 × 60", "mm"),
      `<div class="kv"><span class="k">Follows Bracket</span><span class="v">4 holes</span></div>`,
      `<p class="help">Purple lines come from Bracket. Move its holes and these move too.</p>`,
    ]),
    time: k.timeline("1 of 1", [["sketch", "Plate outline"]]),
    over: tag("100", 724, 150) + tag("60", 1042, 424, true) + tag("Ø22.5", 724, 377),
  });

  // --- 2. own and linked components -----------------------------------------
  const whole = frame({
    band: designBand,
    plate: "design",
    left: tree("Motor mount", [
      group("Origin", { open: false }),
      group("Components", { count: 7 }),
      row("Part", "Bracket", { level: 2, open: true, pin: true }),
      row("extrude", "Foot", { level: 3, open: false }),
      row("extrude", "Upright", { level: 3, open: false }),
      row("hole", "Plate holes", { level: 3 }),
      row("hole", "Foot holes", { level: 3 }),
      row("Part", "Motor plate", { level: 2, open: true }),
      row("extrude", "Plate", { level: 3, open: false }),
      row("fillet", "Corner rounds", { level: 3 }),
      row("Part", "NEMA 17 motor", { level: 2, sel: true, end: linked }),
      row("Fastener", "ISO 4762 M5 x 20", { level: 2, open: false, times: 4 }),
      group("Joints", { open: false, count: 6 }),
    ]),
    right: panel(
      "Linked component",
      "NEMA 17 motor",
      [
        `<div class="kv"><span class="k">Comes from</span>${k.link("Purchased parts")}</div>`,
        `<div class="kv"><span class="k">Shows</span><span>Its latest state</span></div>`,
        kv("Used in", "3", "designs"),
        mass("280.0", "g"),
        `<p class="help">Edits to the motor show in all 3 designs.</p>`,
        `<div class="acts"><button class="btn">Open</button><button class="btn">Make a copy here</button></div>`,
      ],
      k.partFoot("763.7 g", "Whole design"),
    ),
    over: k.menu("Bracket", "left:991px;top:446px;width:248px", [
      k.who("Part", "Bracket", "In this file"),
      item("Edit", { icon: "sketch", keys: "Enter", sel: true }),
      item("Rename", { icon: "Rename", keys: "F2" }),
      sep,
      item("Move", { icon: "Move", keys: "M", off: true, note: "Unground it to move it" }),
      item("Copy", { icon: "Duplicate", keys: "Ctrl+D" }),
      item("Hide", { icon: "EyeOff", keys: "V" }),
      item("Isolate", { icon: "Isolate", keys: "Shift+V" }),
      sep,
      item("Save as its own part", { icon: "Export", note: "Then other designs can link it" }),
      item("More", { icon: "More", more: true }),
      sep,
      item("Delete", { icon: "Close", keys: "Del", danger: true }),
    ]) + k.pointer(985, 440),
  });

  // --- 3. right-click a body ------------------------------------------------
  const bodies = frame({
    band: partBand,
    plate: "bodies",
    left: tree("Motor mount", [
      group("Origin", { open: false }),
      group("Bodies", { count: 2 }),
      row("Part", "Body 1", { level: 2 }),
      row("Part", "Body 2", { level: 2, sel: true }),
      group("Features", { count: 6 }),
      row("extrude", "Foot", { level: 2, open: false }),
      row("extrude", "Upright", { level: 2, open: false }),
      row("hole", "Foot holes", { level: 2 }),
      row("extrude", "Plate", { level: 2, open: false }),
      row("fillet", "Corner rounds", { level: 2 }),
      row("hole", "Plate holes", { level: 2 }),
    ]),
    right: panel(
      "Body",
      "Body 2",
      [
        material("Same as the part", "Aluminum 6061"),
        mass("89.2", "g"),
        kv("Size", "100 × 60 × 6", "mm"),
      ],
      k.partFoot("463.4 g"),
    ),
    time: k.timeline("6 of 6", [
      ["extrude", "Foot"],
      ["extrude", "Upright"],
      ["hole", "Foot holes"],
      ["extrude", "Plate"],
      ["fillet", "Corner rounds"],
      ["hole", "Plate holes"],
    ]),
    over: k.menu("Body 2", "left:868px;top:372px;width:264px", [
      k.who("Part", "Body 2", "Motor mount"),
      item("Repeat Hole", { icon: "hole", keys: "O" }),
      sep,
      item("Component from body", { icon: "Assembly", sel: true, note: "A part of its own, in this same file" }),
      item("Rename", { icon: "Rename", keys: "F2" }),
      item("Material", { icon: "Material" }),
      sep,
      item("Measure", { icon: "measure", keys: "M" }),
      item("Hide", { icon: "EyeOff", keys: "V" }),
      item("Isolate", { icon: "Isolate", keys: "Shift+V" }),
      item("More", { icon: "More", more: true }),
    ]) + k.pointer(862, 366),
  });

  // --- 4. the start page ----------------------------------------------------
  const kit2 = "../workspace-redesign/assets/";
  const line = (picture, name, holds, when, note = "") =>
    `<div class="doc" role="row"><span class="pic" style="background-image:url(${picture})"></span><a class="dn" href="#">${name}</a><span>${holds}${note ? `<span class="dim"> ${note}</span>` : ""}</span><span class="num">${when}</span><button class="sq" aria-label="Menu for ${name}">${k.ic("More")}</button></div>`;
  const home = `<div class="frame">
<header class="bar"><span style="color:#E3A64B"><svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true"><path d="M7 1.5H11M5 5H13M3 8.5H15M1 12H17" stroke="currentColor" stroke-width="1.6"/></svg></span><span class="word">LOFT</span><nav class="tabs" aria-label="Lists"><button aria-current="page">Designs</button><button>Drawings</button></nav><span class="grow"></span><button class="avatar" aria-label="Account: engineer@example.com">E</button></header>
<main class="home">
<section class="resume"><span class="big" style="background-image:url(assets/plain-1440.jpg)"></span><div><div class="eb">Resume</div><h1>Motor mount</h1><p class="dim">2 parts, 1 linked motor, 4 screws. Last edited 12 min ago.</p><button class="btn">Open</button></div></section>
<div class="make"><h2>Designs</h2><span class="num dim">5</span><span class="grow"></span><button class="find" aria-label="Find a design">${k.ic("Search", 14)}<span>Find a design</span></button><button class="btn">${k.ic("Folder", 14)}New folder</button><button class="btn" aria-label="Open a file: STEP or .loft">${k.ic("ImportStep", 14)}Open a file</button><button class="btn primary">${k.ic("Add", 14)}New design</button></div>
<div role="table" aria-label="Designs" class="list">
<div class="doc top" role="row"><span></span><span>Name</span><span>Holds</span><span>Last edited</span><span></span></div>
<div class="doc fold2" role="row"><span class="fic">${k.ic("Folder", 18)}</span><a class="dn" href="#">Purchased parts</a><span class="dim">14 designs</span><span></span><button class="sq" aria-label="Menu for Purchased parts">${k.ic("More")}</button></div>
<div class="doc fold2" role="row"><span class="fic">${k.ic("Folder", 18)}</span><a class="dn" href="#">Shed</a><span class="dim">5 designs</span><span></span><button class="sq" aria-label="Menu for Shed">${k.ic("More")}</button></div>
${[
  line("assets/plain-1440.jpg", "Motor mount", "7 components", "12 min", "1 linked"),
  line(`${kit2}asm-1440.jpg`, "Conveyor drive", "113 components", "3 h", "all linked"),
  line(`${kit2}small-1440.jpg`, "Motor mount bracket", "1 part", "Yesterday"),
  line(`${kit2}big-1440.jpg`, "Gearbox housing", "1 part", "Dec 27", "used in Conveyor drive"),
  line(`${kit2}wall-1440.jpg`, "Shed front wall", "1 part", "Dec 25", "13 bodies"),
].join("\n")}
</div></main></div>${style}`;

  const page = (file, title, body) => ({ file, title, body, sizes: [[1440, 900]] });
  return [
    page("1-draw-in-place", "The second part, drawn in place", place),
    page("2-own-and-linked", "Own and linked components", whole),
    page("3-component-from-body", "Component from body", bodies),
    page("4-start-page", "One list of designs", home),
  ];
}

const style = `<style>
.inside{display:flex;align-items:center;gap:6px;font-weight:600;font-size:14px;color:#EFC98A}
.lk{color:#9DAABA;margin-right:2px}.row.sel .lk{color:#EFC98A}
.word1.on{color:#E3A64B}
.row .end .word1+.pin{margin-left:6px}
.help{padding:6px 12px 10px;color:#9DAABA}
.dimtag{position:absolute;z-index:4;transform:translate(-50%,-50%);padding:3px 8px;font:400 12px/16px "Fragment Mono",monospace;background:#161D27;border:1px solid #5A6A7E;border-radius:2px}
.dimtag.live{border-color:#E3A64B;color:#EFC98A}
.home{flex:1;min-height:0;padding:20px 132px;overflow:hidden}
nav.tabs{display:flex;width:auto;border:0;padding:0;align-self:stretch;margin-left:8px}
nav.tabs button{width:auto;height:44px;padding:0 14px;font-size:13px}
nav.tabs button[aria-current]{background:none;box-shadow:inset 0 -2px 0 #E3A64B}
.resume{display:flex;gap:20px;align-items:center;background:#161D27;border:1px solid #2C3747}
.resume .big{width:256px;height:144px;background-size:330px 206px;background-position:-42px -30px}
.resume h1{font:600 20px/28px "Hanken Grotesk",sans-serif;margin-top:4px}.resume .btn{margin-top:12px}
.make{display:flex;align-items:center;gap:8px;margin:20px 0 10px}
.make h2{font:600 16px/24px "Hanken Grotesk",sans-serif}.make .find{margin:0;height:32px}
.list{border:1px solid #2C3747;background:#161D27}
.doc{display:grid;grid-template-columns:76px 1.4fr 1.6fr 120px 40px;align-items:center;height:60px;padding:0 8px 0 10px;border-top:1px solid #2C3747}
.doc.top{height:28px;border-top:0;color:#9DAABA}.doc.fold2{height:40px}
.pic{width:64px;height:46px;background-size:112px 70px;background-position:-24px -12px;border:1px solid #2C3747}
.fic{color:#9DAABA;padding-left:22px}
.dn{color:#DDE4EB;text-decoration:none;font-weight:600;font-size:13px}
</style>`;
