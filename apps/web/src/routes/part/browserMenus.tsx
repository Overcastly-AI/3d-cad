/**
 * The part browser's right-click menus. The order is the shared map's
 * (docs/design/workspace-redesign/right-click.md, "Tree, bodies and
 * timeline"): likeliest first, Delete last, and More just above it. An action
 * the 3D view's menu has too keeps that menu's name, icon and shortcut. A row that can never apply is left out; one that is blocked
 * for now stays, with the reason.
 *
 * Built when the menu opens, so every line reads the state of that moment.
 */
import {
  AxisIcon,
  BodyIcon,
  CloseIcon,
  type ContextMenuItem,
  DatumIcon,
  EyeGhostIcon,
  EyeIcon,
  EyeOffIcon,
  IsolateIcon,
  MaterialIcon,
  MoreIcon,
  RenameIcon,
  SketchIcon,
  SuppressIcon,
  UsedByIcon,
  VerbGlyph,
} from "@loft/design";

import type { FeatureResponse } from "../../api/parts";
import { featureReferenceIds } from "../../components/featureOrder";
import type { FeatureMoves } from "../../components/partBrowser/PartBrowser";
import {
  MESH_NOT_SPLIT,
  originKey,
  type OriginEntity,
} from "../../components/partBrowser/rows";
import type { BodyInfo } from "../../features/bodies";
import { featureUsers, isSketch } from "../../features/partBrowser";
import {
  featureKey,
  usePartBrowserStore,
  type BrowserGroup,
} from "../../features/partBrowserStore";
import { scopeFeature } from "../../features/patternScope";
import { featureUpdate, updateToLabel } from "../../features/pluginUpdate";
import { barSlotIndex, rollbackIdForSlot } from "../../features/rollback";
import {
  bodyKey,
  bodyMode,
  entityIsDrawn,
  hiddenBodyCount,
  ORIGIN_PLANES,
  originPlaneKey,
  sketchIsDrawn,
  sketchKey,
  usePartViewStore,
} from "../../viewport/partView";
import { moreRow } from "../../shortcuts/commandRow";
import { PART_COMMANDS } from "../../shortcuts/commands";
import { KEY_ISOLATE } from "../../shortcuts/registry";
import type { PickerActions } from "./pickerMenus";
import { filled, partIcon, pickerRows, type PartMenu } from "./viewportMenu";

type Item = ContextMenuItem | false | null | undefined;

const present = (items: readonly Item[]): ContextMenuItem[] =>
  items.filter((item): item is ContextMenuItem => Boolean(item));

/** A menu about *heading*, without the lines that do not apply. */
function menu(
  heading: PartMenu["heading"],
  parts: readonly (readonly [key: string, items: readonly Item[]])[],
): PartMenu {
  return {
    heading,
    sections: filled(
      parts.map(([key, items]) => ({ key, items: present(items) })),
    ),
  };
}

/** Fold a menu's less likely lines into its one submenu. */
const more = (...items: readonly Item[]): ContextMenuItem[] =>
  moreRow(present(items), <MoreIcon />);

/** A command the toolbar has too: its name, icon and key. */
const command = (id: "extrude" | "pattern" | "mirror" | "combine") => {
  const { label, keys } = PART_COMMANDS[id];
  return {
    key: id,
    label,
    icon: partIcon(id),
    ...(keys === undefined ? {} : { shortcut: keys }),
  };
};

/** The 3D view's row of the same name, on a plane instead of a face. */
const SKETCH_HERE = {
  key: "sketch-here",
  label: "New sketch here",
  icon: <SketchIcon />,
  ...(PART_COMMANDS.sketch.keys === undefined
    ? {}
    : { shortcut: PART_COMMANDS.sketch.keys }),
};

const KEY_SHOW = KEY_ISOLATE.toUpperCase();
/** Isolates, and shows everything again once something is hidden. */
const KEY_ISOLATES = `Shift+${KEY_SHOW}`;

const SKETCH_OPEN = "Finish the open sketch first";

export interface FeatureMenuContext {
  features: readonly FeatureResponse[];
  /** The feature the timeline is rolled back to, or null at the end. */
  rollbackId: string | null;
  /** Why the timeline cannot move just now. */
  rollbackBlocked: string | undefined;
  hasBody: boolean;
  /** A sketch is open: a command that starts another thing waits. */
  sketching: boolean;
  deletingId: string | null;
  suppressingId: string | null;
  /** Sketches an extrude can be made from. */
  closedProfileIds: ReadonlySet<string>;
  moves: FeatureMoves | undefined;
  edit: (feature: FeatureResponse) => void;
  rename: (feature: FeatureResponse) => void;
  toggleSuppress: (feature: FeatureResponse) => void;
  requestDelete: (feature: FeatureResponse) => void;
  openScopedVerb: (
    verb: "pattern" | "mirror",
    feature: FeatureResponse,
  ) => void;
  updatePlugins: (featureIds: readonly string[] | null) => void;
  moveRollback: (featureId: string | null) => void;
  extrude: (sketchId: string) => void;
  /** Start a sketch on this datum plane; undefined where it has no place. */
  sketchOn: ((feature: FeatureResponse) => void) | undefined;
}

