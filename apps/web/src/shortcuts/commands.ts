/**
 * THE COMMAND REGISTRY the `/` search reads: every command the part workspace,
 * the sketcher and the assembly workspace have, with the words an engineer
 * types for it (benchmark 2026-12b, gap 14: "plane", "datum", "offset" and
 * "delete" found nothing).
 *
 * `words` are the names Fusion 360, SolidWorks and Onshape use for the same
 * thing, plus the plain word for what it does. The label is searched too, so
 * it is not repeated. A command added to a band without an entry here fails
 * the type check and `commands.test.ts`, which walks all of them.
 *
 * The registry is data: the pages say what each one runs and why it cannot
 * (`commandEntries`), so the search can never run a verb the band refuses.
 */
import type { ExportFormat } from "../api/exportPart";
import type { MateTool } from "../assembly/mateStore";
import type { ConstraintAction } from "../sketch/constraints";
import {
  CONSTRAINT_SHORTCUTS,
  CONSTRUCTION_SHORTCUT,
} from "../sketch/constraints";
import type { SketchTool } from "../sketch/tools";
import { TOOL_SHORTCUTS } from "../sketch/tools";
import {
  PROJECTION_SHORTCUT,
  useViewCommandStore,
  viewShortcut,
} from "../viewport/viewCommands";
import type { CommandEntry } from "./commandSearch";
import {
  CHORD_COPY_INSTANCE,
  CHORD_SAVE_VERSION,
  KEY_DELETE,
  KEY_MEASURE,
  KEY_MOVE_INSTANCE,
  KEY_PARAMETERS,
  KEY_SHORTCUT_SHEET,
  KEY_SNAP,
  partVerbKey,
  type PartVerbId,
} from "./registry";

export interface CommandSpec {
  /** What the interface calls it. */
  label: string;
  /** The group it belongs to, printed on the row. */
  group: string;
  /** Other names for it, as a user types them. Never empty. */
  words: readonly [string, ...string[]];
  /** Its shortcut, in the key card's vocabulary. */
  keys?: string | undefined;
}

export type ViewCommandId =
  | "view-home"
  | "view-fit"
  | "view-front"
  | "view-top"
  | "view-right"
  | "view-iso"
  | "view-projection";

export type PartCommandId =
  | PartVerbId
  | "sketch-3d"
  | "plane"
  | "plane-along-path"
  | "pipe"
  | "rib"
  | "flat-dxf"
  | "parameters"
  | "measure"
  | "section"
  | "appearance"
  | "cut-list"
  | "drawing"
  | "import-step"
  | `export-${ExportFormat}`
  | "render"
  | "edit-feature"
  | "rename-feature"
  | "suppress-feature"
  | "delete-feature"
  | "undo"
  | "redo"
  | "save-version"
  | "versions"
  | "shortcuts"
  | ViewCommandId;

const HISTORY = {
  undo: {
    label: "Undo",
    group: "Edit",
    words: ["back", "revert", "step back"],
    keys: "Ctrl+Z",
  },
  redo: {
    label: "Redo",
    group: "Edit",
    words: ["repeat", "forward", "again"],
    keys: "Ctrl+Shift+Z",
  },
} as const satisfies Record<string, CommandSpec>;

const SHORTCUTS: CommandSpec = {
  label: "Keyboard shortcuts",
  group: "Help",
  words: ["keys", "help", "bindings", "hotkeys", "customize"],
  keys: KEY_SHORTCUT_SHEET,
};

