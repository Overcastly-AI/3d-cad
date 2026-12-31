/**
 *   node docs/design/timeline/build.mjs --shots [--only=A,B]
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { css, kit } from "../compact/kit.mjs";
import { color as c, glyph, publish, viewport } from "../compact/lib.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const steps = JSON.parse(readFileSync(join(here, "steps.json"), "utf8"));
const k = kit(glyph);
const { frame, top, tree, group, row, item, sep, menu, ic, step, handle, strip } = k;
const CUT = viewport.blendPreview.concave;

// --- the two parts ----------------------------------------------------------
const few = steps.small;
const many = steps.big;
const AT = 21;
/** Folders of the long part: [name, first step, step after the last]. */
const RUNS = [
  ["Casting", 0, 5],
  ["Bearing bores", 5, 15],
  ["Cover bolts", 15, 17],
  ["Mounting feet", 17, 25],
  ["Ribs", 25, 30],
  [null, 30, 34],
  ["Ports", 34, 37],
  ["Lifting", 37, 39],
  [null, 39, 40],
];
const folderOf = (i) => RUNS.find(([, a, b]) => i >= a && i < b)[0];
const number = (n) => Math.abs(n).toLocaleString("en-US");
const did = (s) => {
  const mm = `${s.d} mm`;
  if (s.type === "datum") return `Plane, ${mm} offset`;
  if (s.type === "sketch") return "Sketch, used by 2 steps";
  if (s.type === "fillet") return `Fillet, ${mm} radius`;
  return `Extrude ${mm}, ${s.op === "cut" ? "cut" : "add"}`;
};
const effect = (s) =>
  s.status === "suppressed"
    ? "Suppressed: skipped"
    : s.status === "error"
      ? "Failed when last built"
      : s.dv > 0
        ? `Adds ${number(s.dv)} mm³`
        : s.dv < 0
          ? `Removes ${number(s.dv)} mm³`
          : "Does not change the body";

const card = (list, i, { x, foot = "", wide = false, bottom = 40 }) => {
  const s = list[i];
  const part = list === few ? "small" : "big";
  let n = i;
  while (!existsSync(join(here, `assets/step-${part}-${n}.png`))) n -= 1;
  return `<div class="card${wide ? " wide" : ""}" role="tooltip" style="left:${x}px;bottom:${bottom}px"><img src="assets/step-${part}-${n}.png" alt="The part after ${s.name}"><div class="ct2"><b>${s.name}</b><div>${did(s)}</div><div class="${s.dv < 0 ? "minus" : s.dv > 0 ? "" : "dim"}">${effect(s)}</div><div class="dim">Step ${i + 1} of ${list.length}${list === many && folderOf(i) ? `, ${folderOf(i)}` : ""}</div>${foot ? `<div class="foot2">${foot}</div>` : ""}</div></div>`;
};

/** The same card in words alone: the shape itself is in the view. */
const words = (i, x) => {
  const s = many[i];
  return `<div class="card words" role="tooltip" style="left:${x}px;bottom:40px"><div class="ct2"><b>${s.name}</b><div>${did(s)}</div><div class="${s.dv < 0 ? "minus" : "plus"}">${effect(s)}</div><div class="dim">Step ${i + 1} of ${many.length}, ${folderOf(i)}</div></div></div>`;
};

// --- frame parts ------------------------------------------------------------
const issue = "";
const longPanel = k.panel("Part", "Gearbox housing", [
  k.material("Aluminum 6061", "2,700 kg/m³"),
  k.mass("2.3525", "kg"),
  k.kv("Size", "280 × 150 × 86", "mm"),
  k.kv("Volume", "871,314.71", "mm³"),
  k.kv("Surface area", "185,038.61", "mm²"),
  k.fold("Details"),
  `<div class="note2">Rolled back to step ${AT} of ${many.length}</div>`,
]);
const smallTop = top({ name: "Motor mount bracket", sets: k.part(2), small: true });
const longTop = top({
  name: "Gearbox housing",
  sets: k.part(2),
  small: true,
  out: k.output({ partial: true }),
});
const featureRow = (s, o = {}) =>
  row(s.type, s.name, {
    level: 2,
    ...(s.type === "extrude" ? { open: false } : {}),
    ...(s.status === "error"
      ? { bad: true, end: `<span class="flagc">${ic("Hazard", 14)}</span>` }
      : s.status === "suppressed"
        ? { off: true, end: '<span class="dim">Suppressed</span>' }
        : {}),
    ...o,
  });