/** A feature's row, and its mark on the timeline. */
export function featureMenu(
  feature: FeatureResponse,
  at: FeatureMenuContext,
): PartMenu {
  const { features } = at;
  const index = features.findIndex((f) => f.id === feature.id);
  const type = feature.feature.type;
  const update = featureUpdate(feature);
  const wait = at.sketching
    ? { disabled: true, disabledReason: SKETCH_OPEN }
    : {};
  const referenced = new Set(featureReferenceIds(feature));
  const sketches = isSketch(feature)
    ? []
    : features.filter((f) => isSketch(f) && referenced.has(f.id));
  const users = featureUsers(features).get(feature.id) ?? [];
  const stop = barSlotIndex(features, at.rollbackId);
  const rolledBack = index > stop;
  // Only what the kernel can repeat on its own: a fillet has no tool to copy.
  const repeats = at.hasBody && scopeFeature(feature) !== null;
  const view = usePartViewStore.getState();
  const drawn =
    type === "sketch" && !rolledBack
      ? sketchIsDrawn(view.view, feature.id, view.bodyPresent)
      : null;
  const { moves } = at;
  const cannotMove = "It has no place to go that way";
  const editSketches = sketches.map((sketch, i) => ({
    key: `edit-sketch-${sketch.id}`,
    label: sketches.length === 1 ? "Edit sketch" : `Edit ${sketch.name}`,
    icon: <SketchIcon />,
    onSelect: () => at.edit(sketch),
    "data-testid":
      i === 0 ? "tree-ctx-edit-sketch" : `tree-ctx-edit-sketch-${i}`,
  }));
  // A loft can have many: past two they would push the rest off the menu.
  const sketchesFit = editSketches.length <= 2;
  const rollback = {
    disabled: at.rollbackBlocked !== undefined,
    ...(at.rollbackBlocked === undefined
      ? {}
      : { disabledReason: at.rollbackBlocked }),
  };
  return menu({ label: feature.name, icon: <VerbGlyph verb={type} /> }, [
    [
      "edit",
      [
        {
          key: "edit",
          label: "Edit",
          icon: <VerbGlyph verb={type} />,
          shortcut: "Enter",
          onSelect: () => at.edit(feature),
          "data-testid": "tree-ctx-edit",
        },
        ...(sketchesFit ? editSketches : []),
        at.closedProfileIds.has(feature.id) &&
          !rolledBack && {
            ...command("extrude"),
            ...wait,
            onSelect: () => at.extrude(feature.id),
            "data-testid": "tree-ctx-extrude",
          },
        at.sketchOn !== undefined &&
          !rolledBack && {
            ...SKETCH_HERE,
            ...wait,
            onSelect: () => at.sketchOn?.(feature),
            "data-testid": "tree-ctx-sketch-here",
          },
        {
          key: "rename",
          label: "Rename",
          icon: <RenameIcon />,
          shortcut: "F2",
          onSelect: () => at.rename(feature),
          "data-testid": "tree-ctx-rename",
        },
      ],
    ],
    [
      "build",
      [
        index !== stop && {
          key: "roll-back",
          label: rolledBack ? "Roll forward to here" : "Roll back to here",
          ...rollback,
          onSelect: () => at.moveRollback(rollbackIdForSlot(features, index)),
          "data-testid": "tree-ctx-roll-back",
        },
        at.rollbackId !== null && {
          key: "roll-to-end",
          label: "Roll to end",
          ...rollback,
          onSelect: () => at.moveRollback(null),
          "data-testid": "tree-ctx-roll-to-end",
        },
        {
          key: "suppress",
          label:
            feature.feature.suppressed === true ? "Unsuppress" : "Suppress",
          icon: <SuppressIcon />,
          disabled: at.suppressingId !== null,
          disabledReason: "Another change is being saved",
          onSelect: () => at.toggleSuppress(feature),
          "data-testid": "tree-ctx-suppress",
        },
      ],
    ],
    [
      "repeat",
      repeats
        ? [
            {
              ...command("pattern"),
              ...wait,
              onSelect: () => at.openScopedVerb("pattern", feature),
              "data-testid": "tree-ctx-pattern",
            },
            {
              ...command("mirror"),
              ...wait,
              onSelect: () => at.openScopedVerb("mirror", feature),
              "data-testid": "tree-ctx-mirror",
            },
          ]
        : [],
    ],
    [
      "last",
      [
        ...more(
          ...(sketchesFit ? [] : editSketches),
          update !== null && {
            key: "update",
            label: updateToLabel(update.toVersion),
            onSelect: () => at.updatePlugins([feature.id]),
            "data-testid": "tree-ctx-update",
          },
          drawn !== null && {
            key: "view",
            label: drawn ? "Hide sketch" : "Show sketch",
            icon: drawn ? <EyeOffIcon /> : <EyeIcon />,
            shortcut: KEY_SHOW,
            onSelect: () =>
              usePartViewStore.getState().toggle(sketchKey(feature.id)),
            "data-testid": "tree-ctx-view",
          },
          {
            key: "users",
            label: "Show what uses it",
            icon: <UsedByIcon />,
            disabled: users.length === 0,
            disabledReason: "Nothing uses it",
            onSelect: () =>
              usePartBrowserStore.getState().showUsersOf(feature.id),
            "data-testid": "tree-ctx-users",
          },
          moves !== undefined && {
            key: "move-up",
            label: moves.sideways ? "Move earlier" : "Move up",
            shortcut: moves.sideways ? "Alt+←" : "Alt+↑",
            disabled: moves.up === undefined,
            disabledReason: cannotMove,
            onSelect: () => moves.up?.(),
            "data-testid": "tree-ctx-move-up",
          },
          moves !== undefined && {
            key: "move-down",
            label: moves.sideways ? "Move later" : "Move down",
            shortcut: moves.sideways ? "Alt+→" : "Alt+↓",
            disabled: moves.down === undefined,
            disabledReason: cannotMove,
            onSelect: () => moves.down?.(),
            "data-testid": "tree-ctx-move-down",
          },
        ),
        {
          key: "delete",
          label: "Delete",
          icon: <CloseIcon />,
          shortcut: "Del",
          danger: true,
          disabled: at.deletingId === feature.id,
          onSelect: () => at.requestDelete(feature),
          "data-testid": "tree-ctx-delete",
        },
      ],
    ],
  ]);
}

