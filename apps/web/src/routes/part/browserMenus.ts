/**
 * The part browser's right-click menus. The order is the shared map's
 * (docs/design/workspace-redesign/right-click.md, "Tree, bodies and
 * timeline"): likeliest first, Delete last, and what the map puts under More
 * just above it. A row that can never apply is left out; one that is blocked
 * for now stays, with the reason.
 *
 * Built when the menu opens, so every line reads the state of that moment.
 */
import type { ContextMenuItem, ContextMenuSection } from "@loft/design";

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

type Item = ContextMenuItem | false | null | undefined;

/** A menu's sections, without the lines that do not apply. */
function sections(
  parts: readonly (readonly [key: string, items: readonly Item[]])[],
): ContextMenuSection[] {
  return parts
    .map(([key, items]) => ({
      key,
      items: items.filter((item): item is ContextMenuItem => Boolean(item)),
    }))
    .filter((section) => section.items.length > 0);
}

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
export function featureMenuSections(
  feature: FeatureResponse,
  at: FeatureMenuContext,
): ContextMenuSection[] {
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
  return sections([
    [
      "edit",
      [
        {
          key: "edit",
          label: "Edit",
          shortcut: "Enter",
          onSelect: () => at.edit(feature),
          "data-testid": "tree-ctx-edit",
        },
        ...sketches.map((sketch, i) => ({
          key: `edit-sketch-${sketch.id}`,
          label: sketches.length === 1 ? "Edit sketch" : `Edit ${sketch.name}`,
          onSelect: () => at.edit(sketch),
          "data-testid":
            i === 0 ? "tree-ctx-edit-sketch" : `tree-ctx-edit-sketch-${i}`,
        })),
        at.closedProfileIds.has(feature.id) &&
          !rolledBack && {
            key: "extrude",
            label: "Extrude",
            ...wait,
            onSelect: () => at.extrude(feature.id),
            "data-testid": "tree-ctx-extrude",
          },
        at.sketchOn !== undefined &&
          !rolledBack && {
            key: "sketch-here",
            label: "New sketch here",
            ...wait,
            onSelect: () => at.sketchOn?.(feature),
            "data-testid": "tree-ctx-sketch-here",
          },
        {
          key: "rename",
          label: "Rename",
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
          disabled: at.rollbackBlocked !== undefined,
          disabledReason: at.rollbackBlocked,
          onSelect: () => at.moveRollback(rollbackIdForSlot(features, index)),
          "data-testid": "tree-ctx-roll-back",
        },
        at.rollbackId !== null && {
          key: "roll-to-end",
          label: "Roll to end",
          disabled: at.rollbackBlocked !== undefined,
          disabledReason: at.rollbackBlocked,
          onSelect: () => at.moveRollback(null),
          "data-testid": "tree-ctx-roll-to-end",
        },
        {
          key: "suppress",
          label:
            feature.feature.suppressed === true ? "Unsuppress" : "Suppress",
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
              key: "pattern",
              label: "Pattern",
              ...wait,
              onSelect: () => at.openScopedVerb("pattern", feature),
              "data-testid": "tree-ctx-pattern",
            },
            {
              key: "mirror",
              label: "Mirror",
              ...wait,
              onSelect: () => at.openScopedVerb("mirror", feature),
              "data-testid": "tree-ctx-mirror",
            },
          ]
        : [],
    ],
    [
      "more",
      [
        update !== null && {
          key: "update",
          label: updateToLabel(update.toVersion),
          onSelect: () => at.updatePlugins([feature.id]),
          "data-testid": "tree-ctx-update",
        },
        drawn !== null && {
          key: "view",
          label: drawn ? "Hide sketch" : "Show sketch",
          shortcut: "V",
          onSelect: () =>
            usePartViewStore.getState().toggle(sketchKey(feature.id)),
          "data-testid": "tree-ctx-view",
        },
        {
          key: "users",
          label: "Show what uses it",
          disabled: users.length === 0,
          disabledReason: "Nothing uses it",
          onSelect: () =>
            usePartBrowserStore.getState().showUsersOf(feature.id),
          "data-testid": "tree-ctx-users",
        },
        moves !== undefined && {
          key: "move-up",
          label: "Move up",
          shortcut: "Alt+↑",
          disabled: moves.up === undefined,
          disabledReason: cannotMove,
          onSelect: () => moves.up?.(),
          "data-testid": "tree-ctx-move-up",
        },
        moves !== undefined && {
          key: "move-down",
          label: "Move down",
          shortcut: "Alt+↓",
          disabled: moves.down === undefined,
          disabledReason: cannotMove,
          onSelect: () => moves.down?.(),
          "data-testid": "tree-ctx-move-down",
        },
      ],
    ],
    [
      "delete",
      [
        {
          key: "delete",
          label: "Delete",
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

export function bodyMenuSections(
  body: BodyInfo,
  at: {
    /** The feature that made it, if the browser has a row for it. */
    madeBy: FeatureResponse | undefined;
    sketching: boolean;
    rename: (body: BodyInfo) => void;
    edit: (feature: FeatureResponse) => void;
    openAppearance: (() => void) | undefined;
    openCombine: () => void;
  },
): ContextMenuSection[] {
  const { view, bodies, sketchOpen, partitioned } = usePartViewStore.getState();
  const store = () => usePartViewStore.getState();
  const key = bodyKey(body.baseFeatureId);
  const mode = bodyMode(view, key, sketchOpen);
  const hidden = hiddenBodyCount(view, bodies);
  const oneBody = bodies.length < 2;
  const { madeBy } = at;
  // Shift+V isolates, and brings everything back once something is hidden.
  const isolates = hidden === 0;
  return sections([
    [
      "view",
      [
        {
          key: "hide",
          label: mode === "hidden" ? "Show" : "Hide",
          shortcut: "V",
          disabled: !partitioned,
          disabledReason: MESH_NOT_SPLIT,
          onSelect: () => store().toggle(key),
          "data-testid": "body-ctx-hide",
        },
        {
          key: "isolate",
          label: "Isolate",
          ...(isolates ? { shortcut: "⇧V" } : {}),
          disabled: oneBody || !partitioned,
          disabledReason: oneBody
            ? "This part has only one body"
            : MESH_NOT_SPLIT,
          onSelect: () => store().isolate(key),
          "data-testid": "body-ctx-isolate",
        },
        {
          key: "rename",
          label: "Rename",
          shortcut: "F2",
          onSelect: () => at.rename(body),
          "data-testid": "body-ctx-rename",
        },
        at.openAppearance !== undefined && {
          key: "appearance",
          label: "Appearance…",
          onSelect: () => at.openAppearance?.(),
          "data-testid": "body-ctx-appearance",
        },
        !oneBody && {
          key: "combine",
          label: "Combine",
          ...(at.sketching
            ? { disabled: true, disabledReason: SKETCH_OPEN }
            : {}),
          onSelect: at.openCombine,
          "data-testid": "body-ctx-combine",
        },
        {
          key: "show-all",
          label: "Show all",
          ...(isolates ? {} : { shortcut: "⇧V" }),
          disabled: hidden === 0,
          disabledReason: "Every body is already shown",
          onSelect: () => store().showAll(),
          "data-testid": "body-ctx-show-all",
        },
      ],
    ],
    [
      "more",
      [
        {
          key: "ghost",
          label: mode === "ghost" ? "Solid" : "Ghost",
          disabled: !partitioned,
          disabledReason: MESH_NOT_SPLIT,
          onSelect: () =>
            store().setMode(key, mode === "ghost" ? "solid" : "ghost"),
          "data-testid": "body-ctx-ghost",
        },
        madeBy !== undefined && {
          key: "edit",
          label: `Edit ${madeBy.name}`,
          shortcut: "Enter",
          onSelect: () => at.edit(madeBy),
          "data-testid": "body-ctx-edit",
        },
      ],
    ],
  ]);
}

export function originMenuSections(
  entity: OriginEntity,
  at: { sketching: boolean; sketchOn: (entity: OriginEntity) => void },
): ContextMenuSection[] {
  const key = originKey(entity);
  const drawn = entityIsDrawn(usePartViewStore.getState().view, key);
  return sections([
    [
      "origin",
      [
        entity.kind === "plane" && {
          key: "sketch",
          label: "New sketch here",
          ...(at.sketching
            ? { disabled: true, disabledReason: SKETCH_OPEN }
            : {}),
          onSelect: () => at.sketchOn(entity),
          "data-testid": "origin-ctx-sketch",
        },
        {
          key: "view",
          label: drawn ? "Hide" : "Show",
          shortcut: "V",
          onSelect: () => usePartViewStore.getState().toggle(key),
          "data-testid": "origin-ctx-view",
        },
      ],
    ],
  ]);
}

export function groupMenuSections(
  group: BrowserGroup,
  /** The features with something under them. */
  folding: readonly FeatureResponse[],
): ContextMenuSection[] {
  const view = usePartViewStore.getState();
  if (group === "bodies") {
    return sections([
      [
        "bodies",
        [
          {
            key: "show-all",
            label: "Show all bodies",
            disabled: hiddenBodyCount(view.view, view.bodies) === 0,
            disabledReason: "Every body is already shown",
            onSelect: view.showAll,
            "data-testid": "group-ctx-show-all",
          },
        ],
      ],
    ]);
  }
  if (group === "origin") {
    const planes = ORIGIN_PLANES.map(originPlaneKey);
    const drawn = planes.every((key) => entityIsDrawn(view.view, key));
    return sections([
      [
        "origin",
        [
          {
            key: "planes",
            label: drawn ? "Hide all planes" : "Show all planes",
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
  return sections([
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