const VIEWS: Record<ViewCommandId, CommandSpec> = {
  "view-front": {
    label: "Front view",
    group: "View",
    words: ["camera", "orientation", "look at", "normal to"],
    keys: viewShortcut("front"),
  },
  "view-top": {
    label: "Top view",
    group: "View",
    words: ["camera", "orientation", "plan", "look at"],
    keys: viewShortcut("top"),
  },
  "view-right": {
    label: "Right view",
    group: "View",
    words: ["camera", "orientation", "side", "look at"],
    keys: viewShortcut("right"),
  },
  "view-iso": {
    label: "Isometric view",
    group: "View",
    words: ["camera", "orientation", "3d view", "trimetric"],
    keys: viewShortcut("iso"),
  },
  "view-fit": {
    label: "Fit to the model",
    group: "View",
    words: ["zoom to fit", "zoom all", "zoom extents", "camera"],
    keys: viewShortcut("fit"),
  },
  "view-home": {
    label: "Home view",
    group: "View",
    words: ["camera", "orientation", "reset view", "default view"],
    keys: viewShortcut("home"),
  },
  "view-projection": {
    label: "Perspective or orthographic",
    group: "View",
    words: ["projection", "camera", "parallel", "ortho"],
    keys: PROJECTION_SHORTCUT,
  },
};

const DRAWING_WORDS = [
  "sheet",
  "drawing from part",
  "drafting",
  "2d",
  "blueprint",
  "make drawing",
] as const;

const EXPORTS: Record<`export-${ExportFormat}`, CommandSpec> = {
  "export-step": {
    label: "Export STEP",
    group: "File",
    words: ["save as", "download", "stp", "solid", "send to machine shop"],
  },
  "export-stl": {
    label: "Export STL",
    group: "File",
    words: ["save as", "download", "mesh", "3d print", "make"],
  },
  "export-3mf": {
    label: "Export 3MF",
    group: "File",
    words: ["save as", "download", "mesh", "3d print", "make", "slicer"],
  },
  "export-glb": {
    label: "Export GLB",
    group: "File",
    words: ["save as", "download", "gltf", "share", "render"],
  },
};

const RENDER: CommandSpec = {
  label: "Render",
  group: "File",
  words: ["picture", "image", "photo", "png", "screenshot", "ray trace"],
};

const verb = (id: PartVerbId): string | undefined =>
  partVerbKey(id)?.toUpperCase();