export function bodyMenu(
  body: BodyInfo,
  at: {
    /** The feature that made it, if the browser has a row for it. */
    madeBy: FeatureResponse | undefined;
    sketching: boolean;
    rename: (body: BodyInfo) => void;
    edit: (feature: FeatureResponse) => void;
    /** What it is made of, and how it looks. */
    openMaterial?: ((body: BodyInfo) => void) | undefined;
    openAppearance: ((body: BodyInfo) => void) | undefined;
    openCombine: () => void;
  },
): PartMenu {
  const { view, bodies, sketchOpen, partitioned } = usePartViewStore.getState();
  const store = () => usePartViewStore.getState();
  const key = bodyKey(body.baseFeatureId);
  const mode = bodyMode(view, key, sketchOpen);
  const hidden = hiddenBodyCount(view, bodies);
  const oneBody = bodies.length < 2;
  const { madeBy } = at;
  const isolates = hidden === 0;
  return menu({ label: body.label, icon: <BodyIcon /> }, [
    [
      "view",
      [
        {
          key: "hide",
          label: mode === "hidden" ? "Show" : "Hide",
          icon: mode === "hidden" ? <EyeIcon /> : <EyeOffIcon />,
          shortcut: KEY_SHOW,
          disabled: !partitioned,
          disabledReason: MESH_NOT_SPLIT,
          onSelect: () => store().toggle(key),
          "data-testid": "body-ctx-hide",
        },
        {
          key: "isolate",
          label: "Isolate",
          icon: <IsolateIcon />,
          ...(isolates ? { shortcut: KEY_ISOLATES } : {}),
          disabled: oneBody || !partitioned,
          disabledReason: oneBody
            ? "This part has only one body"
            : MESH_NOT_SPLIT,
          onSelect: () => store().isolate(key),
          "data-testid": "body-ctx-isolate",
        },
      ],
    ],
    [
      "body",
      [
        {
          key: "rename",
          label: "Rename",
          icon: <RenameIcon />,
          shortcut: "F2",
          onSelect: () => at.rename(body),
          "data-testid": "body-ctx-rename",
        },
        at.openMaterial !== undefined && {
          key: "material",
          label: "Material",
          icon: <MaterialIcon />,
          onSelect: () => at.openMaterial?.(body),
          "data-testid": "body-ctx-material",
        },
        at.openAppearance !== undefined && {
          key: "appearance",
          label: PART_COMMANDS.appearance.label,
          icon: partIcon("appearance"),
          onSelect: () => at.openAppearance?.(body),
          "data-testid": "body-ctx-appearance",
        },
        !oneBody && {
          ...command("combine"),
          ...(at.sketching
            ? { disabled: true, disabledReason: SKETCH_OPEN }
            : {}),
          onSelect: at.openCombine,
          "data-testid": "body-ctx-combine",
        },
      ],
    ],
    [
      "last",
      [
        {
          key: "show-all",
          label: "Show all",
          icon: <EyeIcon />,
          shortcut: KEY_ISOLATES,
          disabled: hidden === 0,
          disabledReason: "Every body is already shown",
          onSelect: () => store().showAll(),
          "data-testid": "body-ctx-show-all",
        },
        ...more(
          {
            key: "ghost",
            label: mode === "ghost" ? "Solid" : "Ghost",
            icon: <EyeGhostIcon />,
            disabled: !partitioned,
            disabledReason: MESH_NOT_SPLIT,
            onSelect: () =>
              store().setMode(key, mode === "ghost" ? "solid" : "ghost"),
            "data-testid": "body-ctx-ghost",
          },
          madeBy !== undefined && {
            key: "edit",
            label: `Edit ${madeBy.name}`,
            icon: <VerbGlyph verb={madeBy.feature.type} />,
            shortcut: "Enter",
            onSelect: () => at.edit(madeBy),
            "data-testid": "body-ctx-edit",
          },
        ),
      ],
    ],
  ]);
}

