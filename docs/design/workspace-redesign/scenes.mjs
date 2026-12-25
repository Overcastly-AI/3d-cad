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
    row("Part", "Pinion 20T", { level: 3 }),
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

  const both = [
    [1440, 900],
    [1280, 720],
  ];
  return [
    { file: "1-small-part-after", title: "Small part", body: small, sizes: both },
    { file: "4-assembly-after", title: "Assembly", body: asm, sizes: both },
  ];
}
