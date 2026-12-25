/**
 * What a right-click in a sketch offers, by what it is about (right-click.md,
 * "Inside a sketch"). A constraint is listed only when `applyConstraintAction`,
 * the rule the key and the toolbar run, would take the selection; one that is
 * already there stays, gray, in its own words. Nothing here decides again
 * whether a constraint fits.
 */
import {
  AngleIcon,
  CheckIcon,
  CircleIcon,
  CloseIcon,
  CoincidentIcon,
  CollinearIcon,
  ConcentricIcon,
  ConstructionIcon,
  type ContextMenuHeading,
  type ContextMenuItem,
  DiameterIcon,
  DistanceIcon,
  EqualIcon,
  FixedIcon,
  GridSnapIcon,
  HorizontalIcon,
  LineIcon,
  MidpointIcon,
  MoreIcon,
  OffsetIcon,
  ParallelIcon,
  PerpendicularIcon,
  PointIcon,
  RadiusIcon,
  SymmetricIcon,
  TangentIcon,
  VerticalIcon,
  ViewFitIcon,
} from "@loft/design";
import type { ReactNode } from "react";

import { DRAW_TOOLS, MODIFY_TOOLS } from "../../components/sketchTools";
import { commandRow, moreRow } from "../../shortcuts/commandRow";
import type { CommandEntry } from "../../shortcuts/commandSearch";
import {
  SKETCH_COMMANDS,
  type SketchCommandId,
} from "../../shortcuts/commands";
import { useLastCommandStore } from "../../shortcuts/lastCommand";
import { KEY_SNAP } from "../../shortcuts/registry";
import {
  applyConstraintAction,
  type ConstraintAction,
  type ConstraintActionResult,
  deleteSelectedEntities,
  dimensionEditorTarget,
  resolveSketchKey,
  toggleConstruction,
} from "../../sketch/constraints";
import {
  DATUM_LABELS,
  datumFrame,
  datumOf,
  isDatumId,
  withDatums,
} from "../../sketch/datum";
import { flipDriving } from "../../sketch/flipDriving";
import type { SketchSubject } from "../../sketch/menuSubject";
import { pickAnchor, type SketchPick } from "../../sketch/pick";
import { pickMark } from "../../sketch/pickMark";
import { lineFrom } from "../../sketch/placeExactly";
import type { Point2D } from "../../sketch/plane";
import { selectionTouchesProjected } from "../../sketch/project";
import { type SketchState, useSketchStore } from "../../sketch/store";
import type { SketchTool } from "../../sketch/tools";
import { viewShortcut } from "../../viewport/viewCommands";
import { stopToolRow } from "./commandMenu";
import { filled, type PartMenu } from "./viewportMenu";

export interface SketchMenuInput {
  subject: SketchSubject;
  /** The sketch, with `subject` as its selection. */
  state: SketchState;
  /** The sketcher's commands as its search lists them (`sketchCommands`). */
  commands: readonly CommandEntry[];
  /** The last sketch command's id. */
  last: string | null;
  /** What the constraint's mark reads on the sheet: "40", "H". */
  markText: string | null;
  fit: (() => void) | null;
}

const VERB_ICON: Record<ConstraintAction, ReactNode> = {
  distance: <DistanceIcon />,
  radius: <RadiusIcon />,
  diameter: <DiameterIcon />,
  angle: <AngleIcon />,
  horizontal: <HorizontalIcon />,
  vertical: <VerticalIcon />,
  coincident: <CoincidentIcon />,
  parallel: <ParallelIcon />,
  perpendicular: <PerpendicularIcon />,
  collinear: <CollinearIcon />,
  tangent: <TangentIcon />,
  equal: <EqualIcon />,
  symmetric: <SymmetricIcon />,
  midpoint: <MidpointIcon />,
  concentric: <ConcentricIcon />,
  fixed: <FixedIcon />,
};

/** Every verb, in the order the ones a shape does not lead with go to More. */
const VERBS = Object.keys(VERB_ICON) as ConstraintAction[];

const toolIcon = (tool: string): ReactNode =>
  [...DRAW_TOOLS, ...MODIFY_TOOLS].find((row) => row.tool === tool)?.icon;

/** What the picks are, counted by how a constraint sees them. */
interface Shape {
  lines: number;
  rounds: number;
  points: number;
  picks: number;
  /** In words: "2 lines", "1 line, 1 circle". */
  words: string;
}