export function originMenu(
  entity: OriginEntity,
  at: { sketching: boolean; sketchOn: (entity: OriginEntity) => void },
): PartMenu {
  const key = originKey(entity);
  const drawn = entityIsDrawn(usePartViewStore.getState().view, key);
  const heading = {
    label: `${entity.name} ${entity.kind}`,
    icon: entity.kind === "plane" ? <DatumIcon /> : <AxisIcon />,
  };
  return menu(heading, [
    [
      "origin",
      [
        entity.kind === "plane" && {
          ...SKETCH_HERE,
          ...(at.sketching
            ? { disabled: true, disabledReason: SKETCH_OPEN }
            : {}),
          onSelect: () => at.sketchOn(entity),
          "data-testid": "origin-ctx-sketch",
        },
        {
          key: "view",
          label: drawn ? "Hide" : "Show",
          icon: drawn ? <EyeOffIcon /> : <EyeIcon />,
          shortcut: KEY_SHOW,
          onSelect: () => usePartViewStore.getState().toggle(key),
          "data-testid": "origin-ctx-view",
        },
      ],
    ],
  ]);
}

export function groupMenu(
  group: BrowserGroup,
  /** The features with something under them. */
  folding: readonly FeatureResponse[],
  /** The picker on every body of the part at once. */
  picker: PickerActions,
): PartMenu {
  const view = usePartViewStore.getState();
  if (group === "bodies") {
    return menu({ label: "Bodies" }, [
      [
        "bodies",
        [
          {
            key: "show-all",
            label: "Show all",
            icon: <EyeIcon />,
            shortcut: KEY_ISOLATES,
            disabled: hiddenBodyCount(view.view, view.bodies) === 0,
            disabledReason: "Every body is already shown",
            onSelect: view.showAll,
            "data-testid": "group-ctx-show-all",
          },
        ],
      ],
      ["picker", pickerRows(picker, "group-ctx")],
    ]);
  }
  if (group === "origin") {
    const planes = ORIGIN_PLANES.map(originPlaneKey);
    const drawn = planes.every((key) => entityIsDrawn(view.view, key));
    return menu({ label: "Origin" }, [
      [
        "origin",
        [
          {
            key: "planes",
            label: drawn ? "Hide all planes" : "Show all planes",
            icon: drawn ? <EyeOffIcon /> : <EyeIcon />,
            onSelect: () =>
              planes.forEach((key) =>
                usePartViewStore
                  .getState()
                  .setMode(key, drawn ? "hidden" : "solid"),
              ),
            "data-testid": "group-ctx-planes",
          },
        ],
      ],
    ]);
  }
  const keys = folding.map((feature) => featureKey(feature.id));
  const setAll = (open: boolean) => () =>
    usePartBrowserStore.getState().setManyOpen(keys, open);
  return menu({ label: "Features" }, [
    [
      "features",
      [
        {
          key: "open-all",
          label: "Open all",
          disabled: keys.length === 0,
          disabledReason: "Nothing here folds",
          onSelect: setAll(true),
          "data-testid": "group-ctx-open-all",
        },
        {
          key: "close-all",
          label: "Close all",
          disabled: keys.length === 0,
          disabledReason: "Nothing here folds",
          onSelect: setAll(false),
          "data-testid": "group-ctx-close-all",
        },
      ],
    ],
  ]);
}
