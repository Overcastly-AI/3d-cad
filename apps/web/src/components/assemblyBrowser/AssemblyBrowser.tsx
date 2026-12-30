/**
 * The assembly's browser (docs/design/workspace-redesign, slice 3): Components,
 * Patterns, Mirrors, Joints and Mates in one tree. Copies of one part share a row with
 * a count, library fasteners share a fold, and a row says something only when
 * there is something to say. What a row can do is in its right-click menu and
 * on the keyboard, not in buttons on it.
 *
 * The panel around it (search, the pinned failure) is `AssemblyBrowserRail`;
 * what is open, searched and filtered is `features/assemblyBrowserStore`.
 */
import { FolderIcon } from "@loft/design";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from "react";

import type { InstanceResponse, MateResponse } from "../../api/assemblies";
import type { MirrorResponse, MirrorState } from "../../api/mirrors";
import type { PatternCount, PatternResponse } from "../../api/patterns";
import type {
  ComponentGroup,
  ComponentGroups,
  Freedoms,
} from "../../assembly/assemblyTree";
import type { InnerPart, InnerParts } from "../../assembly/innerParts";
import { jointLabels } from "../../assembly/joints";
import {
  mateDetail,
  mateInstanceIds,
  mateLabel,
  mateTags,
} from "../../assembly/mates";
import {
  mirrorSeedNames,
  mirrorTitle,
  mirrorWarning,
} from "../../assembly/mirrors";
import { type FailedPart, partNameOf } from "../../assembly/partFailures";
import { patternSeedNames, patternTitle } from "../../assembly/patterns";
import type { SubFaultNote } from "../../assembly/subFaults";
import type { JointProbe } from "../../assembly/useJointDrive";
import {
  type AssemblyFold,
  componentKey,
  copiesKey,
  FASTENERS_KEY,
  foldKey,
  innerKey,
  mateKey,
  mirrorKey,
  patternKey,
  useAssemblyBrowserStore,
} from "../../features/assemblyBrowserStore";
import type { AssemblySolve } from "../../features/assemblySolve";
import { matchesSearch } from "../../features/partBrowser";
import { useDocumentLengthUnit } from "../../units/documentUnit";
import {
  hiddenInstanceCount,
  sharedMode,
  visibilityModeOf,
  type VisibilityMode,
  type VisibilityState,
} from "../../viewport/instanceVisibility";
import { FailedPartNotes } from "../FailedPartNote";
import { BROWSER_NOTE } from "../partBrowser/browserNote";
import { BrowserRow, type RowActions } from "../partBrowser/BrowserRow";
import { Quiet } from "../partBrowser/Quiet";
import { type KeyRow, useBrowserKeys } from "../partBrowser/useBrowserKeys";
import { useReveal, useTreeFocus } from "../partBrowser/useTreeFocus";
import { ShortScrewNote } from "../ShortScrewNote";
import { SubFaultNotes } from "../SubFaultNote";
import { type MenuPlace, useMenuPress } from "../useMenuPress";
import { type ComponentFacts, ComponentRow, CopiesRow, MateRow } from "./rows";
import { litThing } from "./litThing";

/** What a row stands for, for its menu and its keys. */
export type AssemblyRowThing =
  | { is: "fold"; fold: AssemblyFold }
  /** Copies of one part, or every fastener. */
  | {
      is: "copies";
      key: string;
      name: string;
      instances: readonly InstanceResponse[];
    }
  | { is: "component"; instance: InstanceResponse }
  /** A component of a sub-assembly, which is one of another document's. */
  | { is: "inner"; part: InnerPart }
  | { is: "mate"; mate: MateResponse }
  | { is: "pattern"; pattern: PatternResponse }
  | { is: "mirror"; mirror: MirrorResponse };

export interface AssemblyBrowserProps {
  name: string;
  /** False while the graph is still being read. */
  loaded: boolean;
  error: Error | null;
  groups: ComponentGroups;
  instances: readonly InstanceResponse[];
  mates: readonly MateResponse[];
  patterns: readonly PatternResponse[];
  mirrors: readonly MirrorResponse[];
  /** What is inside the sub-assemblies, read as their rows are opened. */
  inner: InnerParts;
  /** Why that cannot be read; "" while it is being read, null once it is. */
  innerMissing: string | null;
  /** The parts inside them that overlap another, by occurrence. */
  clashingInside: {
    measured: ReadonlySet<string>;
    unverifiedOnly: ReadonlySet<string>;
  };
  /** The name of the component a joint's end is on, or is inside. */
  componentName: (instanceId: string) => string;
  /** The component a joint's end is on, or is inside. */
  componentOf: (instanceId: string) => string;
  /**
   * What may be claimed about the solve on screen: a joint row reads its fault
   * from `solve.mateErrors` and `solve.diagnosis`, never from the evaluation,
   * which outlives the graph it answers.
   */
  solve: AssemblySolve;
  patternStates: ReadonlyMap<string, PatternCount>;
  mirrorStates: ReadonlyMap<string, MirrorState>;
  /** Each joint's solved readout, stamped on its row at full precision. */
  jointProbes?: ReadonlyMap<string, JointProbe>;
  /** A joint failed when the assembly was last solved: Joints opens for it. */
  jointsFailed: boolean;
  /** The components that can still move. */
  freedoms: Freedoms;
  outOfDate: ReadonlySet<string>;
  clashing: ReadonlySet<string>;
  unverified: ReadonlySet<string>;
  failedByComponent: ReadonlyMap<string, readonly FailedPart[]>;
  subFaults: readonly SubFaultNote[];
  /** Screws that end inside or before their nut, and by how much (mm). */
  shortScrews: ReadonlyMap<string, number>;
  visibility: VisibilityState;
  selectedInstanceId: string | null;
  /** The row whose menu is open, by key. */
  menuKey: string | null;
  /** A command is open: Enter is its OK, and a row is only selected. */
  commandOpen: boolean;
  onSelect: (instanceId: string | null) => void;
  /** Double-click or Enter. */
  onEdit: (thing: AssemblyRowThing) => void;
  onRemove: (thing: AssemblyRowThing) => void;
  /** *was*: its whole name when the field opened. */
  onRename: (instanceId: string, was: string, name: string) => void;
  onToggleView: (instanceIds: readonly string[]) => void;
  modeInside: (part: InnerPart) => VisibilityMode;
  onToggleInside: (part: InnerPart) => void;
  onMenu: (key: string, thing: AssemblyRowThing, at: MenuPlace) => void;
}