/** The part workspace, in the band's left-to-right order. */
export const PART_COMMANDS: Record<PartCommandId, CommandSpec> = {
  sketch: {
    label: "Sketch",
    group: "Create",
    words: ["draw", "profile", "2d sketch", "new sketch", "create sketch"],
    keys: verb("sketch"),
  },
  "sketch-3d": {
    label: "3D sketch",
    group: "Create",
    words: ["path", "route", "wireframe", "spatial"],
  },
  plane: {
    label: "Plane",
    group: "Construct",
    words: [
      "datum",
      "offset plane",
      "construction plane",
      "reference plane",
      "reference geometry",
      "work plane",
      "midplane",
      "plane at angle",
      "plane on face",
    ],
  },
  "plane-along-path": {
    label: "Plane along path",
    group: "Construct",
    words: ["datum", "normal to curve", "perpendicular plane", "work plane"],
  },
  extrude: {
    label: "Extrude",
    group: "Create",
    words: [
      "boss",
      "extruded boss base",
      "extruded cut",
      "cut",
      "pad",
      "pocket",
      "push pull",
      "press pull",
      "thicken",
    ],
    keys: verb("extrude"),
  },
  revolve: {
    label: "Revolve",
    group: "Create",
    words: ["revolved boss", "revolved cut", "turn", "lathe", "spin", "groove"],
    keys: verb("revolve"),
  },
  sweep: {
    label: "Sweep",
    group: "Create",
    words: ["swept boss", "swept cut", "follow path", "along path", "twist"],
    keys: verb("sweep"),
  },
  pipe: {
    label: "Pipe",
    group: "Create",
    words: ["tube", "tubing", "sweep", "structural member", "weldment"],
  },
  loft: {
    label: "Loft",
    group: "Create",
    words: ["lofted boss", "lofted cut", "blend", "transition"],
    keys: verb("loft"),
  },
  rib: {
    label: "Rib",
    group: "Create",
    words: ["web", "gusset", "stiffener", "thin wall"],
  },
  hole: {
    label: "Hole",
    group: "Modify",
    words: [
      "hole wizard",
      "drill",
      "bore",
      "counterbore",
      "countersink",
      "cbore",
      "csink",
      "tap",
      "clearance",
    ],
    keys: verb("hole"),
  },
  fillet: {
    label: "Fillet",
    group: "Modify",
    words: ["round", "radius", "blend edge"],
    keys: verb("fillet"),
  },
  chamfer: {
    label: "Chamfer",
    group: "Modify",
    words: ["bevel", "break edge"],
    keys: verb("chamfer"),
  },
  shell: {
    label: "Shell",
    group: "Modify",
    words: ["hollow", "wall thickness"],
    keys: verb("shell"),
  },
  draft: {
    label: "Draft",
    group: "Modify",
    words: ["taper", "mold draft", "draft angle"],
    keys: verb("draft"),
  },
  pattern: {
    label: "Pattern",
    group: "Modify",
    words: [
      "array",
      "linear pattern",
      "rectangular pattern",
      "circular pattern",
      "grid",
      "repeat",
      "duplicate",
      "copy",
    ],
    keys: verb("pattern"),
  },
  mirror: {
    label: "Mirror",
    group: "Modify",
    words: ["reflect", "symmetry", "flip", "copy"],
    keys: verb("mirror"),
  },
  combine: {
    label: "Combine",
    group: "Modify",
    words: ["boolean", "union", "join", "subtract", "merge bodies", "add"],
  },
  parameters: {
    label: "Parameters",
    group: "Modify",
    words: ["change parameters", "variables", "equations", "global variables"],
    keys: KEY_PARAMETERS,
  },
  "base-flange": {
    label: "Base flange",
    group: "Sheet metal",
    words: ["sheet metal", "tab", "base tab", "sheet"],
  },
  "edge-flange": {
    label: "Edge flange",
    group: "Sheet metal",
    words: ["sheet metal", "bend", "fold"],
  },
  hem: {
    label: "Hem",
    group: "Sheet metal",
    words: ["sheet metal", "fold over", "safe edge"],
  },
  "corner-relief": {
    label: "Corner relief",
    group: "Sheet metal",
    words: ["sheet metal", "bend relief", "notch", "corner treatment"],
  },
  "flat-pattern": {
    label: "Flat pattern",
    group: "Sheet metal",
    words: ["unfold", "flatten", "develop", "sheet metal"],
  },
  "flat-dxf": {
    label: "Flat DXF",
    group: "Sheet metal",
    words: ["laser", "cut path", "export dxf", "flat pattern", "sheet metal"],
  },
  measure: {
    label: "Measure",
    group: "Inspect",
    words: ["distance", "dimension", "length", "ruler", "evaluate"],
    keys: KEY_MEASURE.toUpperCase(),
  },
  section: {
    label: "Section view",
    group: "Inspect",
    words: ["section analysis", "cut away", "clip", "cross section"],
  },
  appearance: {
    label: "Appearance",
    group: "Inspect",
    words: ["color", "finish", "paint", "material look", "render"],
  },
  "cut-list": {
    label: "Cut list",
    group: "Inspect",
    words: ["weldment", "lumber", "stock", "materials", "price", "bom"],
  },
  drawing: { label: "Drawing", group: "File", words: DRAWING_WORDS },
  "import-step": {
    label: "Import STEP",
    group: "File",
    words: ["open", "insert", "upload", "stp"],
  },
  ...EXPORTS,
  render: RENDER,
  "edit-feature": {
    label: "Edit the selected feature",
    group: "Edit",
    words: ["edit feature", "edit sketch", "change", "modify"],
  },
  "rename-feature": {
    label: "Rename the selected feature",
    group: "Edit",
    words: ["name", "feature properties", "label"],
  },
  "suppress-feature": {
    label: "Suppress or restore the selected feature",
    group: "Edit",
    words: ["unsuppress", "disable", "turn off", "hide feature"],
  },
  "delete-feature": {
    label: "Delete the selected feature",
    group: "Edit",
    words: ["remove", "erase", "clear"],
    keys: KEY_DELETE,
  },
  ...HISTORY,
  "save-version": {
    label: "Save a version",
    group: "File",
    words: ["save", "milestone", "history", "revision", "snapshot"],
    keys: CHORD_SAVE_VERSION,
  },
  versions: {
    label: "Versions",
    group: "File",
    words: ["history", "restore", "milestone", "revision", "go back"],
  },
  ...VIEWS,
  shortcuts: SHORTCUTS,
};

