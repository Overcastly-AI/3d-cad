/**
 * The assembly workspace's left panel: the browser, its search box, and what
 * failed pinned above it. Works out what the rows say from the graph and the
 * solve, and hands what they ask for to the page's own menus and verbs.
 */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { AssemblyGraphResponse } from "../api/assemblies";
import { fetchMaterials, type MaterialAssignment } from "../api/materials";
import type { FeatureTreeResponse } from "../api/parts";
import {
  AssemblyBrowser,
  type AssemblyBrowserProps,
  type AssemblyRowThing,
} from "../components/assemblyBrowser/AssemblyBrowser";
import { litThing, sharedThing } from "../components/assemblyBrowser/litThing";
import { ChromeRail, ChromeRailProvider } from "../components/ChromeRail";
import { FloatingPanel } from "../components/FloatingPanel";
import { BrowserSearch } from "../components/partBrowser/BrowserSearch";
import { PinnedFailure } from "../components/partBrowser/PinnedFailure";
import {
  ASSEMBLY_FILTERS,
  type AssemblyFold,
  componentKey,
  copiesKey,
  FASTENERS_KEY,
  foldKey,
  mateKey,
  useAssemblyBrowserStore,
} from "../features/assemblyBrowserStore";
import type { AssemblySolve } from "../features/assemblySolve";
import { useGlobalKeys } from "../lib/modalGate";
import type { AssemblyCommandId } from "../shortcuts/commands";
import { KEY_DELETE } from "../shortcuts/registry";
import {
  sharedMode,
  type VisibilityMode,
  type VisibilityState,
} from "../viewport/instanceVisibility";
import {
  componentGroups,
  currentVersions,
  type Freedoms,
  freedoms,
  outOfDateComponents,
} from "./assemblyTree";
import { copiesMenu, foldMenu, innerMenu, repeatMenu } from "./assemblyMenus";
import type { InnerPart, InnerParts } from "./innerParts";
import { mateInstanceIds, mateNamesById } from "./mates";
import { mirrorTitle } from "./mirrors";
import type { FailedPart } from "./partFailures";
import { patternTitle } from "./patterns";
import type { NestedPart } from "./subAssemblies";
import type { SubFaultNote } from "./subFaults";
import type { LiveCommands } from "./useAssemblyMenus";
import type { useAssemblyPageMenus } from "./useAssemblyPageMenus";
import type { JointDialogApi } from "./useJointDialog";
import type { JointDriveApi } from "./useJointDrive";
import { useLastSettled } from "./useLastSettled";
import type { Mirrors } from "./useMirrors";
import type { Patterns } from "./usePatterns";

const NONE: Freedoms = new Map();

const FOLDS: Record<AssemblyFold, { name: string; adds: AssemblyCommandId }> = {
  components: { name: "Components", adds: "add-part" },
  patterns: { name: "Patterns", adds: "pattern" },
  mirrors: { name: "Mirrors", adds: "mirror" },
  joints: { name: "Joints", adds: "mate-joint" },
  mates: { name: "Mates", adds: "mate-coincident" },
};

