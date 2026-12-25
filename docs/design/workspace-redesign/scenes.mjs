/** What each mock-up holds. Names and numbers are from real saved documents. */
import { kit } from "./kit.mjs";

export function scenes(glyph) {
  const k = kit(glyph);
  const { frame, tree, row, group, panel, kv, material, mass, fold } = k;

  const smallTree = (selected) =>
    tree("Motor mount bracket", [
      group("Origin", { open: false }),
      group("Bodies", { count: 1 }),
      row("Part", "Body 1", { level: 2 }),
      group("Features", { count: 5 }),
      row("extrude", "Base", { level: 2, open: false }),
      row("extrude", "Upright", {
        level: 2,
        open: false,
        sel: selected === "Upright",
      }),
      row("extrude", "Motor mount", { level: 2, open: true }),
      row("sketch", "Motor face sketch", { level: 3, sub: true }),
      row("extrude", "Bolt slots", { level: 2, open: false }),
      row("fillet", "Corner rounds", { level: 2 }),
    ]);
  const smallTime = k.timeline("5 of 5", [
    ["extrude", "Base"],
    ["extrude", "Upright"],
    ["extrude", "Motor mount"],
    ["extrude", "Bolt slots"],
    ["fillet", "Corner rounds"],
  ]);

  const small = frame({
    drawer: "Parts",
    name: "Motor mount bracket",
    band: k.partBand(),
    plate: "small",
    left: smallTree(),
    right: panel("Part", "Motor mount bracket", [
      material("Aluminum 6061", "2,700 kg/m³"),
      mass("237.3", "g"),
      kv("Size", "100 × 60 × 70", "mm"),
      kv("Volume", "87,888", "mm³"),
      kv("Surface area", "27,436", "mm²"),
      fold("Details"),
    ]),
    time: smallTime,
  });

  const pin = { pin: true };
  const asmTree = tree("Conveyor drive", [
    group("Origin", { open: false }),
    group("Components", { count: 113 }),
    row("Part", "Base plate", { level: 2, ...pin }),
    row("Part", "Base rail", { level: 2, open: false, times: 2, ...pin }),
    row("Assembly", "Motor", { level: 2, open: false, count: 7, ...pin }),
    row("Assembly", "Gearbox", { level: 2, open: true, count: 17, ...pin }),
    row("Part", "Gearbox case", { level: 3 }),
    row("Part", "Gearbox cover", { level: 3 }),
    row("Part", "Output shaft", { level: 3 }),
    row("Part", "Gear 40T", { level: 3 }),
    row("Part", "Pinion 20T", { level: 3, hidden: true }),
    row("Part", "Bearing 6202", { level: 3, open: false, times: 2 }),
    row("Fastener", "ISO 4762 M6 x 20", { level: 3, open: false, times: 10 }),
    row("Part", "Pillow block", { level: 2, open: true, times: 2, ...pin }),
    row("Part", "Pillow block <1>", { level: 3, ...pin }),
    row("Part", "Pillow block <2>", { level: 3, ...pin }),
    row("Part", "Jaw coupling", { level: 2, open: false, times: 2, ...pin }),
    row("Part", "Line shaft", { level: 2, ...pin }),
    row("Part", "Chain sprocket", { level: 2, ...pin }),
    row("Folder", "Fasteners", { level: 2, open: true, count: 80 }),
    row("Fastener", "ISO 4017 M10 x 50", { level: 3, open: false, times: 12 }),
    row("Fastener", "ISO 4017 M10 x 60", { level: 3, open: false, times: 8 }),
    row("Fastener", "ISO 7089 M10", { level: 3, open: false, times: 40 }),
    row("Fastener", "ISO 4032 M10", { level: 3, open: false, times: 20 }),
    group("Joints", { open: false, count: 80 }),
  ]);
  const asm = frame({
    drawer: "Assemblies",
    name: "Conveyor drive",
    band: k.assemblyBand(),
    plate: "asm",
    left: asmTree,
    right: panel("Assembly", "Conveyor drive", [
      mass("41.26", "kg"),
      kv("Parts", "113"),
      kv("Different parts", "23"),
      kv("Size", "668 × 260 × 175", "mm"),
      kv("Movement", "None, fully held"),
      fold("Details"),
    ]),
  });

  const pickedParts = {
    drawer: "Assemblies",
    name: "Conveyor drive",
    band: k.assemblyBand(),
    plate: "asmsel",
    left: tree("Conveyor drive", [
      group("Origin", { open: false }),
      group("Components", { count: 113 }),
      row("Part", "Base plate", { level: 2, ...pin }),
      row("Part", "Base rail", { level: 2, open: false, times: 2, ...pin }),
      row("Assembly", "Motor", { level: 2, open: false, count: 7, ...pin }),
      row("Assembly", "Gearbox", { level: 2, open: false, count: 17, ...pin }),
      row("Part", "Pillow block", { level: 2, open: true, times: 2, ...pin }),
      row("Part", "Pillow block <1>", { level: 3, ...pin }),
      row("Part", "Pillow block <2>", { level: 3, ...pin, sel: true }),
      row("Part", "Jaw coupling", { level: 2, open: false, times: 2, ...pin }),
      row("Part", "Line shaft", { level: 2, ...pin }),
      row("Part", "Chain sprocket", { level: 2, ...pin }),
      row("Folder", "Fasteners", { level: 2, open: false, count: 80 }),
      group("Joints", { open: false, count: 80 }),
    ]),
    right: panel(
      "Component",
      "Pillow block &lt;2&gt;",
      [
        material("Steel (AISI 1018)", "7,870 kg/m³", "steel"),
        mass("1.265", "kg"),
        kv("Position", "290, 0, 16", "mm"),
        `<div class="kv"><span class="k">Show as</span>${k.pick("Show as", ["Solid", "Ghost", "Hidden"], "Solid")}</div>`,
        `<div class="acts"><button class="btn">Open part</button><button class="btn">Edit in place</button></div>`,
      ],
      k.partFoot("41.26 kg", "Whole assembly"),
    ),
  };
  const picked = frame(pickedParts);

  const faceParts = {
    drawer: "Parts",
    name: "Motor mount bracket",
    band: k.partBand(),
    plate: "face",
    left: smallTree("Upright"),
    right: panel(
      "Face",
      "Flat face",
      [
        kv("Area", "5,026", "mm²"),
        `<div class="kv"><span class="k">Made by</span>${k.link("Upright")}</div>`,
        material("Same as the part", "Aluminum 6061").replace(
          "Material:",
          "Appearance of this face:",
        ),
        `<div class="acts"><button class="btn">${k.ic("sketch", 14)}Sketch here</button><button class="btn">${k.ic("hole", 14)}Hole</button></div>`,
      ],
      k.partFoot("237.3 g"),
    ),
    time: smallTime,
  };
  const face = frame(faceParts);

  // --- 60 features -----------------------------------------------------------
  const ex = (name) => ["extrude", name];
  const shafts = ["Input", "Idler", "Output"];
  const feet = ["front left", "front right", "rear left", "rear right"];
  const long = frame({
    drawer: "Parts",
    name: "Gearbox housing",
    band: k.partBand(),
    plate: "big",
    exporting: `<button class="btn flag" aria-label="Export a partial part"><span class="mark">${k.ic("Hazard", 14)}</span>Export partial${k.ic("CaretDown", 12)}</button>`,
    left: tree(
      "Gearbox housing",
      [
        group("Origin", { open: false }),
        group("Bodies", { open: false, count: 1 }),
        group("Features", { count: 34 }),
        row("Folder", "Casting", { level: 2, open: false, count: 5 }),
        row("Folder", "Bearing bores", { level: 2, open: true, count: 10 }),
        row("sketch", "Bearing boss layout", {
          level: 3,
          end: `<span class="shared" title="Used by Bearing bosses and Outer bosses">${k.ic("Shared", 13)}2</span>`,
        }),
        row("extrude", "Bearing bosses", { level: 3 }),
        row("extrude", "Outer bosses", { level: 3 }),
        row("datum", "Seat plane", { level: 3 }),
        ...shafts.flatMap((n) => [
          row("extrude", `${n} bearing seat`, { level: 3, open: false }),
          row("extrude", `${n} shaft bore`, { level: 3, open: false }),
        ]),
        row("Folder", "Cover bolts", { level: 2, open: false, count: 2 }),
        row("Folder", "Mounting feet", { level: 2, open: false, count: 8 }),
        row("Folder", "Ribs", { level: 2, open: false, count: 5 }),
        row("datum", "Drain boss plane", { level: 2 }),
        row("extrude", "Breather boss", {
          level: 2,
          open: false,
          bad: true,
          end: `<span class="flagc">${k.ic("Hazard", 14)}</span>`,
          after: `<div class="why" style="margin-left:38px">This profile is not closed. Join the ends of its lines so that they form one unbroken loop. <button class="link" style="padding:0;height:24px;margin:-4px 0">Edit sketch</button></div>`,
        }),
        row("fillet", "Outer edge rounds", {
          level: 2,
          off: true,
          end: `<span class="word1">Waiting</span>`,
        }),
        row("extrude", "Level window", { level: 2, open: false }),
      ],
      `<div class="issue" role="status"><b>Breather boss failed.</b> Outer edge rounds waits for it. The part is shown and exported without them.<div class="act">${k.link("Go to Breather boss")}</div></div>`,
    ),
    right: panel("Part", "Gearbox housing", [
      material("Aluminum 6061", "2,700 kg/m³"),
      mass("2.472", "kg"),
      `<div class="caption">Without the 2 features that did not build</div>`,
      kv("Size", "280 × 150 × 86", "mm"),
      kv("Volume", "915,732", "mm³"),
      kv("Surface area", "197,123", "mm²"),
      fold("Details"),
    ]),
    time: k.marks("34 of 34", [
      {
        name: "Casting",
        items: [
          ex("Flange"),
          ex("Housing"),
          ["fillet", "Casting rounds"],
          ["datum", "Top face plane"],
          ex("Cavity"),
        ],
      },
      {
        name: "Bearing bores",
        items: [
          ["sketch", "Bearing boss layout"],
          ex("Bearing bosses"),
          ex("Outer bosses"),
          ["datum", "Seat plane"],
          ...shafts.flatMap((n) => [
            ex(`${n} bearing seat`),
            ex(`${n} shaft bore`),
          ]),
        ],
      },
      {
        name: "Cover bolts",
        items: [ex("Cover bolt holes"), ex("Dowel holes")],
      },
      {
        name: "Mounting feet",
        items: feet.flatMap((n) => [ex(`Foot ${n}`), ex(`Foot bolt ${n}`)]),
      },
      {
        name: "Ribs",
        items: ["Front 1", "Front 2", "Front 3", "Rear 1", "Rear 2"].map((n) =>
          ex(`${n} rib`),
        ),
      },
      {
        items: [
          ["datum", "Drain boss plane"],
          ["extrude", "Breather boss", "bad"],
          ["fillet", "Outer edge rounds", "wait"],
          ex("Level window"),
        ],
      },
    ]),
  });

  // --- menus, settings, add-ons ---------------------------------------------
  const { item, sep, menu, line, pick, drop, toggle, dialog } = k;
  const smallPanel = panel("Part", "Motor mount bracket", [
    material("Aluminum 6061", "2,700 kg/m³"),
    mass("237.3", "g"),
    kv("Size", "100 × 60 × 70", "mm"),
    kv("Volume", "87,888", "mm³"),
    kv("Surface area", "27,436", "mm²"),
    fold("Details"),
  ]);
  const bracket = (over) =>
    frame({
      drawer: "Parts",
      name: "Motor mount bracket",
      band: k.partBand(),
      plate: "small",
      left: smallTree(),
      right: smallPanel,
      time: smallTime,
      over,
    });
  const menus = bracket(
    menu("Document", "left:190px;top:40px", [
      item("Rename"),
      item("Document settings"),
      sep,
      item("Save a version", { keys: "Ctrl+S" }),
      item("Versions"),
      item("Save a .loft copy"),
      sep,
      item("Make a drawing"),
      item("Duplicate"),
    ]) +
      menu("Export", "right:252px;top:40px;width:264px", [
        item("STEP", { icon: "Step", note: "Other CAD and machine shops" }),
        item("STL", { icon: "Stl", note: "3D printing, shape only" }),
        item("3MF", { icon: "ThreeMf", note: "3D printing, keeps the units" }),
        item("GLB", { icon: "Glb", note: "Viewing and sharing" }),
      ]) +
      menu("Account", "right:12px;top:40px", [
        `<div class="who">engineer@example.com</div>`,
        item("Settings"),
        item("Add-ons"),
        item("Keyboard shortcuts", { keys: "?" }),
        sep,
        item("Sign out"),
      ]),
  );

  const nav = (on) =>
    ["Preferences", "Keyboard shortcuts", "Add-ons", "Account"].map((n) => [
      n,
      n === on,
    ]);
  const speeds = ["Slow", "Standard", "Fast"];
  const settings = bracket(
    dialog({
      title: "Settings",
      scope: "Yours, in every document",
      width: 760,
      height: 592,
      nav: nav("Preferences"),
      body: `<h3>New documents</h3>${line("Length unit", drop("Length unit", "Millimeters"), "Documents you already have keep their own.")}
<h3>View</h3>${line("Scroll to zoom", pick("Scroll to zoom", ["Standard", "Inverted"], "Standard"))}${line("Orbit speed", pick("Orbit speed", speeds, "Standard"))}${line("Pan speed", pick("Pan speed", speeds, "Standard"))}${line("Zoom speed", pick("Zoom speed", speeds, "Standard"))}${line("Open documents in", pick("Open documents in", ["Perspective", "Orthographic"], "Perspective"))}${line("Display style", pick("Display style", ["Automatic", "Realistic", "Shaded"], "Automatic"))}
<h3>Workspace</h3>${line("Group identical components", toggle("Group identical components", true), "Twelve bolts of one size make one row with a count.")}${line("Show the timeline", toggle("Show the timeline", true))}`,
    }),
  );
  const docSettings = bracket(
    dialog({
      title: "Document settings",
      scope: "Motor mount bracket",
      width: 520,
      body: `<h3>Units</h3>${line("Length", drop("Length", "Millimeters"))}${line("Mass", drop("Mass", "Grams"))}${line("Decimal places", drop("Decimal places", "2"), "How values are shown. The model keeps full precision.")}<p class="dim" style="padding-top:14px">Changing units relabels values. It never resizes the model. Everyone who opens this document sees these settings.</p>`,
    }),
  );

  const rightClick = frame({
    drawer: "Parts",
    name: "Motor mount bracket",
    band: k.partBand(),
    plate: "feat",
    left: tree("Motor mount bracket", [
      group("Origin", { open: false }),
      group("Bodies", { count: 1 }),
      row("Part", "Body 1", { level: 2, hov: true }),
      group("Features", { count: 5 }),
      row("extrude", "Base", { level: 2, open: false }),
      row("extrude", "Upright", { level: 2, open: false }),
      row("extrude", "Motor mount", { level: 2, open: true, sel: true }),
      row("sketch", "Motor face sketch", { level: 3, sub: true }),
      row("extrude", "Bolt slots", { level: 2, open: false }),
      row("fillet", "Corner rounds", { level: 2 }),
    ]),
    right: panel(
      "Extrude",
      "Motor mount",
      [
        kv("Operation", "Cut"),
        kv("Distance", "62", "mm"),
        `<div class="kv"><span class="k">Sketch</span>${k.link("Motor face sketch")}</div>`,
        `<div class="acts"><button class="btn">Edit</button></div>`,
      ],
      k.partFoot("237.3 g"),
    ),
    time: smallTime,
    over:
      `<div class="tip" style="left:300px;top:196px">Hide Body 1 <kbd>V</kbd></div>` +
      menu("Motor mount", "left:150px;top:318px", [
        item("Edit", { keys: "Enter", sel: true }),
        item("Edit sketch"),
        item("Rename", { keys: "F2" }),
        sep,
        item("Roll back to here"),
        item("Suppress"),
        item("Show sketch"),
        sep,
        item("Pattern"),
        item("Mirror"),
        item("Add to folder", { more: true }),
        item("Show what uses it"),
        sep,
        item("Delete", { keys: "Del", danger: true }),
      ]),
  });

  const addons = bracket(
    dialog({
      title: "Settings",
      scope: "Yours, in every document",
      width: 760,
      height: 490,
      nav: nav("Add-ons"),
      body: `<p class="dim" style="padding-top:10px">Turning an add-on off hides its tools. Parts made with it still open, rebuild and edit.</p>
<div class="addon"><div><h4>Building</h4><p>Frame a house, shed or deck: walls, floors, roofs, stairs and foundations, with a cut list that buys the lumber.</p><ul><li>12 tools in the part toolbar, from Wall to Timber frame</li><li>House set in drawings: plans, elevations and schedules</li><li>Building products in the material picker, such as OSB and shingles</li></ul></div>${toggle("Building", false)}</div>
<div class="addon"><div><h4>Cabinets</h4><p>Runs of base, wall and tall cabinets in US sizes, with a panel cut list.</p><ul><li>Cabinets tool in the part toolbar</li></ul></div>${toggle("Cabinets", false)}</div>
<h3 style="padding-top:20px">Python plugins</h3>
<div class="addon"><div><h4>Twisted prism <span class="dim num" style="font-weight:400">1.0.0</span></h4><p>A profile carried straight while it turns about an axis.</p></div>${toggle("Twisted prism", true)}</div>
<p class="dim" style="padding-top:12px">Plugins are written in Python and installed on your Loft server by whoever runs it.</p>`,
    }),
  );

  const wall = (building, strip, over = "") =>
    frame({
      drawer: "Parts",
      name: "Shed front wall",
      band: k.partBand({ building, labels: building === "" }),
      plate: "wall",
      left: tree(
        "Shed front wall",
        [
          group("Origin", { open: false }),
          group("Bodies", { open: false, count: 13 }),
          group("Features", { count: 1 }),
          row("custom", "Front wall", { level: 2, open: true }),
          row("Part", "Studs", { level: 3, open: false, times: 10 }),
          row("Part", "Top plates", { level: 3, open: false, times: 2 }),
          row("Part", "Bottom plate", { level: 3 }),
        ],
        strip,
      ),
      right: panel("Part", "Shed front wall", [
        material("2 materials", "Spruce-pine-fir, southern pine", "wood"),
        mass("54.22", "kg"),
        kv("Size", "3,658 × 89 × 2,467", "mm"),
        kv("Bodies", "13"),
        fold("Details"),
      ]),
      time: k.timeline("1 of 1", [["custom", "Front wall"]]),
      over,
    });
  const text = { text: true };
  const plugin = (name) => item(name, { icon: "custom" });
  const buildingOn = wall(
    k.tools("Building", true, [
      k.tool("custom", "Wall", text),
      k.tool("custom", "Floor", text),
      k.tool("custom", "Roof", text),
    ]),
    "",
    menu("Building", "left:812px;top:102px;width:180px", [
      ...["Interior wall", "Window", "Door", "Ceiling", "Stair", "Deck"].map(
        plugin,
      ),
      sep,
      ...["Foundation", "Slab", "Timber frame"].map(plugin),
    ]),
  );
  const buildingOff = wall(
    "",
    `<div class="note">This part uses Building tools.${k.link("Turn on")}<span class="grow"></span><button class="sq" style="width:24px;height:24px" aria-label="Dismiss">${k.ic("Close", 12)}</button></div>`,
  );

  const one = [[1440, 900]];
  const both = [...one, [1280, 720]];
  const more = item("More", { icon: "More", more: true });
  const rcFace = frame({
    ...faceParts,
    over:
      menu("Face of Upright", "left:712px;top:372px;width:248px", [
        k.who("FilterFaces", "Face of Upright"),
        item("Repeat Hole", { icon: "hole", keys: "O" }),
        sep,
        item("Edit Upright", { icon: "extrude", sel: true }),
        item("Edit Upright sketch", { icon: "sketch" }),
        item("New sketch here", { icon: "sketch", keys: "K" }),
        item("Plane from here", { icon: "datum" }),
        sep,
        item("Measure", { icon: "measure", keys: "M" }),
        item("Look at this face", { icon: "Normal" }),
        item("Color this face", { icon: "appearance" }),
        item("Hide Body 1", { icon: "EyeOff", keys: "V" }),
        more,
      ]) + k.pointer(707, 366),
  });

  const rcSketch = frame({
    drawer: "Parts",
    name: "Gusset",
    band: k.sketchBand(),
    plate: "sketch",
    bare: true,
    left: tree("Gusset", [
      group("Origin", { open: false }),
      group("Features", { count: 1 }),
      row("sketch", "Gusset outline", { level: 2, sel: true }),
    ]),
    right: panel("Sketch", "2 lines", [
      kv("Lengths", "43.42, 53.85", "mm"),
      kv("Angle between", "23.0", "°"),
      `<div class="kv"><span class="k">Construction</span>${k.toggle("Construction", false)}</div>`,
      `<div style="height:8px"></div>`,
    ]),
    time: k.timeline("1 of 1", [["sketch", "Gusset outline"]]),
    over:
      menu("2 lines", "left:948px;top:500px;width:232px", [
        k.who("Line", "2 lines"),
        item("Repeat Line", { icon: "Line" }),
        sep,
        item("Parallel", { icon: "Parallel", keys: "P", sel: true }),
        item("Perpendicular", { icon: "Perpendicular", keys: "L" }),
        item("Equal", { icon: "Equal", keys: "E" }),
        item("Collinear", { icon: "Collinear", keys: "I" }),
        item("Angle", { icon: "Angle", keys: "A" }),
        sep,
        item("Construction", { icon: "Construction", keys: "N" }),
        item("Delete", { icon: "Close", keys: "Del", danger: true }),
      ]) + k.pointer(943, 494),
  });

  const rcComponent = frame({
    ...pickedParts,
    over:
      menu("Pillow block 2", "left:981px;top:512px;width:232px", [
        k.who("Part", "Pillow block &lt;2&gt;", "Grounded"),
        item("Repeat Joint", { icon: "Joint", keys: "J" }),
        sep,
        item("Edit in place", { icon: "sketch", sel: true }),
        item("Open part", { icon: "Part" }),
        sep,
        item("Move", { icon: "Move", keys: "M", off: true, note: "Unground it to move it" }),
        item("Copy", { icon: "Duplicate", keys: "Ctrl+D" }),
        item("Unground", { icon: "Fixed" }),
        item("Hide", { icon: "EyeOff", keys: "V" }),
        item("Isolate", { icon: "Isolate", keys: "Shift+V" }),
        more,
        sep,
        item("Remove", { icon: "Close", keys: "Del", danger: true }),
      ]) + k.pointer(976, 507),
  });

  const rcDimension = frame({
    drawer: "Drawings",
    name: "Motor mount bracket",
    band: k.drawingBand(),
    plate: "drawing",
    bare: true,
    left: `<div class="sheets" role="tablist" aria-label="Sheets"><button role="tab" aria-selected="true">Sheet 1</button><button aria-label="Add a sheet">${k.ic("Add", 14)}</button></div>`,
    right: panel("Dimension", "70", [
      kv("Measures", "Right view, height"),
      `<div class="kv"><span class="k">Tolerance</span>${k.drop("Tolerance", "None")}</div>`,
      `<div class="kv"><span class="k">Decimal places</span>${k.drop("Decimal places", "Automatic")}</div>`,
      `<div style="height:8px"></div>`,
    ]),
    over:
      menu("Dimension 70", "left:744px;top:612px;width:232px", [
        k.who("Distance", "70 mm", "Right view"),
        item("Repeat Dimension", { icon: "Distance" }),
        sep,
        item("Edit", { icon: "Rename", keys: "Enter" }),
        item("Tolerance", { icon: "Parameters", more: true, sel: true }),
        item("Move", { icon: "Move" }),
        item("Put on the other side", { icon: "Reverse" }),
        item("Reset position", { icon: "Undo" }),
        sep,
        item("Open part", { icon: "Part" }),
        item("Delete", { icon: "Close", keys: "Del", danger: true }),
      ]) +
      menu("Tolerance", "left:975px;top:690px;width:176px", [
        item("None", { sel: true }),
        item("Symmetric (±)"),
        item("Deviation (+/-)"),
        item("Limits"),
        item("Basic (boxed)"),
        item("Reference (in brackets)"),
        item("ISO 286 fit"),
      ]) +
      k.pointer(737, 646),
  });

  const page = (file, title, body, sizes = one) => ({ file, title, body, sizes });
  return [
    page("1-small-part-after", "Small part", small, both),
    page("2-face-selected", "A face selected", face),
    page("3-long-part-after", "Sixty features, one failed", long),
    page("4-assembly-after", "Assembly", asm, both),
    page("4b-component-selected", "A component selected", picked),
    page("5a-settings", "Settings", settings),
    page("5b-document-settings", "Document settings", docSettings),
    page("5c-menus", "Document, Export and Account menus", menus),
    page("6-context-menu", "Right-click and hover", rightClick),
    page("8a-right-click-face", "Right-click a face", rcFace),
    page("8b-right-click-sketch-lines", "Right-click two sketch lines", rcSketch),
    page("8c-right-click-component", "Right-click a component", rcComponent),
    page("8d-right-click-dimension", "Right-click a dimension", rcDimension),
    page("7a-add-ons", "Add-ons", addons),
    page("7b-building-on", "Building on", buildingOn),
    page("7c-building-off", "Building off, building part open", buildingOff),
  ];
}