/** A list longer than this starts folded, so what follows stays in view. */
const OPEN_AT_MOST = 8;
/** A fold with more to say than this says how much more. */
const NOTES_AT_MOST = 3;

const FOLD_NAME: Record<AssemblyFold, string> = {
  components: "Components",
  patterns: "Patterns",
  mirrors: "Mirrors",
  joints: "Joints",
  mates: "Mates",
};
/** Which is which, on the two headings that could be taken for each other. */
const FOLD_TITLE: Partial<Record<AssemblyFold, string>> = {
  joints: "A joint sets how one component moves on another",
  mates: "A mate holds one relation, such as Concentric or Distance",
};

const degrees = (n: number) =>
  `${n} ${n === 1 ? "degree" : "degrees"} of freedom`;

/** What the icon of a component that can still move says when pointed at. */
function movesText(
  of: readonly InstanceResponse[],
  freedoms: Freedoms,
): string | null {
  const free = of.filter(({ id }) => freedoms.has(id));
  const [first] = free;
  if (first === undefined) return null;
  const who =
    of.length === 1
      ? "Can still move"
      : free.length === of.length
        ? "All can still move"
        : `${free.length} can still move`;
  const count = freedoms.get(first.id) ?? null;
  if (free.some(({ id }) => freedoms.get(id) !== count)) return who;
  return count === null
    ? `${who}: how far depends on the other joints it is held by`
    : `${who}: ${degrees(count)}${of.length === 1 ? "" : " each"}`;
}

/** A probe's numbers as attributes (full precision; JSON for vectors). */
function probeAttributes(probe: JointProbe | undefined) {
  if (probe === undefined) return {};
  const vec = (v: { x: number; y: number; z: number }) =>
    JSON.stringify([v.x, v.y, v.z]);
  return {
    "data-joint-rot": probe.rotDeg ?? "",
    "data-joint-lin": probe.linMm ?? "",
    "data-joint-at-limit": probe.atLimit ? "true" : "false",
    "data-joint-axis": vec(probe.axis),
    "data-joint-origin-a": vec(probe.originA),
    "data-joint-origin-b": vec(probe.originB),
  };
}

function howMany(
  instances: readonly InstanceResponse[],
  is: (instance: InstanceResponse) => boolean,
): "all" | "some" | "none" {
  const n = instances.filter(is).length;
  return n === 0 ? "none" : n === instances.length ? "all" : "some";
}

