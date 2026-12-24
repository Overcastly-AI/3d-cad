/**
 * The part workspace's commands for the command search (benchmark 2026-12,
 * item 14). Pure: `PartPage` hands in the same openers and the same gates its
 * create-shortcut handler and the band use, so the search can never run a verb
 * the band would refuse. Shortcuts are read from the registry, never written
 * here, so each row teaches the key that actually fires.
 */
import {
  CHORD_SAVE_VERSION,
  KEY_MEASURE,
  KEY_PARAMETERS,
  KEY_SHORTCUT_SHEET,
  PART_CREATE_SHORTCUTS,
  type PartVerbId,
} from "../../shortcuts/registry";
import type { CommandEntry } from "../../shortcuts/commandSearch";
import {
  PROJECTION_SHORTCUT,
  VIEW_SHORTCUTS,
} from "../../viewport/viewCommands";

type ViewKind = (typeof VIEW_SHORTCUTS)[string];

export interface PartCommandInput {
  hasBody: boolean;
  hasSolvedSketch: boolean;
  canSweep: boolean;
  canLoft: boolean;
  bodyCount: number;
  /** The Rib command (RIB-WEB), a menu verb with no letter of its own. */
  rib?: { ready: boolean; run: () => void };
  openers: Partial<Record<PartVerbId, () => void>>;
  measure: () => void;
  /** Toggle the section view (benchmark 2026-12, item 11). */
  section?: () => void;
  /** Open the Appearance panel. */
  appearance?: () => void;
  parameters: () => void;
  saveVersion: () => void;
  view: (kind: ViewKind) => void;
  toggleProjection: () => void;
  shortcutSheet: () => void;
}

/** Other words an engineer types for a verb (SolidWorks' and Onshape's names). */
const KEYWORDS: Partial<Record<PartVerbId, readonly string[]>> = {
  extrude: ["pad", "pocket", "boss", "cut"],
  revolve: ["turn", "lathe"],
  fillet: ["round"],
  pattern: ["array", "circular", "linear"],
  hole: ["drill", "counterbore", "countersink"],
  shell: ["hollow"],
  draft: ["taper"],
  combine: ["boolean", "union", "join", "subtract"],
  sketch: ["draw", "profile"],
};

const VIEW_LABEL: Record<ViewKind, string> = {
  front: "Front view",
  top: "Top view",
  right: "Right view",
  iso: "Isometric view",
  fit: "Fit to the model",
  home: "Home view",
};

export function partCommands(input: PartCommandInput): CommandEntry[] {
  const gate: Record<string, string | null> = {
    sketch: null,
    extrude: input.hasSolvedSketch ? null : "needs a solved sketch",
    revolve: input.hasSolvedSketch ? null : "needs a solved sketch",
    sweep: input.canSweep ? null : "needs a profile and a path",
    loft: input.canLoft ? null : "needs two profiles",
  };
  const verbs: CommandEntry[] = PART_CREATE_SHORTCUTS.flatMap((entry) => {
    const open = input.openers[entry.id];
    if (open === undefined) return [];
    const unavailable =
      entry.id in gate
        ? (gate[entry.id] ?? null)
        : input.hasBody
          ? null
          : "needs a body";
    return [
      {
        id: entry.id,
        label: entry.action,
        group: "Model",
        keys: entry.keys,
        ...(KEYWORDS[entry.id] ? { keywords: KEYWORDS[entry.id] } : {}),
        unavailable,
        run: open,
      },
    ];
  });
  const combine = input.openers.combine;
  if (combine !== undefined) {
    verbs.push({
      id: "combine",
      label: "Combine",
      group: "Model",
      keywords: KEYWORDS.combine,
      unavailable: input.bodyCount >= 2 ? null : "needs two bodies",
      run: combine,
    });
  }
  if (input.rib !== undefined) {
    verbs.push({
      id: "rib",
      label: "Rib",
      group: "Model",
      keywords: ["web", "gusset", "stiffener", "thin wall"],
      unavailable: input.rib.ready ? null : "needs a body and an open sketch",
      run: input.rib.run,
    });
  }
  const views: CommandEntry[] = Object.entries(VIEW_SHORTCUTS).map(
    ([key, kind]) => ({
      id: `view-${kind}`,
      label: VIEW_LABEL[kind],
      group: "View",
      keys: key,
      keywords: ["camera", "orient"],
      unavailable: null,
      run: () => input.view(kind),
    }),
  );
  views.push({
    id: "view-projection",
    label: "Perspective or orthographic",
    group: "View",
    keys: PROJECTION_SHORTCUT,
    keywords: ["projection", "camera"],
    unavailable: null,
    run: input.toggleProjection,
  });
  return [
    ...verbs,
    {
      id: "measure",
      label: "Measure",
      group: "Inspect",
      keys: KEY_MEASURE.toUpperCase(),
      keywords: ["distance", "dimension"],
      unavailable: null,
      run: input.measure,
    },
    ...(input.section === undefined
      ? []
      : [
          {
            id: "section",
            label: "Section view",
            group: "Inspect",
            keywords: ["section analysis", "cut", "clip", "cross section"],
            unavailable: input.hasBody ? null : "needs a body",
            run: input.section,
          },
        ]),
    ...(input.appearance === undefined
      ? []
      : [
          {
            id: "appearance",
            label: "Appearance",
            group: "Inspect",
            keywords: ["colour", "color", "finish", "paint", "material look"],
            unavailable: input.hasBody ? null : "needs a body",
            run: input.appearance,
          },
        ]),
    {
      id: "parameters",
      label: "Parameters",
      group: "Inspect",
      keys: KEY_PARAMETERS,
      keywords: ["variables", "equations"],
      unavailable: null,
      run: input.parameters,
    },
    {
      id: "save-version",
      label: "Save a version",
      group: "File",
      keys: CHORD_SAVE_VERSION,
      keywords: ["milestone", "history"],
      unavailable: null,
      run: input.saveVersion,
    },
    ...views,
    {
      id: "shortcuts",
      label: "Keyboard shortcuts",
      group: "Help",
      keys: KEY_SHORTCUT_SHEET,
      keywords: ["keys", "help", "bindings"],
      unavailable: null,
      run: input.shortcutSheet,
    },
  ];
}
