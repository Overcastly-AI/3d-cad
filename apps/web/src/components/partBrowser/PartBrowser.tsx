/**
 * The part browser (docs/design/workspace-redesign, slice 4): one tree with
 * Origin, Bodies and Features. A sketch sits under the one feature that uses
 * it; a row says something only when something is wrong; everything a row can
 * do is in its right-click menu and on the keyboard, not in buttons on it.
 *
 * The panel around it (search, the pinned failure) is `PartBrowserRail`; what
 * is open, searched and filtered is `features/partBrowserStore`.
 */
import { Button } from "@loft/design";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type {
  EvaluateTreeResult,
  FeatureResponse,
  FeatureResult,
  FeatureTreeResponse,
} from "../../api/parts";
import type { PluginManifest, SkippedPluginUpdate } from "../../api/plugins";
import type { BodyInfo } from "../../features/bodies";
import {
  customMembers,
  isCustomRow,
  memberLabels,
  pluginAvailability,
} from "../../features/customFeature";
import type { PartBuild } from "../../features/partBuild";
import {
  featureRows,
  isSketch,
  keptRows,
  matchesSearch,
  movableRows,
  type FeatureRowPlace,
} from "../../features/partBrowser";
import {
  featureKey,
  groupKey,
  memberKey,
  usePartBrowserStore,
  type BrowserGroup,
} from "../../features/partBrowserStore";
import { scopeBadgeSuffix } from "../../features/patternScope";
import {
  outOfDateFeatures,
  outOfDateSentence,
  UPDATE_ALL_LABEL,
  updateAllTakesAny,
} from "../../features/pluginUpdate";
import { barSlotIndex } from "../../features/rollback";
import { featureWarning } from "../../features/subshapeResolution";
import { editsOnClick } from "../../lib/editsOnClick";
import {
  bodyKey,
  bodyMode,
  ORIGIN_AXES,
  ORIGIN_PLANES,
  sketchKey,
  usePartViewStore,
} from "../../viewport/partView";
import { UpdateSkippedNote } from "../UpdateSkippedNote";
import { BrowserRow, type RowActions } from "./BrowserRow";
import { FeatureNotes, type FeatureRepairs } from "./FeatureNotes";
import { DropLine, RefusedMove } from "./ReorderNotes";
import {
  BodyRow,
  FeatureRow,
  kindOf,
  MemberRow,
  MESH_NOT_SPLIT,
  originKey,
  OriginRow,
  type OriginEntity,
  type RowStatus,
} from "./rows";
import { type MenuPlace, useMenuPress } from "../useMenuPress";
import { useBrowserKeys, type KeyRow } from "./useBrowserKeys";
import { useRowReorder, type FeatureOrderRefusal } from "./useRowReorder";

/** What a feature's menu needs from the tree to offer a move. */
export interface FeatureMoves {
  up: (() => void) | undefined;
  down: (() => void) | undefined;
}

export interface PartBrowserProps {
  partName: string;
  tree: FeatureTreeResponse | undefined;
  treeError: Error | null;
  evaluation: EvaluateTreeResult | undefined;
  build: PartBuild;
  bodies: readonly BodyInfo[];
  lumpsByFeature?: ReadonlyMap<string, number> | undefined;
  /** What each body is made of, by body; none for one with no material. */
  materialNames?: ReadonlyMap<string, string> | undefined;
  selectedFeatureId: string | null;
  /** The feature that made the face selected in the 3D view. */
  faceMakerId?: string | null;
  /** What the open command will change (a pattern's or mirror's scope). */
  scopedFeatureIds?: readonly string[] | undefined;
  plugins?: readonly PluginManifest[] | undefined;
  repairs?: FeatureRepairs;
  /** One click: select, as in Fusion and SolidWorks. */
  onSelectFeature: (feature: FeatureResponse) => void;
  /** Double-click, Enter, or a tap: open its editor. */
  onEditFeature: (feature: FeatureResponse) => void;
  onDeleteFeature: (feature: FeatureResponse) => void;
  onSelectBody: (body: BodyInfo) => void;
  onEditBody: (body: BodyInfo) => void;
  onFeatureMenu: (
    feature: FeatureResponse,
    at: MenuPlace,
    moves: FeatureMoves,
  ) => void;
  onBodyMenu: (body: BodyInfo, at: MenuPlace) => void;
  onOriginMenu: (entity: OriginEntity, at: MenuPlace) => void;
  onGroupMenu: (group: BrowserGroup, at: MenuPlace) => void;
  /** The row whose menu is open, by key. */
  menuKey?: string | null;
  /** The row being renamed, by key. */
  renamingKey: string | null;
  onRename: (key: string) => void;
  onCancelRename: () => void;
  onRenameFeature: (
    feature: FeatureResponse,
    name: string,
    shown: string,
  ) => void;
  onRenameBody: (body: BodyInfo, name: string, shown: string) => void;
  renameError?: string | null;
  onReorder?:
    ((order: string[]) => Promise<FeatureOrderRefusal | null>) | undefined;
  /** Update out-of-date plugin features; `null` updates them all. */
  onUpdatePlugins?:
    ((featureIds: readonly string[] | null) => void) | undefined;
  updatingPlugins?: boolean;
  skippedUpdates?: readonly SkippedPluginUpdate[];
  onDismissSkippedUpdates?: () => void;
}