export function AssemblyBrowser(props: AssemblyBrowserProps) {
  const {
    name,
    loaded,
    error,
    groups,
    instances,
    mates,
    patterns,
    mirrors,
    componentName,
    solve,
    patternStates,
    mirrorStates,
    jointProbes,
    jointsFailed,
    freedoms,
    outOfDate,
    clashing,
    unverified,
    failedByComponent,
    subFaults,
    shortScrews,
    visibility,
    selectedInstanceId,
    menuKey,
    commandOpen,
    inner,
    modeInside,
  } = props;
  const unit = useDocumentLengthUnit();
  const opened = useAssemblyBrowserStore((state) => state.open);
  const query = useAssemblyBrowserStore((state) => state.query);
  const filter = useAssemblyBrowserStore((state) => state.filter);
  const picked = useAssemblyBrowserStore((state) => state.picked);
  const pickedIds = useAssemblyBrowserStore((state) => state.pickedIds);
  const focusRequest = useAssemblyBrowserStore((state) => state.focusRequest);
  const setOpen = useAssemblyBrowserStore((state) => state.setOpen);
  const pick = useAssemblyBrowserStore((state) => state.pick);
  const requestFocus = useAssemblyBrowserStore((state) => state.requestFocus);
  const renaming = useAssemblyBrowserStore((state) => state.renaming);
  const rename = useAssemblyBrowserStore((state) => state.rename);
  const clearSearch = useAssemblyBrowserStore((state) => state.clearSearch);
  const searching = query.trim() !== "" || filter !== "all";

  // --- WHAT IS TRUE OF EACH ROW --------------------------------------------

  const mateRows = useMemo(() => {
    const labels = jointLabels(mates);
    const failed = new Set(solve.mateErrors.map((e) => e.mate_id));
    const conflicting = new Set(solve.diagnosis?.conflicting_mates ?? []);
    const tags = mateTags(mates);
    return mates.map((mate) => ({
      mate,
      tag: tags.get(mate.id) ?? "",
      joint: labels.has(mate.id),
      label: labels.get(mate.id) ?? mateLabel(mate.mate),
      joins: mateInstanceIds(mate.mate).map(componentName).join(", "),
      fault: failed.has(mate.id)
        ? ("unresolved" as const)
        : conflicting.has(mate.id)
          ? ("conflict" as const)
          : null,
    }));
  }, [mates, solve.mateErrors, solve.diagnosis, componentName]);

  const faultsOf = useMemo(() => {
    const map = new Map<string, SubFaultNote[]>();
    for (const note of subFaults) {
      map.set(note.componentId, [...(map.get(note.componentId) ?? []), note]);
    }
    return map;
  }, [subFaults]);
  const isFailed = ({ id }: InstanceResponse) =>
    failedByComponent.has(id) || faultsOf.has(id) || shortScrews.has(id);
  const factsOf = (of: readonly InstanceResponse[]): ComponentFacts => {
    const hidden = of.filter(
      ({ id }) => visibilityModeOf(visibility, id) === "hidden",
    ).length;
    const hiddenInside = of
      .filter(({ id }) => visibilityModeOf(visibility, id) !== "hidden")
      .reduce(
        (sum, { id }) =>
          sum + hiddenInstanceCount(visibility, inner.drawn([id])),
        0,
      );
    return {
      grounded: howMany(of, (i) => i.grounded),
      loose: howMany(of, (i) => freedoms.has(i.id)),
      moves: movesText(of, freedoms),
      failed: of.some(isFailed),
      clash: of.some((i) => clashing.has(i.id))
        ? "measured"
        : of.some((i) => unverified.has(i.id))
          ? "unverified"
          : null,
      outOfDate: of.some((i) => outOfDate.has(i.id))
        ? solve.activity === "solving"
          ? "updating"
          : "out of date"
        : null,
      view: sharedMode(
        visibility,
        of.map((i) => i.id),
      ),
      someHidden: hidden === of.length ? 0 : hidden + hiddenInside,
    };
  };

  // --- WHAT IS LISTED ------------------------------------------------------

  const kindOf = (group: ComponentGroup) =>
    group.fastener
      ? ("fastener" as const)
      : group.instances[0]?.ref_document_kind === "assembly"
        ? ("sub-assembly" as const)
        : ("part" as const);
  const failedInside = (part: InnerPart) =>
    (failedByComponent.get(part.componentId) ?? []).some(
      ({ partDocumentId }) =>
        partDocumentId !== null && inner.uses(part.path, partDocumentId),
    );
  const clashInside = (part: InnerPart): ComponentFacts["clash"] => {
    const { measured, unverifiedOnly } = props.clashingInside;
    if (measured.size + unverifiedOnly.size === 0) return null;
    const drawn = inner.drawn(part.path);
    return drawn.some((id) => measured.has(id))
      ? "measured"
      : drawn.some((id) => unverifiedOnly.has(id))
        ? "unverified"
        : null;
  };
  const matchesInside = (part: InnerPart) =>
    (filter === "all" ||
      (filter === "wrong" &&
        (failedInside(part) || clashInside(part) !== null)) ||
      (filter === "hidden" && modeInside(part) === "hidden")) &&
    matchesSearch(query, part.name, part.kind);
  /** A search looks inside as well, at any depth. */
  const foundInside = (path: readonly string[]): boolean =>
    inner
      .of(path)
      .some((part) => matchesInside(part) || foundInside(part.path));
  const keepsInside = (part: InnerPart) =>
    !searching || matchesInside(part) || foundInside(part.path);
  const keepsInstance = (group: ComponentGroup, instance: InstanceResponse) => {
    if (!searching) return true;
    const { id } = instance;
    const inFilter =
      filter === "all" ||
      (filter === "wrong" &&
        (isFailed(instance) || clashing.has(id) || unverified.has(id))) ||
      (filter === "loose" && freedoms.has(id)) ||
      (filter === "grounded" && instance.grounded) ||
      (filter === "hidden" && visibilityModeOf(visibility, id) === "hidden");
    return (
      (inFilter && matchesSearch(query, instance.name, kindOf(group))) ||
      foundInside([id])
    );
  };
  const place = (group: ComponentGroup) => {
    const kept = group.instances.filter((i) => keepsInstance(group, i));
    return { group, kept: new Set(kept.map((i) => i.id)) };
  };
  const parts = groups.parts.map(place);
  const fasteners = groups.fasteners.map(place);
  type Placed = (typeof parts)[number];
  const keptMate = (row: (typeof mateRows)[number]) =>
    !searching ||
    ((filter === "all" || (filter === "wrong" && row.fault !== null)) &&
      matchesSearch(
        query,
        row.label,
        row.tag,
        row.joins,
        row.joint ? "joint" : "mate",
      ));
  const copyRows = {
    patterns: patterns.map((pattern) => {
      const state = solve.stale ? undefined : patternStates.get(pattern.id);
      return {
        pattern,
        title: patternTitle(patterns, pattern),
        of: patternSeedNames(instances, pattern.pattern),
        count: state?.count ?? null,
        failed: state !== undefined && state.count === null,
        note:
          state === undefined
            ? null
            : state.count === null
              ? (state.error_message ?? "It was not placed.")
              : (state.warning_message ?? null),
      };
    }),
    mirrors: mirrors.map((mirror) => {
      const state = solve.stale ? undefined : mirrorStates.get(mirror.id);
      return {
        mirror,
        title: mirrorTitle(mirrors, mirror),
        of: mirrorSeedNames(instances, mirror.mirror),
        placed: state?.placed ?? "",
        note: mirrorWarning(instances, state),
      };
    }),
  };
  const keptCopies = (row: {
    title: string;
    of: string;
    note: string | null;
  }) =>
    !searching ||
    ((filter === "all" || (filter === "wrong" && row.note !== null)) &&
      matchesSearch(query, row.title, row.of));

  const fallback = (key: string): boolean => {
    if (key === foldKey("components")) return true;
    if (key === foldKey("patterns")) return patterns.length <= OPEN_AT_MOST;
    if (key === foldKey("mirrors")) return mirrors.length <= OPEN_AT_MOST;
    if (key === foldKey("joints") || key === foldKey("mates"))
      return jointsFailed || mates.length <= OPEN_AT_MOST;
    return false;
  };
  const isOpen = (key: string) => opened.get(key) ?? fallback(key);
  // A search shows what it found, whatever was folded.
  const foldOpen = (fold: AssemblyFold) => searching || isOpen(foldKey(fold));
  const fastenersOpen =
    foldOpen("components") && (searching || isOpen(FASTENERS_KEY));
  // Found by the name they share: the one row says it for all of them.
  const copiesOpen = ({ group, kept }: Placed) =>
    isOpen(copiesKey(group.key)) ||
    (searching &&
      (kept.size < group.instances.length ||
        group.instances.some(({ id }) => foundInside([id]))));

  const holdsParts = (instance: InstanceResponse) =>
    instance.ref_document_kind === "assembly";
  const insideOpen = (key: string, path: readonly string[]) =>
    isOpen(key) || (searching && foundInside(path));

  // --- THE ROWS BY KEY, TOP TO BOTTOM --------------------------------------

  const things = new Map<string, AssemblyRowThing>();
  const keyRows: KeyRow[] = [];
  const add = (
    key: string,
    thing: AssemblyRowThing,
    row: Pick<KeyRow, "name" | "level"> & { open?: boolean },
  ) => {
    things.set(key, thing);
    keyRows.push({
      key,
      name: row.name,
      level: row.level,
      open: row.open,
      drawable:
        thing.is === "component" ||
        thing.is === "copies" ||
        thing.is === "inner",
    });
  };
  const addFold = (fold: AssemblyFold) =>
    add(
      foldKey(fold),
      { is: "fold", fold },
      { name: FOLD_NAME[fold], level: 1, open: foldOpen(fold) },
    );
  const addInside = (path: readonly string[], level: number) => {
    for (const part of inner.of(path)) {
      if (!keepsInside(part)) continue;
      const open =
        part.kind === "sub-assembly"
          ? insideOpen(part.key, part.path)
          : undefined;
      add(
        part.key,
        { is: "inner", part },
        { name: part.name, level, ...(open === undefined ? {} : { open }) },
      );
      if (open === true) addInside(part.path, level + 1);
    }
  };
  const addComponent = (
    instance: InstanceResponse,
    name: string,
    level: number,
  ) => {
    const key = componentKey(instance.id);
    const open = holdsParts(instance)
      ? insideOpen(key, [instance.id])
      : undefined;
    add(
      key,
      { is: "component", instance },
      { name, level, ...(open === undefined ? {} : { open }) },
    );
    if (open === true) addInside([instance.id], level + 1);
  };
  const addGroups = (list: readonly Placed[], level: number) => {
    for (const placed of list) {
      const { group, kept } = placed;
      if (kept.size === 0) continue;
      const [only] = group.instances;
      if (group.instances.length === 1 && only !== undefined) {
        addComponent(only, group.name, level);
        continue;
      }
      const open = copiesOpen(placed);
      add(
        copiesKey(group.key),
        {
          is: "copies",
          key: copiesKey(group.key),
          name: group.name,
          instances: group.instances,
        },
        { name: group.name, level, open },
      );
      if (!open) continue;
      for (const instance of group.instances) {
        if (!kept.has(instance.id)) continue;
        addComponent(instance, instance.name, level + 1);
      }
    }
  };
  const allFasteners = groups.fasteners.flatMap((group) => group.instances);
  const showFasteners = fasteners.some(({ kept }) => kept.size > 0);
  const showComponents =
    !searching || showFasteners || parts.some(({ kept }) => kept.size > 0);
  if (showComponents) addFold("components");
  if (foldOpen("components")) {
    addGroups(parts, 2);
    if (showFasteners) {
      add(
        FASTENERS_KEY,
        {
          is: "copies",
          key: FASTENERS_KEY,
          name: "Fasteners",
          instances: allFasteners,
        },
        { name: "Fasteners", level: 2, open: fastenersOpen },
      );
      if (fastenersOpen) addGroups(fasteners, 3);
    }
  }
  const addCopies = (
    fold: "patterns" | "mirrors",
    list: readonly { key: string; title: string; thing: AssemblyRowThing }[],
  ) => {
    addFold(fold);
    if (!foldOpen(fold)) return;
    for (const row of list)
      add(row.key, row.thing, { name: row.title, level: 2 });
  };
  const shownPatterns = copyRows.patterns.filter(keptCopies);
  const shownMirrors = copyRows.mirrors.filter(keptCopies);
  if (shownPatterns.length > 0) {
    addCopies(
      "patterns",
      shownPatterns.map(({ pattern, title }) => ({
        key: patternKey(pattern.id),
        title,
        thing: { is: "pattern", pattern },
      })),
    );
  }
  if (shownMirrors.length > 0) {
    addCopies(
      "mirrors",
      shownMirrors.map(({ mirror, title }) => ({
        key: mirrorKey(mirror.id),
        title,
        thing: { is: "mirror", mirror },
      })),
    );
  }
  // The solver counts them together, so a mate keeps its number in the list.
  const jointFolds = (["joints", "mates"] as const).map((fold) => {
    const rows = mateRows.filter((row) => row.joint === (fold === "joints"));
    const shown = rows.filter(keptMate);
    return {
      fold,
      rows,
      // With no mates there is nothing to tell apart from the joints.
      listed: fold === "joints" ? loaded : rows.length > 0,
      shown: loaded && (searching ? shown.length > 0 : true),
      found: shown,
    };
  });
  for (const { fold, listed, shown, found } of jointFolds) {
    if (!listed || !shown) continue;
    addFold(fold);
    if (!foldOpen(fold)) continue;
    for (const { mate, label } of found)
      add(mateKey(mate.id), { is: "mate", mate }, { name: label, level: 2 });
  }

  // --- SELECTION, FOCUS AND SCROLLING --------------------------------------

  // One thing is selected. A component is, in the 3D view too; a joint or a
  // pattern picked here is until a component takes over.
  const selectedKey =
    selectedInstanceId === null ? picked : componentKey(selectedInstanceId);
  useEffect(() => {
    if (selectedInstanceId !== null) pick(null);
  }, [selectedInstanceId, pick]);
  const {
    treeRef,
    tabKey,
    setFocusKey,
    elementOf,
    focusRow,
    passOn,
    menuOpens,
  } = useTreeFocus({
    rows: keyRows,
    selectedKey,
    menuKey,
    focusRequest,
    onFocusServed: () => requestFocus(null),
    renamingKey: renaming === null ? null : componentKey(renaming.id),
  });
  /** The rows *id*'s own row is folded under. */
  const holdersOf = (id: string | null) => {
    const holder = [...groups.parts, ...groups.fasteners].find((group) =>
      group.instances.some((i) => i.id === id),
    );
    return {
      holder,
      holderKey:
        holder !== undefined && holder.instances.length > 1
          ? copiesKey(holder.key)
          : null,
    };
  };
  const unfold = (fastener: boolean, holderKey: string | null) =>
    setOpen(
      [
        foldKey("components"),
        ...(fastener ? [FASTENERS_KEY] : []),
        ...(holderKey === null ? [] : [holderKey]),
      ],
      true,
    );
  // Selected in the 3D view: open what holds it and bring it into view.
  const { holder, holderKey } = holdersOf(selectedInstanceId);
  const inFasteners = holder?.fastener === true;
  const known = holder !== undefined;
  useEffect(() => {
    if (selectedInstanceId === null || !known) return;
    unfold(inFasteners, holderKey);
    // Once for each selection: a row folded afterwards stays folded.
  }, [selectedInstanceId, known, inFasteners, holderKey, setOpen]);
  useReveal(treeRef, known ? selectedInstanceId : null, () => {
    if (selectedInstanceId === null) return;
    elementOf(componentKey(selectedInstanceId))?.scrollIntoView?.({
      block: "nearest",
    });
  });

  // The same for a part inside a sub-assembly, which the 3D view can pick too.
  const pickedPart = selectedInstanceId === null ? inner.at(picked) : null;
  const pickedInside = pickedPart?.key ?? null;
  useEffect(() => {
    if (pickedPart === null) return;
    const { path, componentId } = pickedPart;
    const { holder, holderKey } = holdersOf(componentId);
    unfold(holder?.fastener === true, holderKey);
    setOpen(
      [
        componentKey(componentId),
        ...path
          .slice(0, -1)
          .flatMap((_, at) =>
            at === 0 ? [] : [innerKey(path.slice(0, at + 1))],
          ),
      ],
      true,
    );
    // Once for each pick, as above.
  }, [pickedInside]);
  useReveal(treeRef, pickedInside, () => {
    if (pickedInside === null) return;
    elementOf(pickedInside)?.scrollIntoView?.({ block: "nearest" });
  });
  /** Whether what is picked is folded away inside this one. */
  const holdsPicked = (path: readonly string[]) =>
    pickedPart !== null &&
    path.length < pickedPart.path.length &&
    path.every((id, at) => pickedPart.path[at] === id);

  // F2 in the 3D view: the row can be folded away or left out by a search. It
  // is brought back first; the field waits until it can be seen.
  const renamingKey = renaming === null ? null : componentKey(renaming.id);
  const renamingShown = renamingKey === null || things.has(renamingKey);
  useLayoutEffect(() => {
    if (renaming === null || renamingShown) return;
    const { holder, holderKey } = holdersOf(renaming.id);
    if (holder === undefined) return rename(null);
    if (searching) clearSearch();
    unfold(holder.fastener, holderKey);
    // Once for each rename: a search typed later is the user's own.
  }, [renaming]);

  // --- WHAT A ROW ASKS FOR -------------------------------------------------

  const toggle = (key: string) => {
    const row = keyRows.find((r) => r.key === key);
    if (row?.open !== undefined) setOpen(key, !row.open);
  };
  const select = (key: string) => {
    const thing = things.get(key);
    if (thing === undefined) return;
    if (thing.is === "fold" || thing.is === "copies") toggle(key);
    else if (thing.is === "component") props.onSelect(thing.instance.id);
    else {
      props.onSelect(null);
      // Its two components light in the 3D view.
      pick(
        key,
        thing.is === "mate"
          ? mateInstanceIds(thing.mate.mate).map(props.componentOf)
          : undefined,
      );
    }
  };
  const edit = (key: string) => {
    const thing = things.get(key);
    if (thing === undefined) return;
    if (thing.is === "fold" || thing.is === "copies") toggle(key);
    else if (commandOpen) select(key);
    else props.onEdit(thing);
  };
  const toggleView = (key: string) => {
    const thing = things.get(key);
    if (thing?.is === "component") props.onToggleView([thing.instance.id]);
    if (thing?.is === "inner") props.onToggleInside(thing.part);
    if (thing?.is === "copies")
      props.onToggleView(thing.instances.map((i) => i.id));
  };
  const openMenu = (key: string, at: MenuPlace) => {
    const thing = things.get(key);
    if (thing === undefined) return;
    menuOpens(key);
    props.onMenu(key, thing, at);
  };
  const press = useMenuPress((target, at) => {
    const item = target.closest<HTMLElement>("[data-row-key]");
    const key = item?.dataset["rowKey"];
    if (key === undefined || item?.dataset["menu"] === undefined) return false;
    openMenu(key, at);
    return true;
  });

  const commitRename: RowActions["commitRename"] = (
    key,
    typed,
    shown,
    leave,
  ) => {
    // Enter closes the field, and closing it is also a blur.
    if (renaming === null || componentKey(renaming.id) !== key) return;
    if (leave === undefined) requestFocus(key);
    rename(null);
    const next = typed.trim();
    if (next !== "" && next !== shown)
      props.onRename(renaming.id, renaming.was, next);
  };
  const cancelRename = (key: string) => {
    requestFocus(key);
    rename(null);
  };

  // One object for the tree's life, so a row re-renders for its own facts
  // only; it always calls this render's functions.
  const latest = useRef({
    select,
    edit,
    toggle,
    toggleView,
    openMenu,
    commitRename,
    cancelRename,
  });
  latest.current = {
    select,
    edit,
    toggle,
    toggleView,
    openMenu,
    commitRename,
    cancelRename,
  };
  const isFoldRow = useRef((key: string) => things.has(key));
  isFoldRow.current = (key) => {
    const is = things.get(key)?.is;
    return is === "fold" || is === "copies";
  };
  const on = useMemo<RowActions>(() => {
    const none = () => {};
    return {
      select: (key) => latest.current.select(key),
      edit: (key) => {
        // The two clicks already folded and unfolded a shared row.
        if (!isFoldRow.current(key)) latest.current.edit(key);
      },
      toggle: (key) => latest.current.toggle(key),
      toggleView: (key) => latest.current.toggleView(key),
      openMenu: (key, at) => latest.current.openMenu(key, at),
      focused: setFocusKey,
      commitRename: (...args) => latest.current.commitRename(...args),
      cancelRename: (key) => latest.current.cancelRename(key),
      dragStart: none,
      dragMove: none,
      dragEnd: none,
      dragCancel: none,
    };
  }, [setFocusKey]);

  const lit = litThing({
    selectedInstanceId,
    picked,
    pickedIds,
    groups,
    instances,
    mates,
    patterns,
    mirrors,
    inner,
  });
  const keys = useBrowserKeys({
    rows: () => keyRows,
    focus: focusRow,
    setOpen: (key, open) => {
      if (!searching) setOpen(key, open);
    },
    select,
    edit,
    rename: () => {
      if (commandOpen) return;
      if (lit?.is === "component")
        rename({ id: lit.instance.id, was: lit.instance.name });
      if (lit?.is === "inner")
        useAssemblyBrowserStore.getState().askElsewhere("rename");
    },
    remove: () => {
      if (lit === null || commandOpen) return;
      if (selectedKey !== null && lit.is !== "inner") passOn(selectedKey);
      props.onRemove(lit);
    },
    // As in the 3D view; with no component lit, the row with the keyboard.
    toggleView: (key) => {
      if (lit?.is === "component") props.onToggleView([lit.instance.id]);
      else if (lit?.is === "inner") props.onToggleInside(lit.part);
      else if (lit?.is === "copies")
        props.onToggleView(lit.instances.map((i) => i.id));
      else toggleView(key);
    },
    openMenu,
    move: () => {},
  });

  // --- DRAWING IT ----------------------------------------------------------

  const rowState = (key: string) => ({
    rowKey: key,
    selected: selectedKey === key,
    tabStop: tabKey === key,
    lit: menuKey === key,
    on,
  });
  const foldRow = (fold: AssemblyFold, count: number) => (
    <BrowserRow
      {...rowState(foldKey(fold))}
      level={1}
      name={FOLD_NAME[fold]}
      title={FOLD_TITLE[fold]}
      said={count === 0 ? "" : String(count)}
      count={count === 0 ? undefined : count}
      open={foldOpen(fold)}
      testId={`browser-group-${fold}`}
      toggleTestId={`browser-toggle-${fold}`}
    />
  );

  /**
   * What is wrong with these components, under the lowest row that is on
   * screen for them. Copies of one part fail alike, so its failure is said once.
   */
  const notesFor = (
    of: readonly InstanceResponse[],
    said: { parts: boolean; own: boolean },
  ): ReactNode => {
    const notes: ReactNode[] = [];
    const told = new Set<string>();
    for (const { id } of of) {
      const failures = (failedByComponent.get(id) ?? []).filter((failure) => {
        const key = failure.partDocumentId ?? failure.message;
        return !told.has(key) && told.add(key);
      });
      if (said.parts && failures.length > 0) {
        notes.push(
          <FailedPartNotes key={id} componentId={id} failures={failures} />,
        );
      }
      if (!said.own) continue;
      const faults = faultsOf.get(id);
      if (faults !== undefined) {
        notes.push(
          <SubFaultNotes
            key={`${id}:sub`}
            notes={faults}
            testId={`instance-sub-fault-${id}`}
            className={BROWSER_NOTE}
          />,
        );
      }
      if (shortScrews.has(id)) {
        notes.push(
          <ShortScrewNote
            key={`${id}:short`}
            missing={shortScrews.get(id)}
            where="tree"
            testId={`instance-short-${id}`}
          />,
        );
      }
    }
    const more = notes.length - NOTES_AT_MOST;
    if (more <= 0) return notes;
    return (
      <>
        {notes.slice(0, NOTES_AT_MOST)}
        <Quiet>{`${more} more like it.`}</Quiet>
      </>
    );
  };

  /** The rows of what is inside, made only once it is opened. */
  const insideRows = (path: readonly string[], level: number): ReactNode => {
    const parts = inner.of(path);
    return (
      <ul role="none">
        {parts.length > 0 ? null : (
          <Quiet testId="inner-empty">
            {props.innerMissing === null
              ? "Nothing in it."
              : props.innerMissing || "Loading…"}
          </Quiet>
        )}
        {parts.filter(keepsInside).map((part) => {
          const open =
            part.kind === "sub-assembly"
              ? insideOpen(part.key, part.path)
              : undefined;
          const view = modeInside(part);
          return (
            <li
              key={part.key}
              role="none"
              data-testid="inner-row"
              data-name={part.name}
              data-visibility={view}
            >
              <ComponentRow
                {...rowState(part.key)}
                grounded="none"
                loose="none"
                moves={null}
                failed={failedInside(part)}
                clash={clashInside(part)}
                outOfDate={null}
                view={view}
                someHidden={0}
                inside
                level={level}
                id={part.path.join("/")}
                name={part.name}
                fullName={part.name}
                kind={part.kind}
                copies={1}
                open={open}
                holdsSelected={open === false && holdsPicked(part.path)}
              />
              {open === true ? insideRows(part.path, level + 1) : null}
            </li>
          );
        })}
      </ul>
    );
  };

  const componentRow = (
    instance: InstanceResponse,
    group: ComponentGroup,
    level: number,
    listed: boolean,
  ) => {
    const alone = group.instances.length === 1;
    const open = holdsParts(instance)
      ? insideOpen(componentKey(instance.id), [instance.id])
      : undefined;
    return (
      <li
        key={instance.id}
        role="none"
        hidden={!listed}
        data-testid="instance-row"
        data-instance-id={instance.id}
        data-visibility={visibilityModeOf(visibility, instance.id)}
      >
        <ComponentRow
          {...rowState(componentKey(instance.id))}
          {...factsOf([instance])}
          level={level}
          id={instance.id}
          name={alone ? partNameOf(instance.name) : instance.name}
          fullName={instance.name}
          kind={kindOf(group)}
          copies={1}
          open={open}
          holdsSelected={open === false && holdsPicked([instance.id])}
          renaming={renamingShown && renamingKey === componentKey(instance.id)}
        />
        {listed ? notesFor([instance], { parts: alone, own: true }) : null}
        {listed && open === true ? insideRows([instance.id], level + 1) : null}
      </li>
    );
  };
  const groupRows = (list: readonly Placed[], level: number, listed: boolean) =>
    list.map((placed) => {
      const { group, kept } = placed;
      const [first] = group.instances;
      if (first === undefined) return null;
      if (group.instances.length === 1)
        return componentRow(first, group, level, listed && kept.size > 0);
      const key = copiesKey(group.key);
      const open = copiesOpen(placed);
      return (
        <li
          key={key}
          role="none"
          hidden={!listed || kept.size === 0}
          data-testid="copies-row"
          data-name={group.name}
          data-count={group.instances.length}
        >
          <ComponentRow
            {...rowState(key)}
            {...factsOf(group.instances)}
            level={level}
            id={first.id}
            name={group.name}
            fullName={group.name}
            kind={kindOf(group)}
            copies={group.instances.length}
            open={open}
            holdsSelected={
              !open &&
              group.instances.some(
                (i) => i.id === selectedInstanceId || holdsPicked([i.id]),
              )
            }
          />
          {listed && kept.size > 0
            ? notesFor(group.instances, { parts: true, own: !open })
            : null}
          <ul role="none" hidden={!open}>
            {group.instances.map((instance) =>
              componentRow(
                instance,
                group,
                level + 1,
                listed && open && kept.has(instance.id),
              ),
            )}
          </ul>
        </li>
      );
    });

  const componentsOpen = foldOpen("components");
  const nothingFound = searching && keyRows.length === 0;

  return (
    <section
      aria-label="Browser"
      className="border border-hairline bg-anvil"
      data-testid="assembly-tree"
    >
      <div
        ref={treeRef}
        role="tree"
        aria-label={name === "" ? "Assembly" : name}
        className="py-1"
        onKeyDown={(event) => {
          // An open command owns Enter: here it would leave the assembly.
          if (commandOpen && event.key === "Enter") return;
          keys.onKeyDown(event);
        }}
        onKeyUp={keys.onKeyUp}
        {...press}
        onPointerDown={(event) => {
          keys.onPointerDown();
          press.onPointerDown(event);
        }}
      >
        <ul role="none">
          <li role="none" hidden={!showComponents}>
            {foldRow("components", instances.length)}
            {error !== null ? (
              <p
                role="alert"
                data-testid="assembly-tree-error"
                className="py-1 pl-[38px] pr-3 font-body text-xs text-flag"
              >
                {error.message}
              </p>
            ) : !loaded ? (
              <Quiet>Loading…</Quiet>
            ) : instances.length === 0 ? (
              <Quiet testId="assembly-empty">
                No parts yet. Add a part to start; the first one is grounded.
              </Quiet>
            ) : null}
            <ul role="none" data-testid="instance-list">
              {groupRows(parts, 2, componentsOpen)}
              {allFasteners.length === 0 ? null : (
                <li
                  role="none"
                  hidden={!componentsOpen || !showFasteners}
                  data-testid="fasteners-row"
                >
                  <FastenersRow
                    {...rowState(FASTENERS_KEY)}
                    facts={factsOf(allFasteners)}
                    count={allFasteners.length}
                    open={fastenersOpen}
                    holdsSelected={!fastenersOpen && inFasteners}
                  />
                  {fastenersOpen || !componentsOpen
                    ? null
                    : notesFor(allFasteners, { parts: true, own: true })}
                  <ul role="none" hidden={!fastenersOpen}>
                    {groupRows(fasteners, 3, fastenersOpen)}
                  </ul>
                </li>
              )}
            </ul>
          </li>
          {patterns.length === 0 ? null : (
            <li role="none" hidden={shownPatterns.length === 0}>
              {foldRow("patterns", patterns.length)}
              <ul role="none" data-testid="pattern-list">
                {copyRows.patterns.map((row) => {
                  const { pattern, note } = row;
                  return (
                    <li
                      key={pattern.id}
                      role="none"
                      hidden={!foldOpen("patterns") || !keptCopies(row)}
                      data-testid="pattern-row"
                      data-pattern-id={pattern.id}
                      data-pattern-type={pattern.pattern.type}
                      data-pattern-count={row.count ?? ""}
                    >
                      <CopiesRow
                        {...rowState(patternKey(pattern.id))}
                        level={2}
                        what="pattern"
                        name={row.title}
                        of={row.of}
                        count={row.count}
                        failed={row.failed}
                      />
                      {note === null ? null : (
                        <p
                          role="note"
                          className={`${BROWSER_NOTE} font-body text-xs`}
                          data-testid="pattern-row-warning"
                        >
                          {note}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          )}
          {mirrors.length === 0 ? null : (
            <li role="none" hidden={shownMirrors.length === 0}>
              {foldRow("mirrors", mirrors.length)}
              <ul role="none" data-testid="mirror-list">
                {copyRows.mirrors.map((row) => {
                  const { mirror, note } = row;
                  return (
                    <li
                      key={mirror.id}
                      role="none"
                      hidden={!foldOpen("mirrors") || !keptCopies(row)}
                      data-testid="mirror-row"
                      data-mirror-id={mirror.id}
                      data-mirror-placed={row.placed}
                      data-mirror-warning={note === null ? undefined : "true"}
                    >
                      <CopiesRow
                        {...rowState(mirrorKey(mirror.id))}
                        level={2}
                        what="mirror"
                        name={row.title}
                        of={row.of}
                        count={null}
                        failed={note !== null}
                      />
                      {note === null ? null : (
                        <p
                          role="note"
                          className={`${BROWSER_NOTE} font-body text-xs`}
                          data-testid="mirror-warning"
                        >
                          {note}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          )}
          {jointFolds.map(({ fold, rows, listed, shown }) =>
            !listed ? null : (
              <li key={fold} role="none" hidden={!shown}>
                {foldRow(fold, rows.length)}
                {mates.length === 0 && foldOpen(fold) ? (
                  <Quiet testId="mates-empty">
                    No joints yet. Press J to join two parts.
                  </Quiet>
                ) : null}
                <ul role="none" data-testid={`${fold}-list`}>
                  {rows.map((row) => {
                    const { mate } = row;
                    const probe =
                      row.joint && !solve.stale
                        ? jointProbes?.get(mate.id)
                        : undefined;
                    return (
                      <li
                        key={mate.id}
                        role="none"
                        hidden={!foldOpen(fold) || !keptMate(row)}
                        data-testid="mate-row"
                        data-mate-id={mate.id}
                        data-mate-tag={row.tag}
                        // Its own word about itself, for a reader that wants to
                        // tell "no fault" from "not yet known".
                        data-mate-state={
                          solve.stale ? "pending" : (row.fault ?? "ok")
                        }
                        data-mate-label={row.label}
                        {...probeAttributes(probe)}
                      >
                        <MateRow
                          {...rowState(mateKey(mate.id))}
                          level={2}
                          id={mate.id}
                          type={mate.mate.type}
                          label={row.label}
                          tag={row.tag}
                          joins={row.joins}
                          value={mateDetail(mate.mate, unit)}
                          atLimit={probe?.atLimit === true}
                          fault={row.fault}
                        />
                      </li>
                    );
                  })}
                </ul>
              </li>
            ),
          )}
        </ul>
        {nothingFound ? (
          <Quiet testId="browser-nothing-found">
            {query.trim() === ""
              ? "Nothing to show here."
              : `Nothing matches “${query.trim()}”.`}
          </Quiet>
        ) : null}
      </div>
    </section>
  );
}

/** Every library fastener under one row, as SolidWorks files its Toolbox. */
function FastenersRow({
  facts,
  count,
  open,
  holdsSelected,
  ...row
}: Pick<
  Parameters<typeof BrowserRow>[0],
  "rowKey" | "selected" | "tabStop" | "lit" | "on"
> & {
  facts: ComponentFacts;
  count: number;
  open: boolean;
  holdsSelected: boolean;
}) {
  return (
    <BrowserRow
      {...row}
      level={2}
      name="Fasteners"
      said={[String(count), facts.failed ? "failed" : ""]
        .filter(Boolean)
        .join(", ")}
      icon={<FolderIcon size={16} />}
      count={count}
      open={open}
      marked={holdsSelected}
      bad={facts.failed}
      dim={facts.view === "hidden"}
      view={facts.view satisfies VisibilityMode}
      testId="fasteners-select"
      toggleTestId="fasteners-toggle"
      viewTestId="fasteners-visibility"
    />
  );
}