function shapeOf(state: SketchState): Shape {
  const counts = new Map<string, number>();
  const entities = withDatums(
    state.entities,
    datumFrame(state.datumFrameHalfMm),
  );
  for (const pick of state.selection) {
    const kind =
      pick.kind === "point"
        ? "point"
        : (entities.find((entity) => entity.id === pick.id)?.kind ?? "point");
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  const of = (kind: string) => counts.get(kind) ?? 0;
  return {
    lines: of("line"),
    rounds: of("circle") + of("arc"),
    points: of("point"),
    picks: state.selection.length,
    words: [...counts]
      .map(([kind, count]) => `${count} ${kind}${count === 1 ? "" : "s"}`)
      .join(", "),
  };
}

/** The likeliest verbs for a shape, in the map's order. */
function leadingVerbs({
  lines,
  rounds,
  points,
  picks,
}: Shape): readonly ConstraintAction[] {
  if (picks === 1) {
    return points === 1 ? ["fixed"] : ["distance", "horizontal", "vertical"];
  }
  if (points === 0 && rounds === 0) {
    return ["parallel", "perpendicular", "equal", "collinear", "angle"];
  }
  if (points === 0 && lines === 0) return ["concentric", "equal", "tangent"];
  if (points === 0) return ["tangent"];
  if (points === 1) return ["coincident", "midpoint", "distance"];
  return lines > 0
    ? ["symmetric", "coincident", "distance"]
    : ["coincident", "distance"];
}

/**
 * Would this verb act on part of the selection and quietly leave the rest out?
 * With a line and a circle held, Dimension sizes the line alone. A menu headed
 * "1 line, 1 circle" must not offer that.
 */
function leavesSomeOut(
  action: ConstraintAction,
  result: ConstraintActionResult,
  { lines, picks }: Shape,
): boolean {
  if (picks < 2) return false;
  if (action === "horizontal" || action === "vertical") return lines < picks;
  return (
    result.outcome === "editor" &&
    result.target.subject === undefined &&
    result.target.entityB === null
  );
}

function headingFor(
  picks: readonly SketchPick[],
  shape: Shape,
  state: SketchState,
): ContextMenuHeading {
  const { lines, rounds, points, words } = shape;
  const icon =
    points > 0 && lines + rounds === 0 ? (
      <PointIcon />
    ) : rounds > 0 && lines === 0 ? (
      <CircleIcon />
    ) : (
      <LineIcon />
    );
  const [only] = picks;
  if (picks.length === 1 && only !== undefined) {
    const datum = datumOf(only);
    const label =
      datum !== null
        ? DATUM_LABELS[datum]
        : (pickMark(
            only,
            state.entities,
            { x: 0, y: 0 },
            datumFrame(state.datumFrameHalfMm),
          )?.label ?? "Point");
    return { label, icon };
  }
  return { label: words, icon };
}

/** Rows made from the sketcher's own command entries. */
function rowMaker({ commands, state }: SketchMenuInput) {
  const hasSelection = state.selection.length > 0;
  const shape = shapeOf(state);
  /** Rule 7: the letter is printed when pressing it now does this. */
  const keyLive = (id: SketchCommandId, keys: string | undefined): boolean => {
    if (keys === undefined) return false;
    if (id === "sketch-delete" || keys.toLowerCase() === KEY_SNAP) return true;
    const means = resolveSketchKey(keys, hasSelection);
    if (means === null) return false;
    if (id.startsWith("tool-")) return means.type === "tool";
    if (id === "construction") return means.type === "construction";
    return means.type === "constraint" && id === `constrain-${means.action}`;
  };
  const row = (
    id: SketchCommandId,
    icon: ReactNode,
    over: Partial<ContextMenuItem> = {},
  ): ContextMenuItem[] => {
    const entry = commands.find((command) => command.id === id);
    if (entry === undefined) return [];
    const { danger, ...rest } = over;
    return [
      {
        ...commandRow(
          { ...entry, unavailable: null },
          {
            icon,
            testId: `ctx-${id}`,
            keyLive: keyLive(id, entry.keys),
            ...(danger === undefined ? {} : { danger }),
          },
        ),
        ...rest,
      },
    ];
  };
  const verb = (action: ConstraintAction): ContextMenuItem[] => {
    const id: SketchCommandId = `constrain-${action}`;
    const result = applyConstraintAction(
      action,
      state.selection,
      withDatums(state.entities, datumFrame(state.datumFrameHalfMm)),
      state.constraints,
    );
    if (leavesSomeOut(action, result, shape)) return [];
    if (result.outcome !== "hint") return row(id, VERB_ICON[action]);
    // Refused because it is already there: say so. Any other refusal means the
    // constraint does not fit these picks, so it is left out.
    return result.already === true
      ? row(id, VERB_ICON[action], {
          disabled: true,
          disabledReason: result.hint.replace(/\.$/, ""),
        })
      : [];
  };
  const tool = (
    name: SketchTool,
    over?: Partial<ContextMenuItem>,
  ): ContextMenuItem[] =>
    // The tool in hand is not offered: choosing it would do nothing.
    state.tool === name && over === undefined
      ? []
      : row(`tool-${name}`, toolIcon(name), over);
  return { row, verb, tool };
}

/**
 * Put "Repeat …" on top. If the menu already has that command's row, that row
 * is the one that moves, so nothing shows twice; otherwise the command must be
 * able to start from here.
 */
function withRepeat(menu: PartMenu, input: SketchMenuInput): PartMenu {
  const id = input.last as SketchCommandId | null;
  if (id === null || SKETCH_COMMANDS[id] === undefined) return menu;
  const every = menu.sections.flatMap((section) =>
    section.items.flatMap((item) => [item, ...(item.submenu ?? [])]),
  );
  const { verb, tool } = rowMaker(input);
  const own = every.find((item) => item.key === id);
  const [found] =
    own !== undefined
      ? [own]
      : id.startsWith("tool-")
        ? tool(id.slice("tool-".length) as SketchTool)
        : id.startsWith("constrain-") && input.state.selection.length > 0
          ? verb(id.slice("constrain-".length) as ConstraintAction)
          : [];
  if (found === undefined || found.disabled === true) return menu;
  const without = (items: readonly ContextMenuItem[]): ContextMenuItem[] =>
    items
      .filter((item) => item.key !== id)
      .map((item) =>
        item.submenu === undefined
          ? item
          : { ...item, submenu: without(item.submenu) },
      )
      .filter((item) => item.submenu?.length !== 0);
  return {
    ...menu,
    sections: filled([
      {
        key: "repeat",
        items: [
          {
            ...found,
            key: "repeat",
            label: `Repeat ${SKETCH_COMMANDS[id].label}`,
            "data-testid": "ctx-repeat",
          },
        ],
      },
      ...menu.sections.map((section) => ({
        ...section,
        items: without(section.items),
      })),
    ]),
  };
}

function picksMenu(
  input: SketchMenuInput,
  picks: readonly SketchPick[],
  at: Point2D | null,
): PartMenu {
  const { state } = input;
  const { row, verb, tool } = rowMaker(input);
  const shape = shapeOf(state);
  const [only] = picks;
  const curve =
    picks.length === 1 && only?.kind === "entity" && shape.points === 0
      ? only.id
      : null;
  const point = picks.length === 1 && shape.points === 1 ? only : undefined;

  const lead = leadingVerbs(shape);
  const verbs = lead.flatMap(verb);
  const skip = new Set<ConstraintAction>([
    ...lead,
    // Dimension on a circle IS its diameter.
    ...(lead.includes("distance") ? (["diameter"] as const) : []),
  ]);
  const others = VERBS.filter((action) => !skip.has(action))
    .flatMap(verb)
    .filter((item) => item.disabled !== true);

  const flipped = toggleConstruction(state.selection, state.entities);
  const toConstruction = flipped?.some(
    (entity, index) =>
      entity !== state.entities[index] && entity.construction === true,
  );
  const start =
    point === undefined
      ? null
      : pickAnchor(
          point,
          withDatums(state.entities, datumFrame(state.datumFrameHalfMm)),
          { x: 0, y: 0 },
        );
  const canDelete =
    deleteSelectedEntities(
      state.selection,
      state.entities,
      state.constraints,
    ) !== null;

  return {
    heading: headingFor(picks, shape, state),
    sections: filled([
      { key: "constrain", items: verbs },
      {
        key: "edit",
        items: [
          ...(start === null
            ? []
            : tool("line", {
                key: "line-from-here",
                label: "Line from here",
                shortcut: undefined,
                onSelect: () => lineFrom(start),
                "data-testid": "ctx-line-from-here",
              })),
          ...(flipped === null
            ? []
            : row("construction", <ConstructionIcon />, {
                label:
                  toConstruction === true ? "Construction" : "Normal geometry",
              })),
          ...(curve === null || at === null || isDatumId(curve)
            ? []
            : tool("trim", {
                onSelect: () => {
                  useLastCommandStore.getState().note("sketch", "tool-trim");
                  useSketchStore.getState().requestEdit("trim", curve, at);
                },
              })),
          ...(curve === null || isDatumId(curve)
            ? []
            : tool("offset", {
                onSelect: () => {
                  useSketchStore.getState().setTool("offset");
                  useSketchStore.getState().beginOffset(curve);
                },
              })),
          ...(selectionTouchesProjected(state.selection, state.entities)
            ? [
                {
                  key: "break-link",
                  label: "Break link",
                  icon: <CloseIcon />,
                  onSelect: () => useSketchStore.getState().breakLink(),
                  "data-testid": "ctx-sketch-break-link",
                },
              ]
            : []),
          ...moreRow(others, <MoreIcon />),
        ],
      },
      {
        key: "delete",
        items: canDelete
          ? row("sketch-delete", <CloseIcon />, {
              label: "Delete",
              danger: true,
            })
          : [],
      },
    ]),
  };
}

/** The constraint kinds that are not a verb's own name. */
const MARK_NAMES: Readonly<Record<string, string>> = {
  symmetric_lines: "Symmetric",
  offset: "Offset",
};

function constraintMenu(input: SketchMenuInput, index: number): PartMenu {
  const { state, markText } = input;
  const constraint = state.constraints[index];
  if (constraint === undefined) return { sections: [] };
  const target = dimensionEditorTarget(constraint, index);
  const remove: ContextMenuItem = {
    key: "delete",
    label: "Delete",
    icon: <CloseIcon />,
    shortcut: "Del",
    danger: true,
    onSelect: () => useSketchStore.getState().removeConstraint(index),
    "data-testid": "ctx-constraint-delete",
  };
  if (target === null) {
    const id = `constrain-${constraint.kind}` as SketchCommandId;
    return {
      heading: {
        label:
          MARK_NAMES[constraint.kind] ??
          SKETCH_COMMANDS[id]?.label ??
          "Constraint",
        icon: VERB_ICON[constraint.kind as ConstraintAction] ?? <OffsetIcon />,
      },
      sections: [{ key: "delete", items: [remove] }],
    };
  }
  return {
    heading: {
      label: markText ?? target.noun,
      icon: VERB_ICON[target.kind],
      ...(markText === null ? {} : { detail: target.noun }),
    },
    sections: [
      {
        key: "dimension",
        items: [
          {
            key: "edit-value",
            label: "Edit value",
            icon: <DistanceIcon />,
            onSelect: () => useSketchStore.getState().editDimension(index),
            "data-testid": "ctx-dimension-edit",
          },
          {
            key: "driving",
            // Driving sets the size; driven only reports it.
            label: target.initialDriving ? "Make driven" : "Make driving",
            icon: <FixedIcon />,
            onSelect: () => flipDriving(index),
            "data-testid": "ctx-dimension-driving",
          },
        ],
      },
      { key: "delete", items: [remove] },
    ],
  };
}

function emptyMenu(input: SketchMenuInput): PartMenu {
  const { state, fit } = input;
  const { row, tool } = rowMaker(input);
  // A new sketch with nothing in it has nothing to finish.
  const nothingDrawn = state.featureId === null && state.entities.length === 0;
  return {
    sections: filled([
      { key: "tool", items: stopToolRow(state) },
      {
        key: "finish",
        items: row("finish-sketch", <CheckIcon />, {
          ...(state.featureId === null ? { label: "Save sketch" } : {}),
          ...(nothingDrawn
            ? { disabled: true, disabledReason: "Nothing drawn yet" }
            : {}),
        }),
      },
      {
        key: "draw",
        items: [
          ...tool("line"),
          ...tool("rect"),
          ...tool("circle"),
          ...(state.dimensionPick === "distance"
            ? []
            : row("constrain-distance", <DistanceIcon />)),
          ...tool("trim"),
        ],
      },
      {
        key: "view",
        items: [
          ...(fit === null
            ? []
            : [
                {
                  key: "view-fit",
                  label: "Fit",
                  icon: <ViewFitIcon />,
                  shortcut: viewShortcut("fit"),
                  onSelect: fit,
                  "data-testid": "ctx-view-fit",
                },
              ]),
          ...row("grid-snap", <GridSnapIcon />, {
            label: state.snapEnabled
              ? "Turn grid snap off"
              : "Turn grid snap on",
          }),
        ],
      },
    ]),
  };
}

export function sketchMenu(input: SketchMenuInput): PartMenu {
  const { subject } = input;
  if (subject.kind === "constraint")
    return constraintMenu(input, subject.index);
  return withRepeat(
    subject.kind === "picks"
      ? picksMenu(input, subject.picks, subject.at)
      : emptyMenu(input),
    input,
  );
}

/** Rows that leave the old selection standing when they are chosen. */
export const KEEPS_SELECTION: ReadonlySet<string> = new Set([
  "view-fit",
  "grid-snap",
]);
