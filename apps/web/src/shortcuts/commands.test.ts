/**
 * The `/` search goes through the WHOLE registry (benchmark 2026-12b gap 14):
 * a command without search words, a band verb without a command, or a usual
 * Fusion / SolidWorks name that finds nothing fails here.
 */
import { describe, expect, it, vi } from "vitest";

import {
  ASSEMBLY_BAND_COMMANDS,
  assemblyCommands,
  type AssemblySearchExtras,
} from "../assembly/assemblyCommandSearch";
import type { FeatureResponse } from "../api/parts";
import type { AssemblyCommandBandProps } from "../components/AssemblyCommandBand";
import type { CreateStripProps } from "../components/CreateStrip";
import { DRAW_TOOLS, MODIFY_TOOLS } from "../components/sketchTools";
import {
  BAND_COMMANDS,
  partCommands,
  type PartSearchExtras,
} from "../routes/part/partCommands";
import { CONSTRAINT_SHORTCUTS } from "../sketch/constraints";
import { sketchCommands } from "../sketch/sketchCommands";
import { TOOL_SHORTCUTS } from "../sketch/tools";
import { rankCommands, type CommandEntry } from "./commandSearch";
import {
  ASSEMBLY_COMMANDS,
  PART_COMMANDS,
  SKETCH_COMMANDS,
  type CommandSpec,
} from "./commands";
import { PART_CREATE_SHORTCUTS } from "./registry";

const verbs = <K extends string>(names: readonly K[]) =>
  Object.fromEntries(names.map((name) => [name, vi.fn()]));

const strip = (extra: Partial<CreateStripProps> = {}) =>
  ({
    ...verbs(Object.keys(BAND_COMMANDS)),
    treeReady: true,
    canUndo: true,
    canRedo: true,
    canImportStep: true,
    canExtrude: true,
    canRevolve: true,
    canSweep: true,
    canPipe: true,
    canRib: true,
    canLoft: true,
    canModify: true,
    canBaseFlange: true,
    canEdgeFlange: true,
    canHem: true,
    canCornerRelief: true,
    canFlatPattern: true,
    canCombine: true,
    canMeasure: true,
    ...extra,
  }) as unknown as CreateStripProps;

const extras = (extra: Partial<PartSearchExtras> = {}): PartSearchExtras => ({
  selected: { id: "f1" } as FeatureResponse,
  editFeature: vi.fn(),
  renameFeature: vi.fn(),
  suppressFeature: vi.fn(),
  deleteFeature: vi.fn(),
  saveVersion: vi.fn(),
  openVersions: vi.fn(),
  exportBlocked: null,
  ...extra,
});

const cell = () => ({ active: false, blocker: null, onToggle: vi.fn() });
const band = (extra: Partial<AssemblyCommandBandProps> = {}) =>
  ({
    ...verbs(Object.keys(ASSEMBLY_BAND_COMMANDS)),
    canUndo: true,
    canRedo: true,
    historyHold: null,
    canAddPart: true,
    canMate: true,
    canCheckInterference: true,
    moveBlocker: null,
    copyBlocker: null,
    fastener: cell(),
    pattern: cell(),
    mirror: cell(),
    ...extra,
  }) as unknown as AssemblyCommandBandProps;

const assemblyExtras = (
  extra: Partial<AssemblySearchExtras> = {},
): AssemblySearchExtras => ({
  selectedId: "i1",
  anyHidden: true,
  busy: false,
  toggleVisibility: vi.fn(),
  isolate: vi.fn(),
  showAll: vi.fn(),
  toggleGrounded: vi.fn(),
  remove: vi.fn(),
  exportBlocked: null,
  drawing: vi.fn(),
  drawingBlocked: null,
  ...extra,
});

const WORKSPACES: Record<
  "part" | "sketch" | "assembly",
  { specs: Record<string, CommandSpec>; entries: CommandEntry[] }
> = {
  part: { specs: PART_COMMANDS, entries: partCommands(strip(), extras()) },
  sketch: {
    specs: SKETCH_COMMANDS,
    entries: sketchCommands({
      hasSelection: true,
      canUndo: true,
      canRedo: true,
      finish: vi.fn(),
    }),
  },
  assembly: {
    specs: ASSEMBLY_COMMANDS,
    entries: assemblyCommands(band(), assemblyExtras()),
  },
};

describe.each(Object.entries(WORKSPACES))(
  "the %s command registry",
  (_, { specs, entries }) => {
    it("offers every command it declares, able to run", () => {
      expect(entries.map((e) => e.id).sort()).toEqual(
        Object.keys(specs).sort(),
      );
      expect(entries.filter((e) => e.unavailable !== null)).toEqual([]);
    });

    it.each(Object.entries(specs))("%s has words that find it", (id, spec) => {
      const label = spec.label.toLowerCase();
      const extra = spec.words.filter((word) => word.toLowerCase() !== label);
      expect(extra.length).toBeGreaterThan(0);
      for (const query of [spec.label, ...spec.words]) {
        expect(query.trim()).not.toBe("");
        expect(
          rankCommands(entries, query).map((e) => e.id),
          `"${query}" should find ${id}`,
        ).toContain(id);
      }
    });
  },
);