const smallHead = [
  group("Origin", { open: false }),
  group("Bodies", { open: false, count: 1 }),
  group("Features", { count: 8 }),
];
const smallTree = (extra = "") =>
  tree("Motor mount bracket", [...smallHead, ...few.map((s) => featureRow(s)), extra]);
/** `bar`: what stands between built and not built. */
const longTree = (openRuns, bar) => {
  const out = [
    group("Origin", { open: false }),
    group("Bodies", { open: false, count: 1 }),
    group("Features", { count: 40 }),
  ];
  const after = [];
  for (const [name, a, b] of RUNS) {
    const into = a >= AT ? after : out;
    const lone = name === null;
    if (!lone)
      into.push(
        row("Folder", name, { level: 2, open: openRuns.includes(name), count: b - a }),
      );
    if (lone || openRuns.includes(name))
      for (let i = a; i < b; i += 1) {
        const target = i >= AT ? after : out;
        target.push(featureRow(many[i], { level: lone ? 2 : 3 }));
      }
  }
  return tree(
    "Gearbox housing",
    [...out, bar, `<div class="later">${after.join("")}</div>`],
    issue,
  );
};
const quietBar = `<div class="line2" role="separator"><span>Rolled back here</span></div>`;

// --- A: the slim strip --------------------------------------------------------
/** A folder: closed it is a name and a count, open its steps follow. */
const run = (name, inner, count, open) =>
  name === null
    ? inner
    : `<div class="fold2">${`<button class="fn" aria-expanded="${open}">${ic(open ? "CaretDown" : "Right", 10)}${name}${open ? "" : `<span class="ct">${count}</span>`}</button>`}${open ? inner : ""}</div>`;
const longStrip = ({ at = AT, open, mark = {}, ghostAt = -1, gap = -1, blocked = -1 }) => {
  const one = (i) =>
    (i === gap ? '<i class="land"></i>' : "") +
    step(many[i], `${mark[i] ?? ""}${i <= blocked ? " no" : ""}`) +
    (i === ghostAt - 1 ? '<i class="was"></i>' : "");
  const some = (a, b) => Array.from({ length: b - a }, (_, n) => one(a + n)).join("");
  let before = "";
  let after = "";
  for (const [name, a, b] of RUNS) {
    const isOpen = open.includes(name);
    const shut = blocked >= b - 1 ? " shut" : "";
    const seg = (x, y) =>
      run(name, some(x, y), b - a, isOpen).replace('"fold2"', `"fold2${shut}"`);
    if (b <= at) before += seg(a, b);
    else if (a >= at) after += seg(a, b);
    else {
      before += seg(a, at);
      after += `<div class="fold2 rest">${some(at, b)}</div>`;
    }
  }
  return strip(
    `${before}${handle(at, many.length)}<div class="after">${after}</div>`,
  );
};
const near = ["Cover bolts", "Mounting feet", "Ribs"];

// --- C: the scrubber ------------------------------------------------------------
const scrub = (list, at, runs, width, hover = -1) => {
  const w = width / list.length;
  const tall = (dv) => (dv === 0 ? 0 : 3 + 7 * Math.min(1, Math.max(0, (Math.log10(Math.abs(dv)) - 2) / 4)));
  const ticks = list
    .map((s, i) => {
      const h = tall(s.dv);
      const x = (i + 0.5) * w;
      const kind = s.status === "error" ? "bad" : s.status !== "ok" ? "off" : h === 0 ? "ref" : s.dv > 0 ? "up" : "dn";
      const [y, hh] =
        kind === "up" ? [12 - h, h] : kind === "dn" ? [13, h] : kind === "bad" ? [3, 19] : [10, 5];
      return `<i class="tk ${kind}${i >= at ? " late" : ""}${i === hover ? " hot" : ""}" style="left:${(x - 2).toFixed(1)}px;top:${y.toFixed(1)}px;height:${hh.toFixed(1)}px"></i>`;
    })
    .join("");
  const segs = runs
    .map(([name, a, b], n) =>
      `<div class="seg2${n % 2 ? " alt" : ""}${name ? "" : " none"}" style="left:${a * w}px;width:${(b - a) * w}px">${name ?? ""}</div>`,
    )
    .join("");
  const x = at * w;
  return `<div class="scrub" style="width:${width}px" role="slider" tabindex="0" aria-label="Built up to" aria-valuemin="0" aria-valuemax="${list.length}" aria-valuenow="${at}">${segs}<div class="base" style="width:${x}px"></div><div class="base late" style="left:${x}px;right:0"></div>${ticks}${at < list.length ? `<div class="shade" style="left:${x}px;right:0"></div>` : ""}<div class="knob" style="left:${x}px"><span>${at}</span></div></div>`;
};
const play = `<div class="keys" role="toolbar" aria-label="Build steps">${[
  ['<path d="M7 5 L19 12 L7 19 Z" fill="currentColor"/>', "Play the build (Space)"],
  ['<path d="M16 6 L8 12 L16 18 Z"/>', "One step back ([)"],
  ['<path d="M8 6 L16 12 L8 18 Z"/>', "One step forward (])"],
]
  .map(([d, label]) => `<button aria-label="${label}" title="${label}">${k.svg(d, 15)}</button>`)
  .join("")}</div>`;