export type SketchCommandId =
  | `tool-${SketchTool}`
  | `constrain-${ConstraintAction}`
  | "construction"
  | "grid-snap"
  | "sketch-delete"
  | "finish-sketch"
  | "undo"
  | "redo"
  | "shortcuts";

const toolKey = (tool: SketchTool): string | undefined =>
  Object.entries(TOOL_SHORTCUTS)
    .find(([, t]) => t === tool)?.[0]
    ?.toUpperCase();

const constraintKey = (action: ConstraintAction): string | undefined =>
  Object.entries(CONSTRAINT_SHORTCUTS)
    .find(([, a]) => a === action)?.[0]
    ?.toUpperCase();

const tool = (
  id: SketchTool,
  label: string,
  words: CommandSpec["words"],
): CommandSpec => ({ label, group: "Sketch", words, keys: toolKey(id) });

const constraint = (
  id: ConstraintAction,
  label: string,
  words: CommandSpec["words"],
): CommandSpec => ({
  label,
  group: "Constrain",
  words,
  keys: constraintKey(id),
});

/** The sketcher. */
export const SKETCH_COMMANDS: Record<SketchCommandId, CommandSpec> = {
  "tool-select": tool("select", "Select", ["pick", "arrow", "cursor", "move"]),
  "tool-line": tool("line", "Line", ["polyline", "segment", "centerline"]),
  "tool-rect": tool("rect", "Rectangle", [
    "box",
    "square",
    "corner rectangle",
    "2 point rectangle",
  ]),
  "tool-center_rect": tool("center_rect", "Center rectangle", [
    "center rectangle",
    "box",
    "square",
  ]),
  "tool-slot": tool("slot", "Slot", [
    "center to center slot",
    "straight slot",
    "obround",
    "slotted hole",
  ]),
  "tool-circle": tool("circle", "Circle", ["center diameter circle", "round"]),
  "tool-arc": tool("arc", "Arc", ["3 point arc", "curve"]),
  "tool-spline": tool("spline", "Spline", [
    "fit point spline",
    "curve",
    "freeform",
  ]),
  "tool-point": tool("point", "Point", ["vertex", "sketch point", "dot"]),
  "tool-project": tool("project", "Project", [
    "convert entities",
    "use edges",
    "include",
    "reference",
  ]),
  "tool-trim": tool("trim", "Trim", ["trim entities", "cut", "power trim"]),
  "tool-extend": tool("extend", "Extend", ["extend entities", "lengthen"]),
  "tool-offset": tool("offset", "Offset", ["offset entities", "parallel copy"]),
  "tool-mirror": tool("mirror", "Mirror", [
    "mirror entities",
    "reflect",
    "copy",
  ]),
  "tool-fillet": tool("fillet", "Fillet", ["sketch fillet", "round", "radius"]),
  "tool-chamfer": tool("chamfer", "Chamfer", ["sketch chamfer", "bevel"]),
  "constrain-distance": constraint("distance", "Dimension", [
    "smart dimension",
    "distance",
    "length",
    "size",
  ]),
  "constrain-radius": constraint("radius", "Radius", [
    "dimension",
    "diameter",
    "size",
  ]),
  "constrain-diameter": constraint("diameter", "Diameter", [
    "dimension",
    "size",
  ]),
  "constrain-angle": constraint("angle", "Angle", ["dimension", "degrees"]),
  "constrain-horizontal": constraint("horizontal", "Horizontal", [
    "level",
    "align",
  ]),
  "constrain-vertical": constraint("vertical", "Vertical", ["plumb", "align"]),
  "constrain-coincident": constraint("coincident", "Coincident", [
    "merge",
    "join points",
    "attach",
    "point on line",
  ]),
  "constrain-parallel": constraint("parallel", "Parallel", ["same direction"]),
  "constrain-perpendicular": constraint("perpendicular", "Perpendicular", [
    "square to",
    "right angle",
    "normal",
  ]),
  "constrain-collinear": constraint("collinear", "Collinear", [
    "in line",
    "align",
  ]),
  "constrain-tangent": constraint("tangent", "Tangent", ["smooth", "touch"]),
  "constrain-equal": constraint("equal", "Equal", ["same length", "same size"]),
  "constrain-symmetric": constraint("symmetric", "Symmetric", [
    "symmetry",
    "mirror relation",
  ]),
  "constrain-midpoint": constraint("midpoint", "Midpoint", [
    "middle",
    "center of line",
  ]),
  "constrain-concentric": constraint("concentric", "Concentric", [
    "coaxial",
    "same center",
    "same center",
  ]),
  "constrain-fixed": constraint("fixed", "Fix", ["lock", "unfix", "ground"]),
  construction: {
    label: "Construction geometry on or off",
    group: "Sketch",
    words: ["for construction", "centerline", "reference", "guide"],
    keys: CONSTRUCTION_SHORTCUT.toUpperCase(),
  },
  "grid-snap": {
    label: "Grid snap on or off",
    group: "Sketch",
    words: ["snapping", "sketch grid"],
    keys: KEY_SNAP.toUpperCase(),
  },
  "sketch-delete": {
    label: "Delete the selection",
    group: "Edit",
    words: ["remove", "erase", "clear"],
    keys: KEY_DELETE,
  },
  "finish-sketch": {
    label: "Finish the sketch",
    group: "Sketch",
    words: ["exit sketch", "save", "done", "close", "stop sketch"],
  },
  ...HISTORY,
  shortcuts: SHORTCUTS,
};