export interface AssemblyBrowserRailProps {
  assemblyId: string;
  graph: AssemblyGraphResponse | undefined;
  graphError: Error | null;
  nested: ReadonlyMap<string, NestedPart>;
  /** What the sub-assemblies hold, for their rows. */
  inner: InnerParts;
  innerMissing: string | null;
  clashingInside: AssemblyBrowserProps["clashingInside"];
  solve: AssemblySolve;
  /** The parts' features; undefined while they are being read again. */
  partTrees: ReadonlyMap<string, FeatureTreeResponse> | undefined;
  /** Each part's own name, by document; undefined while they are read. */
  partNames: ReadonlyMap<string, string> | undefined;
  /** What each part is made of, by document; undefined while they are read. */
  partMaterials:
    ReadonlyMap<string, MaterialAssignment | null | undefined> | undefined;
  /** What the sub-assemblies were read as; empty while they are. */
  subStamp: string;
  clashing: ReadonlySet<string>;
  unverified: ReadonlySet<string>;
  failedByComponent: ReadonlyMap<string, readonly FailedPart[]>;
  subFaults: readonly SubFaultNote[];
  shortScrews: ReadonlyMap<string, number>;
  view: {
    visibility: VisibilityState;
    hiddenCount: number;
    toggleVisibility: (id: string) => void;
    toggleSeveral: (ids: readonly string[]) => void;
    setModeOfSeveral: (ids: readonly string[], mode: VisibilityMode) => void;
    isolate: (ids: readonly string[]) => void;
    showAll: () => void;
    modeInside: (part: InnerPart) => VisibilityMode;
    toggleInside: (part: InnerPart) => void;
  };
  selectedInstanceId: string | null;
  onSelect: (instanceId: string | null) => void;
  menus: ReturnType<typeof useAssemblyPageMenus>;
  commandOpen: boolean;
  /** A write or a history step is in flight. */
  busy: boolean;
  jointDialog: JointDialogApi;
  drive: JointDriveApi;
  patterns: Patterns;
  mirrors: Mirrors;
  onRename: (instanceId: string, was: string, name: string) => unknown;
  /** One write and one undo step for all of them. */
  onBatch: (
    instanceIds: readonly string[],
    action: "ground" | "unground" | "remove",
  ) => Promise<boolean>;
  onRemoveMate: (
    mate: AssemblyGraphResponse["mates"][number],
  ) => Promise<boolean>;
}