const scrubStrip = (inner, count) =>
  `<div class="strip tallstrip" role="group" aria-label="Timeline">${play}<div class="way" data-scrolls style="padding:0 12px">${inner}</div><div class="total">${count}</div></div>`;

// --- B: the bar in the list -------------------------------------------------------
const listBar = (at, count) =>
  `<div class="rbar${at === count ? " end" : ""}" role="slider" tabindex="0" aria-label="Built up to" aria-valuenow="${at}"><span class="grip"></span><span>${at === count ? "Built to the end" : `Built to here, ${at} of ${count}`}</span><span class="grow"></span>${at === count ? "" : `<button aria-label="One step back" title="One step back ([)">${k.svg('<path d="M6 15 L12 9 L18 15"/>', 14, 2)}</button><button aria-label="One step forward" title="One step forward (])">${k.svg('<path d="M6 9 L12 15 L18 9"/>', 14, 2)}</button><button aria-label="To the end" title="To the end (Shift+])">${k.svg('<path d="M6 6 L12 12 L18 6 M6 18 H18"/>', 14, 2)}</button>`}</div>`;

const more = `
.shapes{display:flex;gap:24px;padding:16px 24px} .shapes section{position:relative;width:1100px} .shapes h2{font:600 22px/32px "Hanken Grotesk",sans-serif;margin-bottom:12px} .shapes h2 span{font-weight:400;color:${c.gauge};margin-left:14px} .shapes .view{height:700px;background-size:1100px 700px} .shapes .strip{overflow:hidden}
.card.words{width:auto;padding:8px 12px} .card .plus{color:${c.brass}}
.ov{display:flex;gap:24px;padding:20px 24px} .ov>div{width:768px} .ov h2{font:600 22px/32px "Hanken Grotesk",sans-serif;margin-bottom:12px} .ov h2 b{display:inline-block;width:32px;margin-right:12px;text-align:center;background:${c.brass};color:${c.carbide};border-radius:2px} .ov h2 span{font-weight:400;color:${c.gauge};margin-left:12px} .ov img{width:768px;height:480px;border:1px solid ${c.hairline}}
.zoom{margin-top:16px;width:768px;height:420px;border:1px solid ${c.etch};background-size:1440px 900px}
.card{position:absolute;z-index:8;display:flex;gap:10px;width:330px;padding:8px;background:${c.anvil};border:1px solid ${c.etch};box-shadow:0 8px 24px ${c.carbide};transform:translateX(-50%)}
.card::after{content:"";position:absolute;left:50%;bottom:-6px;width:10px;height:10px;background:${c.anvil};border:solid ${c.etch};border-width:0 1px 1px 0;transform:translateX(-50%) rotate(45deg)}
.card img{width:128px;height:104px;object-fit:cover;background:${c.carbide};flex:none}
.card.wide{width:400px} .card.wide img{width:192px;height:156px}
.card b{display:block;font-weight:600;font-size:13px;line-height:18px;margin-bottom:2px} .card .minus{color:${CUT}} .ct2{line-height:18px;white-space:nowrap}
.foot2{border-top:1px solid ${c.hairline};margin-top:6px;padding-top:4px;color:${c.brassHover};white-space:normal;line-height:16px}
.later{background:repeating-linear-gradient(135deg,transparent 0 5px,${c.hairline}80 5px 6px)} .later .row:not(.bad) .nm,.later .row .ic,.later .row .ct{color:${c.gauge}} .later .row.bad .ic{color:${c.flag}}
.line2{height:20px;display:flex;align-items:center;padding-left:26px;color:${c.gauge};border-top:1px solid ${c.brass}}
.rbar{display:flex;align-items:center;height:26px;background:${c.brass};color:${c.carbide};font-weight:600;padding:0 2px 0 8px;position:relative;margin:1px 0;border-radius:0;z-index:2}
.rbar .grip{width:10px;height:8px;border:solid ${c.carbide};border-width:1.5px 0;margin-right:8px} .rbar button{width:26px;height:26px;display:flex;align-items:center;justify-content:center}
.rbar.end{background:none;color:${c.brass};box-shadow:inset 0 0 0 1px ${c.brass};margin:3px 4px 2px} .rbar.end .grip{border-color:${c.brass}}

.was{width:6px;height:25px;margin:0 2px;border:1px dashed ${c.brass};flex:none}
.land{width:3px;height:31px;margin:0 1px;background:${c.brassHover};flex:none;position:relative} .land::before{content:"";position:absolute;left:-4px;top:-5px;border:5.5px solid transparent;border-top-color:${c.brassHover};border-bottom:0}
.sp.no,.fold2.shut{background:repeating-linear-gradient(135deg,${c.flag}40 0 3px,transparent 3px 6px)} .sp.no{color:${c.etch}} .fold2.shut .fn,.fold2.shut .sp{color:${c.gauge}} .fold2.shut .sp{background:none}
.sp.from{opacity:.45;outline:1px dashed ${c.gauge};outline-offset:-3px}
.lift{position:absolute;z-index:9;display:flex;align-items:center;gap:7px;height:28px;padding:0 10px 0 8px;background:${c.hairline};border:1px solid ${c.brass};box-shadow:0 6px 16px ${c.carbide};font-weight:500;color:${c.mist}} .lift svg{color:${CUT}}
.why2{position:absolute;z-index:8;width:236px;padding:7px 10px;background:${c.anvil};border:1px solid ${c.flag};transform:translateX(-50%)}
.hand.drag{background:${c.brassHover};box-shadow:0 0 0 3px ${c.brass}55}
.tallstrip{height:40px} .tallstrip .keys button{height:39px}
.scrub{position:relative;height:39px;flex:none} .base{position:absolute;left:0;top:12px;height:1px;background:${c.gauge}} .base.late{background:${c.etch}}
.tk{position:absolute;width:4px;background:${c.aluminum}} .tk.dn{background:${CUT}} .tk.ref{background:${c.gauge};width:5px;border-radius:9px} .tk.off{width:6px;margin-left:-1px;height:6px!important;background:none;border:1px solid ${c.gauge};border-radius:9px} .tk.bad{background:${c.flag};width:6px;margin-left:-1px} .tk.late:not(.bad):not(.off){opacity:.5} .tk.hot{outline:3px solid ${c.brass}66}
.seg2{position:absolute;top:0;height:39px;padding:24px 0 0 2px;letter-spacing:-.01em;font-weight:500;line-height:14px;color:${c.mist};white-space:nowrap;border-left:1px solid ${c.hairline};background:${c.carbide}} .seg2.none{background:none} .seg2.none+.seg2{border-left:1px solid ${c.hairline}}
.shade{position:absolute;top:0;height:23px;background:repeating-linear-gradient(135deg,transparent 0 5px,${c.hairline}99 5px 6px)}
.knob{position:absolute;top:-7px;height:46px;width:3px;margin-left:-1.5px;background:${c.brass};z-index:2} .knob span{position:absolute;top:0;left:50%;transform:translateX(-50%);min-width:26px;height:20px;padding:0 6px;background:${c.brass};border-radius:2px;color:${c.carbide};font:400 12px/20px "Fragment Mono",monospace;text-align:center}
.total{margin-left:auto;padding:0 12px;font:400 12px/39px "Fragment Mono",monospace;color:${c.gauge};white-space:nowrap}
`;