export type AssemblyCommandId =
  | "new-component"
  | "add-part"
  | "fastener"
  | "move"
  | "copy"
  | "pattern"
  | "mirror"
  | `mate-${MateTool}`
  | "interference"
  | "drawing"
  | `export-${ExportFormat}`
  | "render"
  | "ground"
  | "hide"
  | "isolate"
  | "show-all"
  | "delete-component"
  | "undo"
  | "redo"
  | "shortcuts"
  | ViewCommandId;

/** The assembly workspace. */
export const ASSEMBLY_COMMANDS: Record<AssemblyCommandId, CommandSpec> = {
  "new-component": {
    label: "New component",
    group: "Components",
    words: ["new part", "create part", "make part", "draw part", "in place"],
  },
  "add-part": {
    label: "Link a part",
    group: "Components",
    words: ["add part", "insert component", "insert part", "place", "import"],
    keys: "A",
  },
  fastener: {
    label: "Insert fastener",
    group: "Components",
    words: ["bolt", "screw", "nut", "washer", "toolbox", "hardware"],
  },
  move: {
    label: "Move",
    group: "Components",
    words: ["rotate component", "drag", "position", "triad", "translate"],
    keys: KEY_MOVE_INSTANCE.toUpperCase(),
  },
  copy: {
    label: "Copy",
    group: "Components",
    words: ["duplicate", "paste", "another"],
    keys: CHORD_COPY_INSTANCE,
  },
  pattern: {
    label: "Pattern components",
    group: "Components",
    words: ["array", "linear", "circular", "repeat", "on holes", "driven"],
  },
  mirror: {
    label: "Mirror components",
    group: "Components",
    words: ["reflect", "opposite hand", "symmetry"],
  },
  "mate-joint": {
    label: "Joint",
    group: "Joints",
    words: ["mate", "as built joint", "hinge", "slider", "connect", "assemble"],
    keys: "J",
  },
  "mate-coincident": {
    label: "Coincident",
    group: "Mates",
    words: ["mate", "flush", "face to face", "constrain", "align"],
    keys: "F",
  },
  "mate-concentric": {
    label: "Concentric",
    group: "Mates",
    words: ["mate", "coaxial", "insert", "constrain", "shaft in hole"],
    keys: "N",
  },
  "mate-distance": {
    label: "Distance",
    group: "Mates",
    words: ["mate", "offset", "gap", "constrain"],
    keys: "D",
  },
  "mate-angle": {
    label: "Angle",
    group: "Mates",
    words: ["mate", "constrain", "tilt"],
    keys: "G",
  },
  "mate-lock": {
    label: "Lock",
    group: "Mates",
    words: ["mate", "rigid group", "fasten", "glue"],
    keys: "K",
  },
  interference: {
    label: "Check interference",
    group: "Inspect",
    words: ["clash", "collision", "overlap", "interference detection"],
    keys: "I",
  },
  drawing: { label: "Drawing", group: "File", words: DRAWING_WORDS },
  ...EXPORTS,
  render: RENDER,
  ground: {
    label: "Ground or free the selected component",
    group: "Edit",
    words: ["fix", "float", "anchor", "pin"],
  },
  hide: {
    label: "Hide or show the selected component",
    group: "View",
    words: ["visibility", "invisible"],
    keys: "V",
  },
  isolate: {
    label: "Isolate the selected component",
    group: "View",
    words: ["show only", "hide others"],
    keys: "Shift+V",
  },
  "show-all": {
    label: "Show all components",
    group: "View",
    words: ["unhide", "unisolate", "visibility"],
  },
  "delete-component": {
    label: "Delete the selected component",
    group: "Edit",
    words: ["remove", "erase", "clear"],
  },
  ...HISTORY,
  ...VIEWS,
  shortcuts: SHORTCUTS,
};