const ORIGIN: readonly OriginEntity[] = [
  ...ORIGIN_PLANES.map((name) => ({ kind: "plane" as const, name })),
  ...ORIGIN_AXES.map((name) => ({ kind: "axis" as const, name })),
];

/** More bodies than this start folded, so the features stay in view. */
const BODIES_OPEN_AT_MOST = 8;

const NO_REPAIRS: FeatureRepairs = {};
const NO_SKIPPED: readonly SkippedPluginUpdate[] = [];
const NO_IDS: readonly string[] = [];

/** What a row key stands for. */
type RowThing =
  | { is: "group"; group: BrowserGroup }
  | { is: "origin"; entity: OriginEntity }
  | { is: "body"; body: BodyInfo }
  | { is: "feature"; feature: FeatureResponse }
  | { is: "member"; owner: FeatureResponse };

/** The nearest ancestor that scrolls. */
function scrollerOf(element: HTMLElement | null): HTMLElement | null {
  let at = element?.parentElement ?? null;
  while (at !== null && !/auto|scroll/.test(getComputedStyle(at).overflowY)) {
    at = at.parentElement;
  }
  return at;
}

export function PartBrowser(props: PartBrowserProps) {
  const {
    partName,
    tree,
    treeError,
    evaluation,
    build,
    bodies,
    lumpsByFeature,
    materialNames,
    selectedFeatureId,
    faceMakerId = null,
    scopedFeatureIds = NO_IDS,
    plugins,
    repairs = NO_REPAIRS,
    menuKey = null,
    renamingKey,
    renameError = null,
    onReorder,
    onUpdatePlugins,
    updatingPlugins = false,
    skippedUpdates = NO_SKIPPED,
    onDismissSkippedUpdates,
  } = props;
  const opened = usePartBrowserStore((state) => state.open);
  const query = usePartBrowserStore((state) => state.query);
  const filter = usePartBrowserStore((state) => state.filter);
  const usersOf = usePartBrowserStore((state) => state.usersOf);
  const pickedBody = usePartBrowserStore((state) => state.pickedBody);
  const focusRequest = usePartBrowserStore((state) => state.focusRequest);
  const setOpen = usePartBrowserStore((state) => state.setOpen);
  const requestFocus = usePartBrowserStore((state) => state.requestFocus);

  const features = useMemo(() => tree?.features ?? [], [tree]);
  const lastBuilt = barSlotIndex(features, tree?.rollback_feature_id ?? null);
  const rows = useMemo(
    () => featureRows(features, lastBuilt),
    [features, lastBuilt],
  );
  const results = useMemo(
    () =>
      new Map<string, FeatureResult>(
        (evaluation?.features ?? []).map((f) => [f.feature_id, f]),
      ),
    [evaluation],
  );
  const waitingById = useMemo(
    () => new Map(build.waiting.map((row) => [row.id, row])),
    [build.waiting],
  );
  const statusOf = useCallback(
    (row: Pick<FeatureRowPlace, "feature" | "index">): RowStatus => {
      if (row.index > lastBuilt) return "rolled back";
      const status = results.get(row.feature.id)?.status;
      if (row.feature.feature.suppressed === true || status === "suppressed")
        return "suppressed";
      if (status === "error") return "failed";
      return waitingById.has(row.feature.id) ? "waiting" : "ok";
    },
    [lastBuilt, results, waitingById],
  );

  // --- WHAT IS LISTED ------------------------------------------------------

  const searching = query.trim() !== "" || filter !== "all" || usersOf !== null;
  // Read only while that filter is on, so an eye does not redraw the tree.
  const hiddenBodies = usePartViewStore((state) =>
    filter === "hidden"
      ? bodies
          .map((body) => bodyKey(body.baseFeatureId))
          .filter(
            (key) => bodyMode(state.view, key, state.sketchOpen) === "hidden",
          )
          .join("\n")
      : "",
  );
  const kept = useMemo(() => {
    if (!searching) return null;
    const users =
      usersOf === null
        ? null
        : new Set([
            usersOf,
            ...(rows.find((row) => row.feature.id === usersOf)?.users ?? []),
          ]);
    return keptRows(rows, (row) => {
      const { feature } = row;
      if (users !== null) return users.has(feature.id);
      const status = statusOf(row);
      const type = feature.feature.type;
      const inFilter =
        filter === "all" ||
        (filter === "sketches" && isSketch(feature)) ||
        (filter === "planes" && type === "datum") ||
        (filter === "wrong" && (status === "failed" || status === "waiting")) ||
        (filter === "suppressed" && status === "suppressed");
      return (
        inFilter && matchesSearch(query, feature.name, kindOf(feature, plugins))
      );
    });
  }, [searching, rows, usersOf, statusOf, filter, query, plugins]);
  const keptBodies = useMemo(() => {
    if (!searching) return bodies;
    if (usersOf !== null || (filter !== "all" && filter !== "hidden"))
      return [];
    const hidden = new Set(hiddenBodies.split("\n"));
    return bodies.filter(
      (body) =>
        (filter === "all" || hidden.has(bodyKey(body.baseFeatureId))) &&
        matchesSearch(query, body.label, "body"),
    );
  }, [searching, bodies, usersOf, filter, hiddenBodies, query]);
  const keptOrigin = useMemo(() => {
    if (!searching) return ORIGIN;
    if (usersOf !== null) return [];
    if (filter !== "all" && filter !== "planes") return [];
    return ORIGIN.filter(
      (entity) =>
        (filter === "all" || entity.kind === "plane") &&
        matchesSearch(query, `${entity.name} ${entity.kind}`, "origin"),
    );
  }, [searching, usersOf, filter, query]);

  const isOpen = useCallback(
    (key: string): boolean => {
      const said = opened.get(key);
      if (said !== undefined) return said;
      if (key === groupKey("features")) return true;
      return key === groupKey("bodies") && bodies.length <= BODIES_OPEN_AT_MOST;
    },
    [opened, bodies.length],
  );
  // A search shows what it found, whatever was folded.
  const groupOpen = (group: BrowserGroup) =>
    searching || isOpen(groupKey(group));
  // A sketch with something to say is not left folded away under its feature.
  const troubled = useMemo(
    () =>
      new Set(
        rows
          .filter(({ feature, ownerId, index }) => {
            if (ownerId === null || index > lastBuilt) return false;
            const result = results.get(feature.id);
            const lost = featureWarning(feature, result);
            return (
              result?.status === "error" ||
              (lost !== null &&
                repairs.dismissedWarnings?.has(lost.key) !== true)
            );
          })
          .map((row) => row.ownerId),
      ),
    [rows, lastBuilt, results, repairs.dismissedWarnings],
  );
  const rowOpen = (id: string) =>
    kept?.opened.has(id) === true ||
    (opened.get(featureKey(id)) ?? troubled.has(id));
  const listed = (row: FeatureRowPlace) =>
    groupOpen("features") &&
    (kept === null || kept.ids.has(row.feature.id)) &&
    (row.ownerId === null || rowOpen(row.ownerId));

  // --- THE ROWS BY KEY, TOP TO BOTTOM --------------------------------------

  const things = new Map<string, RowThing>();
  const keyRows: KeyRow[] = [];
  const add = (thing: RowThing, row: KeyRow) => {
    things.set(row.key, thing);
    keyRows.push(row);
  };
  const addGroup = (group: BrowserGroup, name: string) =>
    add(
      { is: "group", group },
      {
        key: groupKey(group),
        name,
        level: 1,
        open: groupOpen(group),
        drawable: false,
      },
    );
  const showOrigin = keptOrigin.length > 0;
  const showBodies = keptBodies.length > 0;
  if (showOrigin) {
    addGroup("origin", "Origin");
    if (groupOpen("origin")) {
      for (const entity of keptOrigin) {
        add(
          { is: "origin", entity },
          {
            key: originKey(entity),
            name: entity.name,
            level: 2,
            open: undefined,
            drawable: true,
          },
        );
      }
    }
  }
  if (showBodies) {
    addGroup("bodies", "Bodies");
    if (groupOpen("bodies")) {
      for (const body of keptBodies) {
        add(
          { is: "body", body },
          {
            key: bodyKey(body.baseFeatureId),
            name: body.label,
            level: 2,
            open: undefined,
            drawable: true,
          },
        );
      }
    }
  }
  addGroup("features", "Features");
  const membersOf = (feature: FeatureResponse) => {
    if (!isCustomRow(feature)) return [];
    const params = feature.feature.params;
    const available = pluginAvailability(plugins, params);
    const members = customMembers(params);
    const labels = memberLabels(
      members,
      available.state === "ready" ? available.manifest : undefined,
    );
    return members.map((member) => ({
      member,
      label: labels.get(member.id) ?? member.role,
    }));
  };
  for (const row of rows) {
    if (!listed(row)) continue;
    const { feature } = row;
    const folds = row.sketches.length > 0 || isCustomRow(feature);
    add(
      { is: "feature", feature },
      {
        key: featureKey(feature.id),
        name: feature.name,
        level: row.ownerId === null ? 2 : 3,
        open: folds ? rowOpen(feature.id) : undefined,
        drawable: feature.feature.type === "sketch" && row.index <= lastBuilt,
      },
    );
    if (isCustomRow(feature) && rowOpen(feature.id)) {
      for (const { member, label } of membersOf(feature)) {
        add(
          { is: "member", owner: feature },
          {
            key: memberKey(member.id),
            name: label,
            level: 3,
            open: undefined,
            drawable: false,
          },
        );
      }
    }
  }

  // --- SELECTION, FOCUS AND SCROLLING --------------------------------------

  // One thing is selected: a body picked here stands for the feature that
  // made it, until another feature is selected.
  const bodyPicked =
    pickedBody !== null && pickedBody.featureId === selectedFeatureId
      ? pickedBody.key
      : null;
  const selectedKey =
    bodyPicked ??
    (selectedFeatureId === null ? null : featureKey(selectedFeatureId));
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const tabKey =
    [focusKey, selectedKey].find((key) => key !== null && things.has(key)) ??
    keyRows[0]?.key;

  const treeRef = useRef<HTMLDivElement>(null);
  const elementOf = useCallback(
    (key: string) =>
      treeRef.current?.querySelector<HTMLElement>(
        `[data-row-key="${CSS.escape(key)}"]`,
      ) ?? null,
    [],
  );
  const focusRow = useCallback(
    (key: string) => {
      setFocusKey(key);
      const element = elementOf(key);
      element?.focus({ preventScroll: true });
      element?.scrollIntoView?.({ block: "nearest" });
    },
    [elementOf],
  );

  // Selected somewhere else (the 3D view, the timeline, a new feature): open
  // what holds it and bring it into view, with the reason if it failed.
  const shownId = selectedFeatureId ?? faceMakerId;
  const selectedRow = rows.find((row) => row.feature.id === shownId);
  const selectedFailed =
    selectedRow !== undefined && statusOf(selectedRow) === "failed";
  const revealId = bodyPicked === null ? shownId : null;
  const revealOwner = selectedRow?.ownerId ?? null;
  const reveal = useCallback(
    (ownerId: string | null) => {
      setOpen(groupKey("features"), true);
      if (ownerId !== null) setOpen(featureKey(ownerId), true);
    },
    [setOpen],
  );
  const known = selectedRow !== undefined;
  useEffect(() => {
    if (revealId !== null && known) reveal(revealOwner);
  }, [revealId, known, revealOwner, reveal]);
  const renamingFeature = renamingKey?.startsWith("feature:") === true;
  useEffect(() => {
    if (revealId === null || !known) return;
    const show = () => {
      const row = elementOf(featureKey(revealId));
      const note = selectedFailed
        ? treeRef.current?.querySelector(
            `[data-note-for="${CSS.escape(revealId)}"]`,
          )
        : null;
      note?.scrollIntoView?.({ block: "nearest" });
      row?.scrollIntoView?.({ block: "nearest" });
    };
    // After the row above has opened, and again whenever the list gets
    // shorter: an editor opening in the same column must not cover the row it
    // edits, and it takes its height some frames later.
    const frame = requestAnimationFrame(show);
    const list = scrollerOf(treeRef.current);
    let height = list?.clientHeight ?? 0;
    const observer =
      list === null || typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            if (list.clientHeight < height) show();
            height = list.clientHeight;
          });
    if (list !== null) observer?.observe(list);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [revealId, known, selectedFailed, renamingFeature, elementOf]);

  // The feature "Show what uses it" was about can be undone or deleted. With
  // nothing left to show, the list goes back to everything.
  const clearSearch = usePartBrowserStore((state) => state.clearSearch);
  const usersOfGone =
    usersOf !== null &&
    tree !== undefined &&
    !features.some((feature) => feature.id === usersOf);
  useEffect(() => {
    if (usersOfGone) clearSearch();
  }, [usersOfGone, clearSearch]);

  // F2 also comes from the 3D view and the timeline, where nobody can tell
  // that the row is folded away or left out by a search. It is brought back
  // first; `renamingHere` keeps the field from mounting before it can be seen.
  const renamingShown = renamingKey === null || things.has(renamingKey);
  const renamingHere = renamingShown ? renamingKey : null;
  useLayoutEffect(() => {
    if (renamingKey === null || renamingShown) return;
    const feature = rows.find(
      (row) => featureKey(row.feature.id) === renamingKey,
    );
    const isBody = bodies.some(
      (body) => bodyKey(body.baseFeatureId) === renamingKey,
    );
    if (feature === undefined && !isBody) return;
    const leftOut =
      feature !== undefined
        ? kept?.ids.has(feature.feature.id) === false
        : searching;
    if (leftOut) clearSearch();
    if (feature !== undefined) reveal(feature.ownerId);
    else setOpen(groupKey("bodies"), true);
    // Once for each rename: a search typed later is the user's own.
  }, [renamingKey]);

  // "Go to it", and the row that takes over from a deleted one.
  useLayoutEffect(() => {
    if (focusRequest === null || elementOf(focusRequest) === null) return;
    if (!things.has(focusRequest) || renamingKey === focusRequest) return;
    requestFocus(null);
    focusRow(focusRequest);
  });
  const next = useRef<{ gone: string; key: string } | null>(null);
  useEffect(() => {
    const heir = next.current;
    if (heir === null || things.has(heir.gone)) return;
    next.current = null;
    const active = document.activeElement;
    if (active === null || active === document.body) focusRow(heir.key);
  });

  // A closed menu hands the keyboard back to its row, unless what was chosen
  // took it somewhere (a rename field, an editor).
  const menuWas = useRef<string | null>(null);
  useEffect(() => {
    const was = menuWas.current;
    menuWas.current = menuKey;
    if (was === null || menuKey !== null) return;
    const frame = requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active === null || active === document.body) focusRow(was);
    });
    return () => cancelAnimationFrame(frame);
  }, [menuKey, focusRow]);

  // --- MOVING A FEATURE ----------------------------------------------------

  const reorder = useRowReorder({
    features,
    rows,
    lastBuilt,
    treeVersion: tree?.tree_version ?? null,
    selectedFeatureId,
    renaming: renamingKey !== null,
    onReorder,
    rowElement: (id) => elementOf(featureKey(id)),
    onMoved: (id) => {
      // Only if the keyboard was on the tree: not out of an open editor.
      if (treeRef.current?.contains(document.activeElement) === true)
        requestFocus(featureKey(id));
    },
  });

  const reorderNow = useRef(reorder);
  reorderNow.current = reorder;

  // --- WHAT A ROW ASKS FOR -------------------------------------------------

  const featureOf = (key: string): FeatureResponse | null => {
    const thing = things.get(key);
    return thing?.is === "feature"
      ? thing.feature
      : thing?.is === "member"
        ? thing.owner
        : null;
  };
  const viewKeyOf = (key: string): string | null => {
    const thing = things.get(key);
    if (thing?.is === "origin" || thing?.is === "body") return key;
    return thing?.is === "feature" && thing.feature.feature.type === "sketch"
      ? sketchKey(thing.feature.id)
      : null;
  };
  const toggle = (key: string) => {
    const row = keyRows.find((r) => r.key === key);
    if (row?.open !== undefined) setOpen(key, !row.open);
  };
  const select = (key: string) => {
    const thing = things.get(key);
    // V and Shift+V act on the row last pointed at, wherever the keyboard is.
    const viewKey = viewKeyOf(key);
    if (viewKey !== null) usePartViewStore.getState().setAddressed(viewKey);
    if (thing?.is === "group") toggle(key);
    if (thing?.is === "body") props.onSelectBody(thing.body);
    const feature = featureOf(key);
    if (feature !== null) {
      usePartBrowserStore.getState().pickBody(null);
      props.onSelectFeature(feature);
    }
  };
  const edit = (key: string) => {
    const thing = things.get(key);
    if (thing?.is === "group") return toggle(key);
    if (thing?.is === "body") return props.onEditBody(thing.body);
    const feature = featureOf(key);
    if (feature === null) return;
    usePartBrowserStore.getState().pickBody(null);
    props.onEditFeature(feature);
  };
  const toggleView = (key: string) => {
    const viewKey = viewKeyOf(key);
    if (viewKey === null) return;
    const view = usePartViewStore.getState();
    if (viewKey.startsWith("body:") && !view.partitioned) return;
    view.setAddressed(viewKey);
    view.toggle(viewKey);
  };
  const openMenu = (key: string, at: MenuPlace) => {
    const thing = things.get(key);
    const viewKey = viewKeyOf(key);
    if (viewKey !== null) usePartViewStore.getState().setAddressed(viewKey);
    if (thing?.is === "group") return props.onGroupMenu(thing.group, at);
    if (thing?.is === "origin") return props.onOriginMenu(thing.entity, at);
    if (thing?.is === "body") return props.onBodyMenu(thing.body, at);
    const feature = featureOf(key);
    if (feature === null) return;
    const { id } = feature;
    // The list may have changed by the time a row of the menu is chosen.
    const move = (delta: -1 | 1) =>
      reorder.canNudge(id, delta)
        ? () => reorderNow.current.nudge(id, delta)
        : undefined;
    props.onFeatureMenu(feature, at, { up: move(-1), down: move(1) });
  };
  const press = useMenuPress((target, at) => {
    const item = target.closest<HTMLElement>("[data-row-key]");
    const key = item?.dataset["rowKey"];
    if (key === undefined || item?.dataset["menu"] === undefined) return false;
    openMenu(key, at);
    return true;
  });

  // One object for the tree's life, so a row re-renders for its own facts
  // only; it always calls this render's functions.
  const latest = useRef<RowActions>(null!);
  latest.current = {
    select: (key, event) => {
      if (reorder.tookClick()) return;
      const thing = things.get(key);
      if (thing?.is === "feature" && editsOnClick(event)) edit(key);
      else select(key);
    },
    edit: (key) => {
      // The two clicks already folded and unfolded a group.
      const thing = things.get(key);
      if (thing?.is === "body") props.onRename(key);
      else if (thing?.is !== "group") edit(key);
    },
    toggle,
    toggleView,
    openMenu,
    focused: setFocusKey,
    commitRename: (key, name, shown, leave) => {
      // Enter closes the field, and closing it is also a blur.
      if (renamingKey !== key) return;
      if (leave === undefined) requestFocus(key);
      props.onCancelRename();
      const thing = things.get(key);
      if (thing?.is === "body") props.onRenameBody(thing.body, name, shown);
      if (thing?.is === "feature")
        props.onRenameFeature(thing.feature, name, shown);
    },
    cancelRename: (key) => {
      requestFocus(key);
      props.onCancelRename();
    },
    dragStart: (key, event) => {
      const thing = things.get(key);
      if (thing?.is === "feature" && renamingKey === null)
        reorder.start(thing.feature.id, event);
    },
    dragMove: reorder.move,
    dragEnd: reorder.end,
    dragCancel: reorder.cancel,
  };
  const on = useMemo<RowActions>(
    () => ({
      select: (...args) => latest.current.select(...args),
      edit: (key) => latest.current.edit(key),
      toggle: (key) => latest.current.toggle(key),
      toggleView: (key) => latest.current.toggleView(key),
      openMenu: (...args) => latest.current.openMenu(...args),
      focused: (key) => latest.current.focused(key),
      commitRename: (...args) => latest.current.commitRename(...args),
      cancelRename: (key) => latest.current.cancelRename(key),
      dragStart: (...args) => latest.current.dragStart(...args),
      dragMove: (event) => latest.current.dragMove(event),
      dragEnd: () => latest.current.dragEnd(),
      dragCancel: () => latest.current.dragCancel(),
    }),
    [],
  );

  const keys = useBrowserKeys({
    rows: () => keyRows,
    focus: focusRow,
    setOpen: (key, open) => {
      if (!searching) setOpen(key, open);
    },
    select,
    edit,
    rename: (key) => {
      const thing = things.get(key);
      if (thing?.is === "body" || thing?.is === "feature") props.onRename(key);
    },
    remove: (key) => {
      const thing = things.get(key);
      if (thing?.is !== "feature") return;
      const at = keyRows.findIndex((row) => row.key === key);
      const heir = keyRows[at + 1] ?? keyRows[at - 1];
      if (heir !== undefined) next.current = { gone: key, key: heir.key };
      props.onDeleteFeature(thing.feature);
    },
    toggleView,
    openMenu,
    move: (key, delta) => {
      const thing = things.get(key);
      if (thing?.is === "feature") reorder.nudge(thing.feature.id, delta);
    },
  });

  // --- DRAWING IT ----------------------------------------------------------

  const outOfDate = useMemo(() => outOfDateFeatures(features), [features]);
  const own = movableRows(rows);
  const under = new Map<string, FeatureRowPlace[]>();
  for (const row of rows) {
    if (row.ownerId === null) continue;
    const list = under.get(row.ownerId);
    if (list === undefined) under.set(row.ownerId, [row]);
    else list.push(row);
  }
  const firstRolledBack = own.find(
    (row) => row.index > lastBuilt && listed(row),
  );

  const groupRow = (group: BrowserGroup, name: string, count?: number) => {
    const key = groupKey(group);
    return (
      <BrowserRow
        rowKey={key}
        level={1}
        name={name}
        said={count === undefined ? "" : String(count)}
        count={count}
        open={groupOpen(group)}
        tabStop={tabKey === key}
        lit={menuKey === key}
        on={on}
        testId={`browser-group-${group}`}
        toggleTestId={`browser-toggle-${group}`}
      />
    );
  };

  const featureRow = (row: FeatureRowPlace) => {
    const { feature, index } = row;
    const key = featureKey(feature.id);
    const status = statusOf(row);
    const shown = listed(row);
    const custom = isCustomRow(feature) ? feature : null;
    const open =
      row.sketches.length > 0 || custom !== null
        ? rowOpen(feature.id)
        : undefined;
    const waiting =
      status === "waiting" ? waitingById.get(feature.id) : undefined;
    return (
      <li
        key={feature.id}
        role="none"
        hidden={!shown}
        data-testid="feature-row"
        data-feature-id={feature.id}
        data-build-index={index}
        data-under={row.ownerId ?? undefined}
        data-made-face={faceMakerId === feature.id || undefined}
        data-scoped={scopedFeatureIds.includes(feature.id) || undefined}
        data-rolled-back={status === "rolled back" || undefined}
        data-suppressed={
          status === "suppressed" ||
          feature.feature.suppressed === true ||
          undefined
        }
        data-blocked-by={waiting?.waitsFor?.id}
        data-dragging={reorder.draggingId === feature.id || undefined}
      >
        <FeatureRow
          feature={feature}
          index={index}
          nested={row.ownerId !== null}
          open={open}
          users={row.users.length}
          status={status}
          waiting={waiting}
          subject={scopeBadgeSuffix(feature.feature, features)}
          scoped={scopedFeatureIds.includes(feature.id)}
          madeFace={faceMakerId === feature.id}
          selected={selectedKey === key}
          tabStop={tabKey === key}
          lit={menuKey === key}
          renaming={renamingHere === key}
          dragging={reorder.draggingId === feature.id}
          plugins={plugins}
          on={on}
        />
      </li>
    );
  };

  const notesFor = (row: FeatureRowPlace) => {
    const status = statusOf(row);
    if (!listed(row) || status === "rolled back") return null;
    return (
      <FeatureNotes
        feature={row.feature}
        index={row.index}
        features={features}
        sketch={row.sketches.length === 1 ? row.sketches[0] : undefined}
        result={results.get(row.feature.id)}
        build={build}
        repairs={repairs}
        onEdit={props.onEditFeature}
      />
    );
  };

  const memberRows = (row: FeatureRowPlace) => {
    if (!isCustomRow(row.feature) || !listed(row) || !rowOpen(row.feature.id))
      return null;
    const members = membersOf(row.feature);
    return (
      <li role="none" data-testid={`feature-members-${row.index}`}>
        <ul role="none">
          {members.length === 0 ? (
            <li className="py-1 pl-[52px] font-body text-xs text-gauge">
              No members yet.
            </li>
          ) : null}
          {members.map(({ member, label }) => {
            const key = memberKey(member.id);
            const status = results.get(member.id)?.status;
            return (
              <li
                key={member.id}
                role="none"
                data-testid="feature-member-row"
                data-role={member.role}
              >
                <MemberRow
                  rowKey={key}
                  name={label}
                  type={member.feature.type}
                  status={
                    row.index > lastBuilt
                      ? "rolled back"
                      : status === "error"
                        ? "failed"
                        : status === "skipped"
                          ? "waiting"
                          : status === "suppressed"
                            ? "suppressed"
                            : "ok"
                  }
                  tabStop={tabKey === key}
                  on={on}
                />
              </li>
            );
          })}
        </ul>
      </li>
    );
  };

  const { dropping, refused } = reorder;
  const refusal =
    refused === null ? null : (
      <RefusedMove
        refused={refused}
        onRepair={reorder.repair}
        onDismiss={reorder.dismissRefusal}
      />
    );
  const nothingFound =
    searching &&
    (kept?.count ?? 0) === 0 &&
    keptBodies.length === 0 &&
    keptOrigin.length === 0;

  return (
    <section
      aria-label="Browser"
      className="border border-hairline bg-anvil"
      data-testid="feature-tree"
    >
      {outOfDate.length > 0 && onUpdatePlugins !== undefined ? (
        // One action for the part, as Onshape's Update all: every out-of-date
        // feature in one edit, which one Ctrl+Z undoes. One that re-lays what
        // it built is left for its own Update.
        <div
          className="flex items-center gap-2 border-b border-hairline py-1 pl-3 pr-2"
          data-testid="feature-update-strip"
        >
          <span className="grow font-body text-xs text-brass">
            {outOfDateSentence(
              outOfDate.length,
              outOfDate.filter((o) => o.separate).length,
            )}
          </span>
          {updateAllTakesAny(features) ? (
            <Button
              variant="ghost"
              className="py-0.5 text-xs"
              disabled={updatingPlugins}
              aria-busy={updatingPlugins}
              title="Re-pin each to its newer release in one step; Ctrl+Z restores them. One that re-lays what it built updates on its own."
              data-testid="feature-update-all"
              onClick={() => onUpdatePlugins(null)}
            >
              {updatingPlugins ? "Updating…" : UPDATE_ALL_LABEL}
            </Button>
          ) : null}
        </div>
      ) : null}
      <UpdateSkippedNote
        skipped={skippedUpdates}
        onDismiss={onDismissSkippedUpdates}
      />
      <div
        ref={treeRef}
        role="tree"
        aria-label={partName === "" ? "Part" : partName}
        className="py-1"
        onKeyDown={keys.onKeyDown}
        onKeyUp={keys.onKeyUp}
        {...press}
        onPointerDown={(event) => {
          keys.onPointerDown();
          press.onPointerDown(event);
        }}
      >
        <ul role="none">
          {showOrigin ? (
            <li role="none" data-testid="origin-section">
              {groupRow("origin", "Origin")}
              {groupOpen("origin") ? (
                <ul role="none" data-testid="origin-list">
                  {keptOrigin.map((entity) => {
                    const key = originKey(entity);
                    return (
                      <OriginRow
                        key={key}
                        entity={entity}
                        tabStop={tabKey === key}
                        lit={menuKey === key}
                        on={on}
                      />
                    );
                  })}
                </ul>
              ) : null}
            </li>
          ) : null}
          {showBodies ? (
            <li role="none" data-testid="bodies-panel">
              {groupRow("bodies", "Bodies", bodies.length)}
              {renameError === null ? null : (
                <p
                  role="alert"
                  className="py-1 pl-[38px] pr-3 font-body text-xs text-flag"
                  data-testid="body-rename-error"
                >
                  {renameError}
                </p>
              )}
              {groupOpen("bodies") ? (
                <ul role="none">
                  {keptBodies.map((body) => {
                    const key = bodyKey(body.baseFeatureId);
                    return (
                      <BodyRow
                        key={key}
                        body={body}
                        lumps={lumpsByFeature?.get(body.baseFeatureId)}
                        material={materialNames?.get(body.baseFeatureId)}
                        selected={selectedKey === key}
                        tabStop={tabKey === key}
                        lit={menuKey === key}
                        renaming={renamingHere === key}
                        on={on}
                      />
                    );
                  })}
                </ul>
              ) : null}
            </li>
          ) : null}
          <li role="none" data-testid="feature-tree-section">
            {groupRow("features", "Features", own.length)}
            {tree === undefined ? (
              <Quiet>
                {treeError === null
                  ? "Loading…"
                  : "The features could not be loaded."}
              </Quiet>
            ) : features.length === 0 ? (
              <Quiet>No features yet. Start with a sketch.</Quiet>
            ) : null}
            <ul role="none">
              {own.map((row) => {
                const { id } = row.feature;
                const dropHere = dropping?.targetId === id ? dropping : null;
                const refusedHere = refused?.targetId === id ? refused : null;
                return [
                  row === firstRolledBack ? (
                    <li
                      key={`${id}:stop`}
                      role="none"
                      data-testid="browser-rolled-back"
                      className="mx-3 mt-1 border-t border-dashed border-etch pt-0.5 font-body text-xs text-gauge"
                    >
                      Rolled back
                    </li>
                  ) : null,
                  dropHere !== null && !dropHere.after ? (
                    <DropLine key={`${id}:drop`} conflict={dropHere.conflict} />
                  ) : null,
                  refusedHere !== null && !refusedHere.after ? (
                    <Keyed key={`${id}:refused`}>{refusal}</Keyed>
                  ) : null,
                  featureRow(row),
                  <Keyed key={`${id}:notes`}>{notesFor(row)}</Keyed>,
                  <Keyed key={`${id}:members`}>{memberRows(row)}</Keyed>,
                  (under.get(id) ?? []).map((sketch) => [
                    featureRow(sketch),
                    <Keyed key={`${sketch.feature.id}:notes`}>
                      {notesFor(sketch)}
                    </Keyed>,
                  ]),
                  dropHere?.after === true ? (
                    <DropLine key={`${id}:drop`} conflict={dropHere.conflict} />
                  ) : null,
                  refusedHere?.after === true ? (
                    <Keyed key={`${id}:refused`}>{refusal}</Keyed>
                  ) : null,
                ];
              })}
            </ul>
          </li>
        </ul>
        {nothingFound ? (
          <Quiet testId="browser-nothing-found">
            {query.trim() === ""
              ? "Nothing to show here."
              : `Nothing matches “${query.trim()}”.`}
          </Quiet>
        ) : null}
      </div>
      {treeError === null ? null : (
        <p role="alert" className="px-3 pb-2 font-body text-xs text-flag">
          {treeError.message}
        </p>
      )}
    </section>
  );
}

export { MESH_NOT_SPLIT };

function Keyed({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function Quiet({
  children,
  testId,
}: {
  children: React.ReactNode;
  testId?: string;
}) {
  return (
    <p
      className="py-1 pl-[38px] pr-3 font-body text-xs text-gauge"
      data-testid={testId}
    >
      {children}
    </p>
  );
}
