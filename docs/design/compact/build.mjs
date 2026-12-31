/**
 *   node docs/design/compact/build.mjs --shots [--only=1,2]
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { css, kit } from "./kit.mjs";
import { color, glyph, publish, viewport } from "./lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const steps = JSON.parse(readFileSync(join(here, "../timeline/steps.json"), "utf8"));
const k = kit(glyph);
const { frame, top, tree, group, row, item, sep, menu } = k;

const name = "Motor mount bracket";
const smallTree = tree(name, [
  group("Origin", { open: false }),
  group("Bodies", { count: 1 }),
  row("Part", "Body 1", { level: 2, end: '<span class="dim">Aluminum 6061</span>' }),
  group("Features", { count: 8 }),
  ...steps.small.map((s) =>
    row(s.type, s.name, s.type === "fillet" ? { level: 2 } : { level: 2, open: false }),
  ),
]);
const time = k.smallStrip(steps.small);
const partTop = (o = {}) =>
  top({ name, sets: k.part(o.words ?? 2), out: k.output(o), small: true });
const part = (o) => frame({ left: smallTree, time, ...o });
const open = k.drawer([k.exports({}), k.render()]);

const asmTree = tree("Conveyor drive", [
  group("Origin", { open: false }),
  group("Components", { count: 91 }),
  ...[
    ["Part", "Base plate", {}],
    ["Part", "Base rail", { open: false, times: 2 }],
    ["Assembly", "Motor", { open: false, count: 7 }],
    ["Assembly", "Gearbox", { open: false, count: 17 }],
    ["Part", "Pillow block", { open: false, times: 2 }],
    ["Part", "Jaw coupling", { open: false, times: 2 }],
    ["Part", "Line shaft", {}],
    ["Part", "Chain sprocket", {}],
  ].map(([icon, n, o]) => row(icon, n, { level: 2, pin: true, ...o })),
  row("Folder", "Fasteners", { level: 2, open: false, count: 80 }),
  group("Joints", { open: false, count: 80 }),
]);

const settings = `<div class="scrim" style="background:#0F141A80"><div class="dialog" role="dialog" aria-modal="true" aria-label="Settings" style="width:640px"><div class="dh" style="height:40px;padding:0 6px 0 16px"><h1 style="font-size:14px">Settings</h1><span class="grow"></span><button class="sq" aria-label="Close">${k.ic("Close", 14)}</button></div><div class="db"><nav aria-label="Settings" style="width:176px"><div class="eb" style="padding:6px 16px 4px">This document</div><button aria-current="page" style="padding:0 16px">Units</button><div class="eb" style="padding:14px 16px 4px">You</div>${["Preferences", "Add-ons", "Keyboard shortcuts"].map((n) => `<button style="padding:0 16px">${n}</button>`).join("")}</nav><div class="dc" style="padding:10px 20px 16px"><div style="font:600 14px/20px 'Hanken Grotesk'">Units of ${name}</div><p class="dim" style="margin-bottom:4px">Changes how values are shown. The model keeps its size. Everyone who opens this document sees it.</p>${k.line("Length", k.pick("Length", ["mm", "cm", "m", "in", "ft"], "mm").replaceAll("<button", '<button style="min-width:44px"'))}${k.line("Mass", k.pick("Mass", ["Automatic", "g", "kg", "oz", "lb"], "Automatic").replaceAll("<button", '<button style="min-width:40px"'))}${k.line("Decimal places", k.drop("Decimal places", "Automatic"))}<div class="kv" style="padding:0;min-height:36px"><span class="k">Size now reads</span><span class="v">100 × 60 × 70</span><span class="u">mm</span></div><div class="dim" style="border-top:1px solid ${color.hairline};padding-top:10px">New documents start in mm. <button class="link" style="padding:0">Change that in Preferences</button></div></div></div></div></div>`;

const fits = [
  ["Part, 1440 wide", 1440, top({ name, sets: k.part(2), small: true })],
  ["Part, 1280 wide", 1280, top({ name, sets: k.part(1), small: true })],
  ["Part with the Construction add-on, 1280 wide", 1280, top({ name, sets: [...k.part(0, true), k.addon], small: true })],
  ["Sketch, 1440 wide", 1440, top({ name, sets: k.sketch(1), small: true })],
  ["Sketch, 1280 wide", 1280, top({ name, sets: k.sketch(0), small: true })],
  ["A command is open, 1280 wide", 1280, top({ name, sets: k.command("Extrude"), small: true })],
  ["Assembly, 1280 wide", 1280, top({ name: "Conveyor drive", sets: k.assembly(1), back: "Assemblies" })],
  ["Drawing, 1280 wide", 1280, top({ name, sets: k.drawing(), back: "Drawings" })],
];

const RENDER = { percent: 10, text: "Pass 4 of 32, about 20 s left" };
const page = (file, title, body, sizes) => ({ file, title, body, sizes });
await publish(
  here,
  [
    page("1-compact", "The compact frame, drawer closed", part({ header: partTop(), plate: "small.jpg", right: k.smallPanel })),
    page("2-drawer-open", "The Output drawer, open on a part", part({ header: partTop({ open: true }), plate: "small-dock.jpg", width: 1152, drawer: open })),
    page("3-picture-under-way", "A picture under way", frame({ header: partTop({ open: true }), plate: "render-dock.jpg", width: 1152, bare: true, time, drawer: k.drawer([k.exports({}), k.render({ under: { percent: RENDER.percent, text: RENDER.text } })]) })),
    page("4-drawer-1280", "The Output drawer at 1280", part({ header: partTop({ open: true, words: 1, small: true }), plate: "small-dock-1280.jpg", width: 992, drawer: open }), [[1280, 800]]),
    page("5-drawer-assembly", "The Output drawer on an assembly", frame({ header: top({ name: "Conveyor drive", sets: k.assembly(1), back: "Assemblies", out: k.output({ open: true }) }), plate: "asm-dock.jpg", width: 1152, left: asmTree, drawer: open })),
    page("6-drawer-drawing", "The Output drawer on a drawing", frame({ header: top({ name, sets: k.drawing(), back: "Drawings", out: k.output({ open: true }) }), plate: "drawing.jpg", bare: true, drawer: k.drawer([k.exports({ kind: "sheet", lastUsed: "PDF" })]) }).replace('class="stage" style="', 'class="stage" style="background-position:0 -80px;')),
    page("6b-drawer-partial", "The Output drawer on a rolled-back part", frame({ header: top({ name: "Gearbox housing", sets: k.part(2), small: true, out: k.output({ open: true, partial: true }) }), plate: "big-dock.jpg", width: 1152, left: tree("Gearbox housing", [group("Origin", { open: false }), group("Bodies", { open: false, count: 1 }), group("Features", { open: false, count: 40 })]), time: k.strip([...steps.big.slice(0, 21).map((s) => k.step(s)), k.handle(21, 40), `<div class="after">${steps.big.slice(21, 40).map((s) => k.step(s)).join("")}</div>`].join("")), drawer: k.drawer([k.exports({ warn: `<div class="warn"><b>Partial.</b> The part is rolled back to Foot bolt front right, so a file leaves out the last 19 steps.<button>Roll to end</button></div>` }), k.render()]) })),
    page("7-name-menu", "The menu on the document's name", part({ header: partTop(), plate: "small.jpg", right: k.smallPanel, over: menu("Document", "left:40px;top:38px;width:220px", [item("Rename"), item("Document settings", { note: "Units: mm", sel: true }), sep, item("Save a version", { keys: "Ctrl+S" }), item("Versions"), item("Save a .loft copy"), sep, item("Make a drawing"), item("Duplicate")]) + k.pointer(168, 86) })),
    page("8-units", "The Units page", part({ header: partTop(), plate: "small.jpg", right: k.smallPanel, over: settings })),
    page("9-one-row", "Does one row fit?", `<div style="padding:16px 0">${fits.map(([l, w, h]) => `<div style="height:20px;padding-left:12px" class="dim">${l}</div><div style="width:${w}px;margin-bottom:22px;border-right:1px solid ${color.etch}">${h}</div>`).join("")}</div>`, [[1440, 700]]),
  ],
  css(color, viewport),
);