const small = (o) => frame({ header: smallTop, plate: "small.jpg", left: smallTree(), right: k.smallPanel, ...o });
const long = (o) => frame({ header: longTop, plate: "big.jpg", left: longTree(near.slice(1, 2), quietBar), right: longPanel, ...o });
const fewStrip = (mark = {}) => strip(few.map((s, i) => step(s, mark[i] ?? "")).join("") + handle(8, 8), { atEnd: true });
/** Where the marks land, measured from the pages, for the cards over them. */
const X = { hover: 620, drag: 555, menu: 645, gap: 513, wall: 398 };

const fewScrub = scrubStrip(scrub(few, 8, [[null, 0, 8]], 8 * 40), "8 steps");
const manyScrub = scrubStrip(scrub(many, AT, RUNS, 1262, 12), "40 steps");
const sx = (i) => 90 + 12 + (i + 0.5) * (1262 / 40) - 4;

const page = (file, title, body, sizes) => ({ file, title, body, sizes });
await publish(
  here,
  [
    page("A-1-few", "A, slim strip: 8 steps", small({ time: fewStrip() })),
    page("A-2-many", "A, slim strip: 40 steps, rolled back", long({ time: longStrip({ open: near }) })),
    page("A-3-hover", "A: pointing at a step", long({ time: longStrip({ open: near, mark: { 18: "hot" } }), over: card(many, 18, { x: X.hover }) + k.pointer(X.hover - 2, 882) })),
    page("A-4-drag-handle", "A: dragging the handle", long({ time: longStrip({ at: 13, open: ["Bearing bores", "Mounting feet"], ghostAt: AT }).replace('class="hand"', 'class="hand drag"'), over: card(many, 12, { x: X.drag, foot: "Let go to build to here. Esc puts it back." }) + k.pointer(X.drag + 22, 884) })),
    page("A-5-menu", "A: right-click a step", long({ time: longStrip({ open: near, mark: { 19: "sel" } }), over: menu("Foot front right", `left:${X.menu}px;bottom:36px;width:236px`, [k.who("extrude", "Foot front right", "Step 20"), item("Edit", { keys: "Enter" }), item("Rename", { keys: "F2" }), sep, item("Roll back to here", { sel: true }), item("Roll to end", { keys: "Shift+]" }), item("Suppress"), sep, item("Show sketch"), item("Show what uses it"), item("Move earlier", { keys: "Alt+←" }), item("Move later", { keys: "Alt+→" }), item("Move to folder", { more: true }), sep, item("Delete", { keys: "Del", danger: true })]) + k.pointer(X.menu + 150, 606) })),
    page("A-6-move", "A: dragging a step to a new place", long({ time: longStrip({ open: ["Bearing bores", "Mounting feet"], mark: { 10: "from" }, gap: 13, blocked: 8 }), over: `<div class="lift" style="left:${X.gap - 20}px;bottom:44px">${ic("extrude")}Input shaft bore, after Idler shaft bore</div><div class="why2" style="left:${X.wall - 110}px;bottom:44px"><b style="font-weight:600;color:${c.flag}">Not before Seat plane.</b> The sketch of Input shaft bore is on that plane.</div>${k.pointer(X.gap - 2, 878)}` })),
    page("B-1-few", "B, no strip: 8 steps", `<div class="B">${frame({ header: smallTop, plate: "small-tall.jpg", left: smallTree(listBar(8, 8)), right: k.smallPanel })}</div>`),
    page("B-2-many", "B, no strip: 40 steps, rolled back", `<div class="B">${frame({ header: longTop, plate: "big-tall.jpg", left: longTree(["Cover bolts", "Mounting feet"], listBar(AT, 40)), right: longPanel })}</div>`),
    page("C-1-few", "C, scrubber: 8 steps", small({ time: fewScrub })),
    page("C-2-many", "C, scrubber: 40 steps, pointing at one", long({ time: manyScrub, over: card(many, 12, { x: sx(12), wide: true, bottom: 50 }) + k.pointer(sx(12), 876) })),
    page(
      "A-7-shape",
      "A: resting on a step shows the part before it",
      `<div class="shapes">${[
        ["cut", 4, ["Casting"], 302, "Resting on a step that cuts", "The outline is the part before it. Blue is what it cut."],
        ["add", 19, ["Mounting feet"], 608, "Resting on a step that adds", "The outline is the part before it. Brass is what it added."],
      ]
        .map(
          ([kind, i, open, x, h, note]) =>
            `<section><h2>${h}<span>${note}</span></h2><div class="view" style="background-image:url(assets/hover-${kind}.png),url(assets/hover-now.jpg)"></div>${longStrip({ open, mark: { [i]: "hot" } })}${words(i, x)}${k.pointer(x - 2, 752)}</section>`,
        )
        .join("")}</div>`,
      [[2272, 830]],
    ),
    page(
      "overview",
      "All three on the long part",
      `<div class="ov">${[
        ["A", "Slim strip", "A-2-many", "62% 100%", "recommended"],
        ["B", "Bar in the feature list, no strip", "B-2-many", "0 43%", ""],
        ["C", "Scrubber", "C-2-many", "38% 100%", ""],
      ]
        .map(
          ([l, n, f, pos, tag]) =>
            `<div><h2><b>${l}</b>${n}${tag ? `<span>${tag}</span>` : ""}</h2><img src="shots/${f}.jpg" alt="${n}, whole screen"><div class="zoom" style="background-image:url(shots/${f}.jpg);background-position:${pos}"></div></div>`,
        )
        .join("")}</div>`,
      [[2400, 1020]],
    ),
  ],
  css(c, viewport) + more,
);