/** What an engineer from Fusion 360 or SolidWorks types, and what it means. */
const NAMES: Record<keyof typeof WORKSPACES, Record<string, string>> = {
  part: {
    plane: "plane",
    datum: "plane",
    "offset plane": "plane",
    offset: "plane",
    "reference geometry": "plane",
    delete: "delete-feature",
    remove: "delete-feature",
    "extruded boss": "extrude",
    boss: "extrude",
    cut: "extrude",
    "press pull": "extrude",
    lathe: "revolve",
    "hole wizard": "hole",
    counterbore: "hole",
    round: "fillet",
    bevel: "chamfer",
    "circular pattern": "pattern",
    array: "pattern",
    hollow: "shell",
    boolean: "combine",
    equations: "parameters",
    "change parameters": "parameters",
    unfold: "flat-pattern",
    "section analysis": "section",
    "zoom to fit": "view-fit",
    stl: "export-stl",
    screenshot: "render",
    "edit sketch": "edit-feature",
    unsuppress: "suppress-feature",
    save: "save-version",
  },
  sketch: {
    offset: "tool-offset",
    "offset entities": "tool-offset",
    "convert entities": "tool-project",
    "trim entities": "tool-trim",
    "smart dimension": "constrain-distance",
    dimension: "constrain-distance",
    "center rectangle": "tool-center_rect",
    "for construction": "construction",
    delete: "sketch-delete",
    coaxial: "constrain-concentric",
    "exit sketch": "finish-sketch",
  },
  assembly: {
    "new part": "new-component",
    "insert component": "add-part",
    "add part": "add-part",
    mate: "mate-joint",
    offset: "mate-distance",
    delete: "delete-component",
    bolt: "fastener",
    toolbox: "fastener",
    "rigid group": "mate-lock",
    "interference detection": "interference",
    collision: "interference",
    duplicate: "copy",
    fix: "ground",
    unhide: "show-all",
  },
};

describe.each(Object.entries(NAMES))(
  "names typed in the %s",
  (where, names) => {
    it.each(Object.entries(names))("%s runs %s", (query, id) => {
      const { entries } = WORKSPACES[where as keyof typeof WORKSPACES];
      expect(rankCommands(entries, query)[0]?.id).toBe(id);
    });
  },
);

describe("the registry against the interface", () => {
  it("names every sketch tool on the strip, by its own letter", () => {
    for (const row of [...DRAW_TOOLS, ...MODIFY_TOOLS]) {
      expect(SKETCH_COMMANDS[`tool-${row.tool}`].keys).toBe(row.keyHint);
    }
    for (const tool of Object.values(TOOL_SHORTCUTS)) {
      expect(SKETCH_COMMANDS).toHaveProperty(`tool-${tool}`);
    }
    for (const action of Object.values(CONSTRAINT_SHORTCUTS)) {
      expect(SKETCH_COMMANDS).toHaveProperty(`constrain-${action}`);
    }
  });

  it("calls a part verb what the key card calls it", () => {
    for (const row of PART_CREATE_SHORTCUTS) {
      expect(PART_COMMANDS[row.id].keys).toBe(row.keys);
      expect(row.action.toLowerCase()).toContain(
        PART_COMMANDS[row.id].label.toLowerCase(),
      );
    }
  });

  it("says why a command cannot run, as the band does", () => {
    const part = new Map(
      partCommands(
        strip({ canModify: false, canCombine: false, canUndo: false }),
        extras({ selected: null }),
      ).map((e) => [e.id, e.unavailable]),
    );
    expect(part.get("draft")).toBe("needs a body");
    expect(part.get("combine")).toBe("needs two bodies");
    expect(part.get("delete-feature")).toBe("select a feature first");
    expect(part.get("undo")).toBe("nothing to undo");
    expect(part.get("plane")).toBeNull();

    const assembly = new Map(
      assemblyCommands(
        band({ canMate: false }),
        assemblyExtras({ selectedId: null, anyHidden: false }),
      ).map((e) => [e.id, e.unavailable]),
    );
    expect(assembly.get("mate-joint")).toBe("add two parts first");
    expect(assembly.get("delete-component")).toBe("select a component first");
    expect(assembly.get("show-all")).toBe("nothing is hidden");
  });

  it("offers an installed plugin by its title and its own words", () => {
    const manifest = {
      id: "loft.wall",
      title: "Wall",
      description: "Frame a stud wall with plates",
      latest: true,
      group: "build",
    };
    const openPlugin = vi.fn();
    const entries = partCommands(
      strip(),
      extras({
        plugins: [manifest] as unknown as PartSearchExtras["plugins"],
        openPlugin,
      }),
    );
    rankCommands(entries, "stud wall")[0]?.run();
    expect(openPlugin).toHaveBeenCalledWith(manifest);
  });
});