export function AssemblyBrowserRail(props: AssemblyBrowserRailProps) {
  const {
    assemblyId,
    graph,
    nested,
    inner,
    solve,
    partTrees,
    subStamp,
    view,
    menus,
    busy,
    patterns,
    mirrors,
  } = props;
  const instances = useMemo(() => graph?.instances ?? [], [graph]);
  const mates = useMemo(() => graph?.mates ?? [], [graph]);
  const name = graph?.assembly.name ?? "";

  const setAssembly = useAssemblyBrowserStore((state) => state.setAssembly);
  useEffect(() => setAssembly(assemblyId), [assemblyId, setAssembly]);

  // The name field can be asked for from the 3D view, with this panel folded.
  const renaming = useAssemblyBrowserStore((state) => state.renaming);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    if (renaming !== null) setAsked((times) => times + 1);
  }, [renaming]);
  const { selectedInstanceId } = props;
  const pickedInside = useAssemblyBrowserStore(
    (state) => inner.at(state.picked) !== null,
  );
  useGlobalKeys(
    "rename the selected component",
    (selectedInstanceId !== null || pickedInside) && !props.commandOpen && !busy
      ? (event) => {
          if (event.key !== "F2") return;
          if (selectedInstanceId === null) {
            event.preventDefault();
            useAssemblyBrowserStore.getState().askElsewhere("rename");
            return;
          }
          const instance = instances.find((i) => i.id === selectedInstanceId);
          if (instance === undefined) return;
          event.preventDefault();
          menus.component(instance).actions.rename();
        }
      : null,
  );

  // --- WHAT THE ROWS SAY ---------------------------------------------------

  // The parts are read again after every edit; until they are, a screw is
  // still a screw.
  const trees = useLastSettled(partTrees ?? null, assemblyId);
  const partNames = useLastSettled(props.partNames ?? null, assemblyId);
  const partMaterials = useLastSettled(props.partMaterials ?? null, assemblyId);
  const library = useQuery({
    queryKey: ["materials"],
    queryFn: () => fetchMaterials(),
    staleTime: Infinity,
    retry: false,
  });
  const materialName = useCallback(
    (key: string) =>
      library.data?.find((material) => material.key === key)?.name ?? key,
    [library.data],
  );
  const groups = useMemo(
    () =>
      componentGroups(
        instances,
        ({ ref_document_id }) => trees?.get(ref_document_id)?.fastener != null,
        ({ ref_document_id }) => partNames?.get(ref_document_id),
        ({ ref_document_id }) => {
          const made = partMaterials?.get(ref_document_id);
          const keys = new Set([
            ...(made?.default_material ? [made.default_material] : []),
            ...(made?.bodies ?? []).map((body) => body.material),
          ]);
          return keys.size === 0
            ? undefined
            : [...keys].map((key) => materialName(key)).join(" and ");
        },
      ),
    [instances, trees, partNames, partMaterials, materialName],
  );
  const names = useMemo(
    () => new Map(instances.map((instance) => [instance.id, instance.name])),
    [instances],
  );
  const { componentOf, componentName } = useMemo(() => {
    const componentOf = (id: string) => nested.get(id)?.groupId ?? id;
    return {
      componentOf,
      componentName: (id: string) => names.get(componentOf(id)) ?? "Missing",
    };
  }, [nested, names]);

  const settled = !solve.stale;
  const current = useMemo(
    () =>
      partTrees === undefined
        ? null
        : currentVersions(instances, (instance) =>
            instance.ref_document_kind === "assembly"
              ? subStamp || undefined
              : partTrees
                  .get(instance.ref_document_id)
                  ?.tree_version.toString(),
          ),
    [instances, partTrees, subStamp],
  );
  const drawn = useLastSettled(settled ? current : null, assemblyId);
  const outOfDate = useMemo(
    () => outOfDateComponents(drawn, current),
    [drawn, current],
  );
  const canMove = useLastSettled(
    settled ? solve.status !== "well_constrained" : null,
    assemblyId,
  );
  // A solve that conflicts counts nothing left to move, whatever still can.
  const remaining =
    settled && solve.status === "under_constrained"
      ? (solve.diagnosis?.remaining_dof ?? null)
      : null;
  const free = useMemo(() => {
    if (canMove !== true) return NONE;
    // One that could not be placed holds nothing.
    const unplaced = new Set(solve.mateErrors.map((error) => error.mate_id));
    return freedoms(
      instances,
      mates.filter((mate) => !unplaced.has(mate.id)),
      remaining,
      componentOf,
    );
  }, [canMove, remaining, solve.mateErrors, instances, mates, componentOf]);
  const failing = useMemo(
    () => ({
      unresolved: new Set(solve.mateErrors.map((error) => error.mate_id)),
      mates: [
        ...new Set([
          ...solve.mateErrors.map((error) => error.mate_id),
          ...(solve.diagnosis?.conflicting_mates ?? []),
        ]),
      ],
      parts: props.failedByComponent,
      subs: props.subFaults,
    }),
    [
      solve.mateErrors,
      solve.diagnosis,
      props.failedByComponent,
      props.subFaults,
    ],
  );
  const held = useLastSettled(settled ? failing : null, assemblyId);

  // --- WHAT FAILED, PINNED -------------------------------------------------

  const failures = useMemo(() => {
    if (held === null) return [];
    const mateNames = mateNamesById(mates);
    const shown = new Set<unknown>();
    return [
      ...held.mates.flatMap((id) => {
        const mate = mateNames.get(id);
        return mate === undefined
          ? []
          : [
              {
                key: mateKey(id),
                name: mate.name,
                headline: `${mate.name} ${held.unresolved.has(id) ? "could not be placed" : "cannot hold"}.`,
                detail: held.unresolved.has(id)
                  ? "What it was joined to is gone or has changed."
                  : "It asks for what the grounded parts and the other joints rule out.",
              },
            ];
      }),
      ...[...held.parts].flatMap(([id, parts]) =>
        parts
          .filter(
            (part) =>
              !shown.has(part.partDocumentId ?? part.message) &&
              shown.add(part.partDocumentId ?? part.message),
          )
          .map((part) => ({
            key: componentKey(id),
            name: part.name,
            headline: part.incomplete
              ? `${part.name} is incomplete.`
              : `${part.name} failed to build.`,
            detail: "The reason is under its row.",
          })),
      ),
      ...held.subs.map((fault) => ({
        key: componentKey(fault.componentId),
        name: fault.name,
        headline: `${fault.name}: ${fault.summary}.`,
        detail: "It is fixed inside the sub-assembly.",
      })),
    ];
  }, [held, mates]);
  const goTo = (key: string) => {
    const browser = useAssemblyBrowserStore.getState();
    browser.clearSearch();
    if (key.startsWith("mate:")) {
      const mate = mates.find((row) => mateKey(row.id) === key)?.mate;
      browser.setOpen(
        foldKey(mate?.type === "joint" ? "joints" : "mates"),
        true,
      );
      props.onSelect(null);
      browser.pick(
        key,
        mate === undefined ? [] : mateInstanceIds(mate).map(componentOf),
      );
    } else props.onSelect(key.slice(componentKey("").length));
    browser.requestFocus(key);
  };
  const [first] = failures;
  const notice = (before: () => void = () => {}) =>
    first === undefined ? null : (
      <PinnedFailure
        headline={first.headline}
        detail={
          failures.length === 1
            ? first.detail
            : `${failures.length - 1} more ${failures.length === 2 ? "needs" : "need"} fixing too.`
        }
        goTo={{
          name: first.name,
          run: () => {
            before();
            goTo(first.key);
          },
        }}
        testId="assembly-failure"
        goToTestId="assembly-show-failure"
      />
    );

  // --- WHAT THE ROWS ASK FOR -----------------------------------------------

  const edit = (thing: AssemblyRowThing) => {
    if (thing.is === "component") {
      const { actions } = menus.component(thing.instance);
      (actions.editFastener ?? actions.editInPlace ?? actions.open)?.();
    }
    if (thing.is === "inner") {
      const { actions } = menus.inside(thing.part);
      (actions.editInPlace ?? actions.open)?.();
    }
    if (thing.is === "mate" && thing.mate.mate.type === "joint")
      props.jointDialog.openEdit(thing.mate);
    if (thing.is === "pattern") patterns.openEdit(thing.pattern);
    if (thing.is === "mirror") mirrors.openEdit(thing.mirror);
  };
  /** Nothing is lit once it is gone, so a second Delete finds nothing. What
   * was refused is still there, and is lit again. */
  const unlit = (removal: () => Promise<boolean>) => {
    const { picked, pickedIds, pick } = useAssemblyBrowserStore.getState();
    pick(null);
    void removal().then((done) => {
      const now = useAssemblyBrowserStore.getState();
      if (!done && now.picked === null && now.assemblyId === assemblyId)
        now.pick(picked, pickedIds);
    });
  };
  const remove = (thing: AssemblyRowThing) => {
    if (busy) return;
    if (thing.is === "inner") {
      // It is not this assembly's to delete, and nobody asked for the whole
      // sub-assembly to go.
      useAssemblyBrowserStore.getState().askElsewhere("remove");
      return;
    }
    if (thing.is === "copies") {
      unlit(() =>
        props.onBatch(
          thing.instances.map((i) => i.id),
          "remove",
        ),
      );
      return;
    }
    if (thing.is === "mate") {
      unlit(() => props.onRemoveMate(thing.mate));
      return;
    }
    useAssemblyBrowserStore.getState().pick(null);
    if (thing.is === "component")
      menus.component(thing.instance).actions.remove();
    if (thing.is === "pattern") patterns.remove(thing.pattern);
    if (thing.is === "mirror") mirrors.remove(thing.mirror);
  };
  // Delete in the 3D view, as in Fusion: the component or the copies that are
  // lit, or the joint or pattern picked in the tree. Undo brings them back.
  const picked = useAssemblyBrowserStore((state) => state.picked);
  const pickedIds = useAssemblyBrowserStore((state) => state.pickedIds);
  const lit = litThing({
    selectedInstanceId,
    picked,
    pickedIds,
    groups,
    instances,
    mates,
    patterns: graph?.patterns ?? [],
    mirrors: graph?.mirrors ?? [],
    inner,
  });
  useGlobalKeys(
    "delete what is selected in the assembly",
    lit !== null && !props.commandOpen && !busy
      ? (event) => {
          if (event.key !== KEY_DELETE && event.key !== "Backspace") return;
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          event.preventDefault();
          remove(lit);
        }
      : null,
  );
  const { setOpen } = useAssemblyBrowserStore.getState();
  const folding = [
    ...[...groups.parts, ...groups.fasteners]
      .filter((group) => group.instances.length > 1)
      .map((group) => copiesKey(group.key)),
    ...(groups.fasteners.length > 0 ? [FASTENERS_KEY] : []),
  ];
  const menuOf = (thing: AssemblyRowThing, { commands }: LiveCommands) => {
    switch (thing.is) {
      case "fold": {
        const { name, adds } = FOLDS[thing.fold];
        const components = thing.fold === "components";
        return foldMenu({
          name,
          adds,
          commands,
          showAll: components && view.hiddenCount > 0 ? view.showAll : null,
          setAllOpen:
            components && folding.length > 0
              ? (open) => setOpen(folding, open)
              : null,
        });
      }
      case "copies": {
        const there = new Set(names.keys());
        const members = thing.instances.filter((i) => there.has(i.id));
        const ids = members.map((i) => i.id);
        const [one] = members;
        if (one === undefined) return null;
        const alike = members.every(
          (i) => i.ref_document_id === one.ref_document_id,
        );
        const { open } = menus.component(one).actions;
        return copiesMenu({
          name: thing.name,
          count: ids.length,
          visibility: sharedMode(view.visibility, ids),
          grounded: members.every((i) => i.grounded)
            ? "all"
            : members.some((i) => i.grounded)
              ? "some"
              : "none",
          busy,
          select: () => {
            props.onSelect(null);
            const browser = useAssemblyBrowserStore.getState();
            browser.pick(thing.key, ids);
            browser.requestFocus(thing.key);
          },
          ground: (grounded) =>
            void props.onBatch(ids, grounded ? "ground" : "unground"),
          remove: () => unlit(() => props.onBatch(ids, "remove")),
          alone: ids.length === instances.length,
          open:
            alike && open !== undefined
              ? {
                  label:
                    one.ref_document_kind === "assembly"
                      ? "Open assembly"
                      : "Open part",
                  run: open,
                }
              : null,
          toggleVisibility: () => view.toggleSeveral(ids),
          isolate: () => view.isolate(ids),
          setVisibility: (mode) => view.setModeOfSeveral(ids, mode),
        });
      }
      case "pattern": {
        const rows = graph?.patterns ?? [];
        const pattern = rows.find((p) => p.id === thing.pattern.id);
        if (pattern === undefined) return null;
        return repeatMenu({
          label: patternTitle(rows, pattern),
          what: "pattern",
          edit: () => patterns.openEdit(pattern),
          remove: () => patterns.remove(pattern),
          busy,
        });
      }
      case "mirror": {
        const rows = graph?.mirrors ?? [];
        const mirror = rows.find((m) => m.id === thing.mirror.id);
        if (mirror === undefined) return null;
        return repeatMenu({
          label: mirrorTitle(rows, mirror),
          what: "mirror",
          edit: () => mirrors.openEdit(mirror),
          remove: () => mirrors.remove(mirror),
          busy,
        });
      }
      case "inner": {
        const part = inner.at(thing.part.key);
        if (part === null) return null;
        const { visibility, actions } = menus.inside(part);
        return innerMenu(part, visibility, actions);
      }
      // The page has these two; they are the 3D view's as well.
      case "component":
      case "mate":
        return null;
    }
  };
  // An open menu asks again on every render, with what is true by then.
  const latestMenu = useRef(menuOf);
  latestMenu.current = menuOf;
  const { groupRowsRef } = menus;
  useEffect(() => {
    groupRowsRef.current = (key, live) => {
      const part = inner.at(key);
      if (part !== null) return latestMenu.current({ is: "inner", part }, live);
      const shared = sharedThing(groups, key);
      if (shared === null) return null;
      // The ones that are lit: a copy added since is not one of them.
      const { picked, pickedIds } = useAssemblyBrowserStore.getState();
      const instances = shared.instances.filter(
        ({ id }) => picked !== key || pickedIds.includes(id),
      );
      return latestMenu.current({ ...shared, instances }, live);
    };
    return () => {
      groupRowsRef.current = null;
    };
  }, [groupRowsRef, groups, inner]);

  return (
    // A rail of its own: the view is fitted beside a whole column, so it does
    // not depend on how many rows are open.
    <ChromeRailProvider>
      <ChromeRail side="left">
        <FloatingPanel
          side="left"
          title="Browser"
          id="tree"
          asked={asked}
          contentScrollsItself
          header={
            <>
              <AssemblySearch name={name} />
              {notice()}
            </>
          }
          whenCollapsed={(expand) => notice(expand)}
        >
          <AssemblyBrowser
            name={name}
            loaded={graph !== undefined}
            error={props.graphError}
            groups={groups}
            instances={instances}
            mates={mates}
            patterns={graph?.patterns ?? []}
            mirrors={graph?.mirrors ?? []}
            inner={inner}
            innerMissing={props.innerMissing}
            clashingInside={props.clashingInside}
            modeInside={view.modeInside}
            onToggleInside={view.toggleInside}
            componentName={componentName}
            componentOf={componentOf}
            solve={solve}
            patternStates={patterns.states}
            mirrorStates={mirrors.states}
            jointProbes={props.drive.probes}
            jointsFailed={(held?.mates.length ?? 0) > 0}
            freedoms={free}
            outOfDate={outOfDate}
            clashing={props.clashing}
            unverified={props.unverified}
            failedByComponent={held?.parts ?? props.failedByComponent}
            subFaults={held?.subs ?? props.subFaults}
            shortScrews={props.shortScrews}
            visibility={view.visibility}
            selectedInstanceId={props.selectedInstanceId}
            menuKey={menus.menuRowKey}
            commandOpen={props.commandOpen}
            onSelect={props.onSelect}
            onEdit={edit}
            onRemove={remove}
            onRename={(...rename) => void props.onRename(...rename)}
            onToggleView={(ids) =>
              ids.length === 1
                ? view.toggleVisibility(ids[0] as string)
                : view.toggleSeveral(ids)
            }
            onMenu={(key, thing, at) =>
              menus.openRowMenu(
                key,
                thing.is === "component"
                  ? { component: thing.instance.id }
                  : thing.is === "mate"
                    ? { joint: thing.mate.id }
                    : { rows: (live) => latestMenu.current(thing, live) },
                at,
              )
            }
          />
        </FloatingPanel>
      </ChromeRail>
    </ChromeRailProvider>
  );
}

function AssemblySearch({ name }: { name: string }) {
  const query = useAssemblyBrowserStore((state) => state.query);
  const filter = useAssemblyBrowserStore((state) => state.filter);
  const setQuery = useAssemblyBrowserStore((state) => state.setQuery);
  const setFilter = useAssemblyBrowserStore((state) => state.setFilter);
  const clearSearch = useAssemblyBrowserStore((state) => state.clearSearch);
  return (
    <BrowserSearch
      name={name}
      query={query}
      onQuery={setQuery}
      filters={ASSEMBLY_FILTERS}
      filter={filter}
      showing={filter === "all" ? null : ASSEMBLY_FILTERS[filter]}
      onFilter={setFilter}
      onShowAll={clearSearch}
    />
  );
}