/** What a command does here, and why it cannot run now (null when it can). */
export interface CommandAction {
  run: () => void;
  unavailable?: string | null;
}

/**
 * The search's rows: the registry's words with the workspace's actions. A
 * command with no action is one this workspace does not offer right now.
 */
export function commandEntries<Id extends string>(
  specs: Record<Id, CommandSpec>,
  actions: Partial<Record<Id, CommandAction | undefined>>,
): CommandEntry[] {
  return (Object.keys(specs) as Id[]).flatMap((id) => {
    const action = actions[id];
    if (action === undefined) return [];
    const { label, group, words, keys } = specs[id];
    return [
      {
        id,
        label,
        group,
        keywords: words,
        ...(keys === undefined ? {} : { keys }),
        unavailable: action.unavailable ?? null,
        run: action.run,
      },
    ];
  });
}

/** The camera commands, the same in every workspace with a 3D view. */
export function viewActions(): Record<ViewCommandId, CommandAction> {
  const views = useViewCommandStore.getState();
  return {
    "view-front": { run: () => views.request("front") },
    "view-top": { run: () => views.request("top") },
    "view-right": { run: () => views.request("right") },
    "view-iso": { run: () => views.request("iso") },
    "view-fit": { run: () => views.request("fit") },
    "view-home": { run: () => views.request("home") },
    "view-projection": { run: () => views.toggleProjection() },
  };
}

/** One export command per format, all held by the same reason. */
export function exportActions(
  blocked: string | null,
  ask: (format: ExportFormat) => void,
): Record<`export-${ExportFormat}`, CommandAction> {
  const write = (format: ExportFormat): CommandAction => ({
    run: () => ask(format),
    unavailable: blocked,
  });
  return {
    "export-step": write("step"),
    "export-stl": write("stl"),
    "export-3mf": write("3mf"),
    "export-glb": write("glb"),
  };
}
