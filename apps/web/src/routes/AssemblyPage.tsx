import { DrawingSheetIcon, ToolButton, ToolGroup } from "@loft/design";
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  createInstance,
  createMate,
  evaluateCommittedAssembly,
  exportAssembly,
  fetchAssemblyGraph,
  type InstanceResponse,
  type Mate,
  redoAssembly,
  StaleAssemblyVersionError,
  undoAssembly,
} from "../api/assemblies";
import type { ExportFormat } from "../api/exportPart";
import { fetchAssemblyBom } from "../api/bom";
import type { FeatureTreeResponse } from "../api/parts";
import { addToGraph, componentRows, mateRows } from "../assembly/saveGraphEdit";
import { type Basis, holdsSent } from "../lib/saveOver";
import { useGraphVerbs } from "../assembly/useGraphVerbs";
import { OutputDock } from "../components/OutputDrawer";
import { AddInstancePanel } from "../components/AddInstancePanel";
import { AssemblyCommandBand } from "../components/AssemblyCommandBand";
import {
  AssemblyInspectorPanel,
  inspectorPanelProps,
  type InspectorView,
} from "../components/AssemblyInspectorPanel";
import { AssemblyBrowserRail } from "../assembly/AssemblyBrowserRail";
import { useGlobalKeys } from "../lib/modalGate";
import { ComponentCard } from "../components/inspector/ComponentCard";
import { ElsewhereNotice } from "../components/ElsewhereNotice";
import { InnerCard } from "../components/inspector/InnerCard";
import { CopiesCard } from "../components/inspector/CopiesCard";
import {
  pickedCopies,
  useAssemblyBrowserStore,
} from "../features/assemblyBrowserStore";
import {
  HistoryErrorAlert,
  historyResyncNotice,
  type HistoryStepError,
} from "../components/HistoryErrorAlert";
import { DocumentUnitProvider } from "../units/documentUnit";
import { JointHud } from "../components/JointHud";
import { MateHud } from "../components/MateHud";
import { MoveInstancePanel } from "../components/MoveInstancePanel";
import { TopToolbar } from "../components/TopToolbar";
import {
  buildEvaluateAssemblyRequest,
  uniquePartDocumentIds,
} from "../assembly/evaluateRequest";
import { clashInstanceIds } from "../assembly/clash";
import { buildMate, mateInstanceIds, mateToolLabel } from "../assembly/mates";
import { isParametricMate, useMateAuthoringStore } from "../assembly/mateStore";
import { useShortScrews } from "../assembly/fastenerReach";
import { useAssemblyKeys } from "../assembly/useAssemblyKeys";
import { useAssemblyMeshes } from "../assembly/useAssemblyMeshes";
import { useFastenerPickStore } from "../assembly/fastenerStore";
import { usePatternPickStore } from "../assembly/patternStore";
import {
  failedDocumentIds,
  failedParts,
  failuresByComponent,
  incompleteParts,
} from "../assembly/partFailures";
import { usePickOverlays } from "../assembly/pickOverlays";
import { placementToScene } from "../assembly/placement";
import {
  buildSceneInstances,
  componentPose,
  withoutPattern,
} from "../assembly/sceneInstances";
import { componentClashIds, componentName } from "../assembly/subAssemblies";
import { subFaultNotes } from "../assembly/subFaults";
import { usePublishAssemblyModel } from "../assembly/usePublishAssemblyModel";
import {
  useInnerParts,
  useNestedSolve,
  useSubAssemblies,
} from "../assembly/useSubAssemblies";
import { usePartColours } from "../assembly/usePartColours";
import { usePartLooks } from "../assembly/usePartLooks";
import {
  useJointDialog,
  useReleaseJointHold,
} from "../assembly/useJointDialog";
import * as jointDrive from "../assembly/useJointDrive";
import { useJointHandles } from "../assembly/useJointHandles";
import { PlacementPreviewLayer } from "../viewport/PlacementPreviewLayer";
import { JointDragLayer } from "../viewport/JointDragLayer";
import {
  useMoveSession,
  useReleaseWhenSolved,
} from "../assembly/useMoveSession";
import { copyBlocker, useCopyComponent } from "../assembly/useCopyComponent";
import { useAssemblyUnit } from "../assembly/useAssemblyUnit";
import { useOpenDrawing } from "../assembly/useOpenDrawing";
import { useFasteners } from "../assembly/useFasteners";
import { useInterference } from "../assembly/useInterference";
import { useMirrors } from "../assembly/useMirrors";
import { usePatterns } from "../assembly/usePatterns";
import { useOneCommand } from "../assembly/assemblyCommands";
import {
  type DrawnPoses,
  NO_DRAWN_POSES,
  posesPending,
  recordDrawnPose,
} from "../assembly/posePublication";
import {
  assemblyExportBlockedReason,
  assemblyExporter,
  assemblyExportGate,
  solveFacts,
} from "../features/assemblyExport";
import { deriveAssemblySolve } from "../features/assemblySolve";
import { fetchAssemblyPartDocs } from "../features/assemblyPartDocs";
import { FloatingPanel } from "../components/FloatingPanel";
import { executeHistoryStep, signedInUserId } from "../lib/historyStep";
import { isTypingTarget } from "../lib/isTypingTarget";
import { type HistoryStep, undoRedoStep } from "../lib/undoRedoShortcut";
import { useReducedMotion } from "../lib/useReducedMotion";
import { useLastCommandStore } from "../shortcuts/lastCommand";
import { moveBlocker } from "../assembly/assemblyMenus";
import { useAssemblyPageMenus } from "../assembly/useAssemblyPageMenus";
import { InContextIssues } from "../assembly/InContextIssues";
import { PickGeometryStatus } from "../components/PickGeometryStatus";
import { AssemblyHeader } from "./assembly/AssemblyHeader";
import { assemblyRoute } from "../router";
import { AssemblyMenuProbe } from "../viewport/AssemblyMenuProbe";
import { ComponentHover } from "../viewport/ComponentHover";
import {
  assemblyBounds,
  AssemblyScene,
  type SceneInstance,
} from "../viewport/AssemblyScene";
import { useInstanceVisibility } from "../viewport/useInstanceVisibility";
import { useInstanceGeometries } from "../viewport/useInstanceGeometries";
import { MoveTriad } from "../viewport/MoveTriad";
import { Viewport } from "../viewport/Viewport";
import { VisibilityStamp } from "../components/VisibilityStamp";

const IDENTITY_QUAT = { w: 1, x: 0, y: 0, z: 0 };

/**
 * The assembly workspace — the sibling of the part editor. The tree (left) is a
 * quiet title block of components + mates; the viewport (hero) draws every
 * instance's shared mesh at its solved pose; the inspector (right) is the solve
 * title block. A new part seeds APART from the others so that authoring a mate
 * and re-solving snaps them together in view — the signature moment.
 */
const NO_PART_TREES = new Map<string, FeatureTreeResponse>();

export function AssemblyPage() {
  const { assemblyId } = assemblyRoute.useParams();
  const queryClient = useQueryClient();
  const reducedMotion = useReducedMotion();

  const graphQuery = useQuery({
    queryKey: ["assembly", assemblyId],
    queryFn: () => fetchAssemblyGraph(assemblyId),
  });
  const graph = graphQuery.data;
  const docVersion = graph?.doc_version ?? 0;
  const lengthUnit = graph?.assembly.length_unit ?? "mm";
  const instances = useMemo(() => graph?.instances ?? [], [graph]);
  const mates = useMemo(() => graph?.mates ?? [], [graph]);

  // The bill of materials — the flat, direct-instance read model (one line per
  // referenced document, quantity = shared count). Keyed on doc_version so it
  // refetches when instances are added/removed (which is what changes the
  // aggregate); switching the right panel to PARTS never refetches.
  const bomQuery = useQuery({
    queryKey: ["assembly-bom", assemblyId, docVersion],
    enabled: graph !== undefined,
    queryFn: () => fetchAssemblyBom(assemblyId),
  });
  const partNames = useMemo(
    () =>
      bomQuery.data === undefined
        ? undefined
        : new Map(
            bomQuery.data.lines.flatMap((line) =>
              line.name === null
                ? []
                : [[line.ref_document_id, line.name] as const],
            ),
          ),
    [bomQuery.data],
  );
  const [inspectorView, setInspectorView] = useState<InspectorView>("solve");
  const [inspectorAsked, setInspectorAsked] = useState(0);
  /** Show one of its views, unfolded, and in front of the Output drawer. */
  const askInspector = useCallback((view: InspectorView) => {
    setInspectorView(view);
    setInspectorAsked((times) => times + 1);
  }, []);

  const partDocIds = useMemo(
    () => (graph ? uniquePartDocumentIds(graph) : []),
    [graph],
  );
  const partDocKey = partDocIds.join("|");

  // Each unique referenced part, fetched once (instances sharing a part share
  // it): its feature TREE — the intent geometry evaluates — and its MATERIAL
  // assignment, which is what lets the roll-up report a mass at all. The part
  // ROW also carries `tree_version`, which stamps the evaluate key below: a
  // material (or any other) edit to a referenced part does NOT bump the
  // assembly's `doc_version`, so without that stamp the cached evaluation
  // outlived the change it was built from.
  const partDocsQuery = useQuery({
    queryKey: ["assembly-part-docs", assemblyId, docVersion, partDocKey],
    enabled: partDocIds.length > 0,
    queryFn: () => fetchAssemblyPartDocs(partDocIds),
    staleTime: 30_000,
  });
  // An assembly of sub-assemblies only has no part rows to wait for.
  const partTrees =
    partDocIds.length === 0 ? NO_PART_TREES : partDocsQuery.data?.trees;
  const partMaterials = partDocsQuery.data?.materials;
  const partStamp = partDocsQuery.data?.stamp ?? "";
  const subs = useSubAssemblies(assemblyId, graph);

  // Evaluate: one shared mesh per unique part + a solved pose per instance.
  const evalQuery = useQuery({
    queryKey: ["assembly-eval", assemblyId, docVersion, partStamp, subs.stamp],
    enabled:
      graph !== undefined &&
      instances.length > 0 &&
      partTrees !== undefined &&
      subs.ready,
    queryFn: () =>
      evaluateCommittedAssembly(
        buildEvaluateAssemblyRequest(
          graph as NonNullable<typeof graph>,
          partTrees as Map<string, FeatureTreeResponse>,
          partMaterials,
          subs.requests,
        ),
      ),
    staleTime: Infinity,
    // Keep the prior evaluation visible while a doc_version bump refetches, so
    // solved geometry never blinks to null mid-refetch. Without this, every
    // mate/grounded/instance mutation empties evaluation → sceneFitKey collapses
    // to "" and back → CameraRig re-fits and teleports the camera away from the
    // view the user orbited to in order to author the mate.
    placeholderData: keepPreviousData,
  });
  const evaluation = evalQuery.data;

  // The evaluate request — the shared input to evaluate, export, and the
  // interference check (all three solve the identical world). Null until the
  // graph and every referenced part's tree have loaded.
  const evaluateRequest = useMemo(
    () =>
      graph !== undefined && partTrees !== undefined && subs.ready
        ? buildEvaluateAssemblyRequest(
            graph,
            partTrees,
            partMaterials,
            subs.requests,
          )
        : null,
    [graph, partTrees, partMaterials, subs.ready, subs.requests],
  );
  const { nested, subPoses } = useNestedSolve(evaluation, evaluateRequest);
  const { inner, missing: innerMissing } = useInnerParts(
    assemblyId,
    evaluateRequest,
    evaluation,
    subs.error,
  );
  const colourInputs = {
    assemblyId,
    colours: partDocsQuery.data?.colours,
    trees: partTrees,
    nested,
  };
  const partColours = usePartColours(colourInputs);
  const partLooks = usePartLooks(colourInputs);

  // Export the WHOLE solved assembly as one STEP/STL file. Bound to the shared
  // Output drawer (the same one the part page uses). Disabled until a
  // request exists and at least one instance produced a body.
  //
  // The assembly's NAME rides the export request (audit N4): it becomes the
  // STEP's root PRODUCT and the download filename, so two assemblies exported
  // in a row land as two named files instead of overwriting each other.
  const exporter = useCallback(
    (format: ExportFormat) => {
      if (evaluateRequest === null) {
        return Promise.reject(new Error("The assembly is still loading."));
      }
      return exportAssembly(
        evaluateRequest,
        format,
        graph?.assembly.name ?? null,
      );
    },
    [evaluateRequest, graph],
  );
  const hasExportableBody = (evaluation?.instances ?? []).some(
    (instance) => instance.part_mesh_glb_id !== null,
  );
  const exportDisabledReason =
    evaluateRequest === null
      ? "No assembly"
      : hasExportableBody
        ? undefined
        : "No body";

  const meshes = useAssemblyMeshes(assemblyId, evaluation);
  const { byMeshId } = useInstanceGeometries(meshes);

  // ---------------------------------------------------------------------
  // Per-instance VIEW state (UI-W2 — `ui-wave-tool-grade.md` Surface 2). Which
  // components are drawn, and how solidly. Client-only and unversioned by
  // design: hiding a part must not change what the solver solves, what the
  // interference check measures, or what an export contains. The scene reads it
  // (`SceneInstance.visibility`), the tree writes it, and the ISOLATED stamp
  // derives its claim from it.
  // ---------------------------------------------------------------------
  const { visibility, hiddenCount, isolatedName, ...viewVerbs } =
    useInstanceVisibility(instances, inner);
  const { toggleVisibility, toggleSeveral, isolate, showAll } = viewVerbs;

  const [actionError, setActionError] = useState<string | null>(null);

  const refreshGraph = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ["assembly", assemblyId] }),
    [queryClient, assemblyId],
  );

  // Move (Fusion's Move): a session previews a pose in place of the solve and
  // commits it as ONE PATCH (`useMoveSession`). Copy (`useCopyComponent`) is
  // one POST, then Move opens on the copy, as Fusion's paste does.
  const move = useMoveSession({
    assemblyId,
    docVersion,
    instances,
    refreshGraph,
    onError: setActionError,
  });
  const { copying, copy } = useCopyComponent({
    assemblyId,
    docVersion,
    instances,
    refreshGraph,
    onError: setActionError,
  });
  const moveOverride = move.overrideFor;

  // The scene instances: graph identity + solved pose + shared geometry.
  const solvedById = useMemo(
    () => new Map((evaluation?.instances ?? []).map((i) => [i.instance_id, i])),
    [evaluation],
  );
  // Joints: the dialog (server-solved preview, one write on OK) and dragging
  // a jointed part along its free axis (local preview, one PATCH on release).
  const jointDialog = useJointDialog({
    assemblyId,
    docVersion,
    unit: lengthUnit,
    mates,
    evaluateRequest,
    refreshGraph,
  });
  // ---------------------------------------------------------------------
  // Interference (clash) check — the solve on screen (a pending joint's
  // preview included), scanned for overlapping instance pairs. Held on the
  // workspace so the result also drives the tree badge + viewport highlight,
  // not just the CLASH panel.
  // ---------------------------------------------------------------------
  const {
    result: clashResult,
    busy: clashBusy,
    error: clashError,
    run: runInterference,
  } = useInterference(
    jointDialog.shown?.request ?? evaluateRequest,
    `${docVersion}|${jointDialog.shown?.key ?? ""}`,
    askInspector,
  );

  // The instances the last check flagged, split by how much the kernel actually
  // knows (`assembly/clash`): a MEASURED clash badges red, a pair whose exact
  // boolean failed badges a quiet dashed UNVERIFIED instead — no surface may
  // claim a measurement the kernel never took. ALL THREE surfaces get the split
  // — schedule, tree AND viewport: the viewport's job is still "look here", but
  // it says so with an edge-light, keeping red for
  // facts. Handing the scene the UNION (`flagged`) painted an unmeasured pair
  // in the alarm colour and told screen readers "interfering" (UI-REVIEW
  // 2026-07-30 P1).
  const clashIds = useMemo(
    () => clashInstanceIds(clashResult?.clashes ?? []),
    [clashResult],
  );
  const treeClashIds = useMemo(
    () => componentClashIds(clashIds, nested),
    [clashIds, nested],
  );

  const drive = jointDrive.useJointDrive({
    assemblyId,
    docVersion,
    mates,
    instances,
    solvedById,
    evaluation,
    refreshGraph,
    onError: setActionError,
  });
  const driveOverride = drive.overrideFor;
  const jointPreview = jointDialog.previewFor;
  const sceneInstances = useMemo<SceneInstance[]>(
    () =>
      buildSceneInstances({
        instances,
        evaluation,
        nested,
        subPoses,
        componentOverride: (id) => moveOverride(id) ?? driveOverride(id),
        preview: jointPreview,
        byMeshId,
        visibility,
        colours: partColours,
        looks: partLooks,
      }),
    [
      instances,
      evaluation,
      nested,
      subPoses,
      byMeshId,
      visibility,
      partColours,
      partLooks,
      moveOverride,
      driveOverride,
      jointPreview,
    ],
  );

  // The pose each name tag has actually DRAWN (MATE-OBS-3,
  // `assembly/posePublication`). The viewport commits a beat after this page,
  // so until it acknowledges the poses rendered here the solve is still being
  // published, and no readout may claim it.
  const [drawnPoses, setDrawnPoses] = useState<DrawnPoses>(NO_DRAWN_POSES);
  const onPoseDrawn = useCallback(
    (instanceId: string, key: string | null) =>
      setDrawnPoses((drawn) => recordDrawnPose(drawn, instanceId, key)),
    [],
  );
  const drawing = posesPending(sceneInstances, drawnPoses);

  // ---------------------------------------------------------------------
  // Selection + mate authoring session.
  // ---------------------------------------------------------------------
  const [selectedInstanceId, setSelectedInstanceId] = useState<string | null>(
    null,
  );
  // Picked in the tree: a joint, or all the copies of a part.
  const picked = useAssemblyBrowserStore((s) => s.picked);
  const pickedIds = useAssemblyBrowserStore((s) => s.pickedIds);
  const copies = useAssemblyBrowserStore(pickedCopies);
  const pick = useAssemblyBrowserStore((s) => s.pick);
  const pickedPart = selectedInstanceId === null ? inner.at(picked) : null;
  const litInView = pickedPart ? inner.drawn(pickedPart.path) : pickedIds;
  const selectInstance = useCallback((id: string) => {
    setSelectedInstanceId((current) => (current === id ? null : id));
  }, []);
  const tool = useMateAuthoringStore((s) => s.tool);
  const picks = useMateAuthoringStore((s) => s.picks);
  const mateValue = useMateAuthoringStore((s) => s.value);
  const toggleTool = useMateAuthoringStore((s) => s.toggleTool);
  const resetPicks = useMateAuthoringStore((s) => s.resetPicks);
  const setTool = useMateAuthoringStore((s) => s.setTool);

  const patternPicking = usePatternPickStore((s) => s.picking !== null);
  // Leaving the workspace disarms the mate session.
  useEffect(() => () => useMateAuthoringStore.getState().clear(), []);

  // Part overlays (faces/edges) — fetched once per unique part while a
  // face/axis mate tool is armed; mapped to each instance sharing that part.
  // Every mate but lock picks part geometry (faces for coincident / distance /
  // angle, axes for concentric), so all of them want the overlay fetched.
  const fastening = useFastenerPickStore((s) => s.active || s.editing !== null);
  const overlayActive =
    (tool !== null && tool !== "lock") || patternPicking || fastening;
  // Each part's overlay settles on its own: a part that failed to build has
  // none, and every other part stays pickable (BIKE2-FAILED-PART-KILLS-PICKS).
  const pickOverlays = usePickOverlays({
    active: overlayActive,
    assemblyId,
    docVersion,
    partStamp,
    solved: !evalQuery.isPlaceholderData,
    partTrees,
    instances,
    nested,
    nestedStamp: subs.stamp,
  });
  const overlaysByInstance = pickOverlays.byInstance;

  // ---------------------------------------------------------------------
  // Mutations — each reads the freshest doc_version and invalidates the graph
  // (its new version cascades to part-trees + evaluate + meshes).
  // ---------------------------------------------------------------------
  const {
    busy,
    toggleGrounded,
    removeInstance,
    removeMate,
    renameInstance,
    batch,
  } = useGraphVerbs({
    assemblyId,
    graph,
    refreshGraph,
    onError: setActionError,
  });

  // Draft this assembly (§7) on a new sheet (`useOpenDrawing`).
  const { drawingBusy, openDrawing } = useOpenDrawing(
    assemblyId,
    graph?.assembly.name,
    setActionError,
  );

  const unit = useAssemblyUnit(
    assemblyId,
    lengthUnit,
    docVersion,
    refreshGraph,
  );

  // Add part: seed the Nth instance APART along +X so a later mate visibly
  // snaps it in; auto-ground the very first instance (the assembly anchor).
  const [addOpen, setAddOpen] = useState(false);
  const toggleAdd = useCallback(() => setAddOpen((open) => !open), []);
  const [addingPartId, setAddingPartId] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);
  // Sent and perhaps not answered: a second press must not add it twice.
  const lastPart = useRef<Basis<unknown> | null>(null);
  const lastMate = useRef<Basis<unknown> | null>(null);

  const handleAddPart = useCallback(
    (
      part: { id: string; name: string },
      kind: "part" | "assembly" = "part",
    ) => {
      const index = instances.length;
      setAddingPartId(part.id);
      setAddError(null);
      void (async () => {
        try {
          const body = {
            name: `${part.name} <${index + 1}>`,
            ref_document_id: part.id,
            ref_document_kind: kind,
            grounded: index === 0,
            placement: {
              position: { x: index * 80, y: 0, z: 0 },
              orientation: IDENTITY_QUAT,
            },
          };
          await addToGraph<InstanceResponse, unknown>(
            assemblyId,
            lastPart,
            {
              rows: componentRows,
              body,
              is: (row) =>
                row.name === body.name &&
                row.ref_document_id === part.id &&
                holdsSent(body.placement, row.placement),
            },
            { doc_version: docVersion, instances },
            (expected_version) =>
              createInstance(assemblyId, { ...body, expected_version }),
            () => null,
          );
          await refreshGraph();
        } catch (error) {
          void refreshGraph();
          setAddError(
            error instanceof Error
              ? error.message
              : "The part could not be added.",
          );
        } finally {
          setAddingPartId(null);
        }
      })();
    },
    [assemblyId, instances, docVersion, refreshGraph],
  );

  const handleDeleteInstance = useCallback(
    (instance: InstanceResponse) => {
      const was = selectedInstanceId === instance.id;
      if (was) setSelectedInstanceId(null);
      return removeInstance(instance).then((done) => {
        // Refused: it is still there, and still what is selected.
        if (!done && was && useAssemblyBrowserStore.getState().picked === null)
          setSelectedInstanceId((now) => now ?? instance.id);
      });
    },
    [removeInstance, selectedInstanceId],
  );

  // POST a built mate, re-solve (the snap), keep the tool armed to chain
  // another. A nonce guards a double-fire (React strict mode / re-render).
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const submitNonce = useRef(0);
  const submitMate = useCallback(
    (mate: Mate) => {
      if (submitting) return;
      const nonce = submitNonce.current + 1;
      submitNonce.current = nonce;
      setSubmitting(true);
      setSubmitError(null);
      void (async () => {
        try {
          await addToGraph<Mate, unknown>(
            assemblyId,
            lastMate,
            {
              rows: mateRows,
              body: mate,
              is: (row) => holdsSent(mate, row, row),
            },
            { doc_version: docVersion, mates },
            (expected_version) =>
              createMate(assemblyId, { expected_version, mate }),
            () => null,
          );
          resetPicks();
          await refreshGraph();
        } catch (error) {
          void refreshGraph();
          setSubmitError(
            error instanceof Error
              ? error.message
              : "The mate could not be added.",
          );
          resetPicks();
        } finally {
          if (submitNonce.current === nonce) setSubmitting(false);
        }
      })();
    },
    [submitting, assemblyId, docVersion, mates, resetPicks, refreshGraph],
  );

  // Complete-pair watcher for the value-free mates (coincident / concentric /
  // lock): a complete pair auto-commits. Parametric mates (distance / angle)
  // hold at a complete pair for the value edit and commit explicitly below.
  useEffect(() => {
    if (tool === null || isParametricMate(tool)) return;
    if (picks.length !== 2 || submitting) return;
    const mate = buildMate(tool, picks);
    if (mate === null) return;
    submitMate(mate);
  }, [tool, picks, submitting, submitMate]);

  // Explicit commit for a parametric mate: build with the edited value.
  const commitMate = useCallback(() => {
    if (tool === null || !isParametricMate(tool)) return;
    const mate = buildMate(tool, picks, mateValue);
    if (mate === null) return;
    submitMate(mate);
  }, [tool, picks, mateValue, submitMate]);

  // ---------------------------------------------------------------------
  // Undo/redo (docs/design/undo-redo.md §UR3). History is SERVER-side snapshot
  // state: the graph GET's can_undo/can_redo gate the controls, and a step is
  // a document edit under the same doc_version OCC as every other write. A
  // restored graph re-renders through the SAME refreshGraph invalidation every
  // mutation uses (new doc_version cascades to part-trees → evaluate → meshes,
  // so the solved placements re-render) — never a second pipeline.
  // ---------------------------------------------------------------------
  // Component patterns (ASM-A3) and mirrors (ASM-MIRROR-COMPONENT): dialogs,
  // tree sections, band buttons.
  const copyTools = {
    assemblyId,
    docVersion,
    instances,
    evaluation,
    stale: evalQuery.isFetching || evalQuery.isPlaceholderData,
    selectedInstanceId,
    nameOf: (id: string) => componentName(instances, nested, id) ?? "a part",
    refreshGraph,
    onError: setActionError,
    busy,
  };
  const patterns = usePatterns({
    ...copyTools,
    patterns: graph?.patterns ?? [],
    mates,
    evaluateRequest,
    worldKey: `${docVersion}|${partStamp}|${subs.stamp}`,
    byMeshId,
  });
  const { replacedPatternId } = patterns;
  const mirrors = useMirrors({ ...copyTools, mirrors: graph?.mirrors ?? [] });
  // Insert fastener (FASTENER-LIBRARY) and change one in place.
  const cancelMove = move.cancel;
  const fasteners = useFasteners({
    assemblyId,
    docVersion,
    instances,
    mates,
    sceneInstances,
    overlays: pickOverlays,
    partTrees,
    nested,
    evaluateRequest,
    nameOf: copyTools.nameOf,
    refreshGraph,
  });
  const drawnInstances = fasteners.withoutReplaced(
    withoutPattern(sceneInstances, replacedPatternId),
  );
  const canUndo = graph?.can_undo ?? false;
  const canRedo = graph?.can_redo ?? false;
  /** Any graph mutation in flight — history must never race its version. */
  const mutationInFlight =
    busy ||
    patterns.writing ||
    mirrors.writing ||
    fasteners.writing ||
    copying ||
    submitting ||
    unit.busy ||
    addingPartId !== null ||
    move.committing ||
    jointDialog.submitting ||
    drive.committing;
  /** Which step is in flight (drives the honest hold caption), or null. */
  const [historyStep, setHistoryStep] = useState<HistoryStep | null>(null);
  const historyInFlight = useRef(false);
  /** A non-stale undo/redo failure, surfaced in the viewport HUD. */
  const [historyError, setHistoryError] = useState<HistoryStepError | null>(
    null,
  );

  const runHistoryStep = useCallback(
    (step: HistoryStep) => {
      // One graph rewrite at a time: repeats (held chord / double click) AND
      // any in-flight mutation are ignored until the write settles.
      if (historyInFlight.current || mutationInFlight || graph === undefined) {
        return;
      }
      historyInFlight.current = true;
      setHistoryStep(step);
      setHistoryError(null);
      void (async () => {
        try {
          const outcome = await executeHistoryStep(step, {
            // Mirror every other assembly mutation: echo the cached graph's
            // token as the expected version.
            version: () => docVersion,
            run: (s, expected) =>
              s === "undo"
                ? undoAssembly(assemblyId, expected)
                : redoAssembly(assemblyId, expected),
            versionOf: (g) => g.doc_version,
            // Boundary no-op (clean 200): adopt the echoed graph (fresh
            // can_undo/can_redo) — doc_version is unchanged, so no downstream
            // query refetches and no re-solve fires.
            adoptNoOp: (g) =>
              queryClient.setQueryData(["assembly", assemblyId], g),
            onRestored: async () => {
              // A REAL restore: the graph changed under the session — drop
              // the mate-authoring picks/pending value and the selection (the
              // assembly analog of the part page's measure-disarm hygiene,
              // only after the version-changed discriminator confirms it),
              // then resync through the shared invalidation path.
              useMateAuthoringStore.getState().clear();
              setSelectedInstanceId(null);
              await refreshGraph();
            },
            isStale: (error) => error instanceof StaleAssemblyVersionError,
            // Someone else moved the graph: the design doc's soft reload —
            // resync quietly; the user re-issues against what they now see.
            resync: () => refreshGraph(),
            // A step that resolves after a sign-in as someone else is dropped,
            // never adopted into the cache that was cleared for them
            // (UNDO-REDO-USER-SWITCH-RACE-1).
            owner: signedInUserId,
          });
          if (outcome.kind === "failed") {
            setHistoryError({ step, message: outcome.message });
          } else if (outcome.kind === "stale") {
            // The step never ran — the graph moved in another window. Same
            // reasoning as the part page: a quiet resync that changes what is
            // on screen must say it did, or the user cannot tell their key
            // from somebody else's edit.
            setHistoryError(historyResyncNotice(step, "assembly"));
          }
        } finally {
          historyInFlight.current = false;
          setHistoryStep(null);
        }
      })();
    },
    [
      mutationInFlight,
      graph,
      docVersion,
      assemblyId,
      queryClient,
      refreshGraph,
    ],
  );

  const triggerUndo = useCallback(() => {
    if (canUndo) runHistoryStep("undo");
  }, [canUndo, runHistoryStep]);
  const triggerRedo = useCallback(() => {
    if (canRedo) runHistoryStep("redo");
  }, [canRedo, runHistoryStep]);

  // Move is offered for the selected component; a grounded one says why not.

  const startSession = move.start;
  const cancelJoint = jointDialog.cancel;
  const { targetFor: driveTargetFor, arm: armDrive } = drive;
  const noteLast = useLastCommandStore((s) => s.note);
  const startMove = useCallback(
    (instance: InstanceResponse) => {
      if (instance.grounded) return;
      noteLast("assembly", "move");
      setTool(null);
      cancelJoint();
      setSelectedInstanceId(instance.id);
      // A jointed part moves only along its joint: Move puts up the joint's
      // handle instead of the free triad.
      if (driveTargetFor(instance.id) !== null) armDrive(instance.id);
      else startSession(instance.id);
    },
    [setTool, cancelJoint, startSession, driveTargetFor, armDrive, noteLast],
  );
  const movingId = move.session?.instanceId ?? null;
  // The joint the selected (or Move-armed) part can be dragged along.
  const handles = useJointHandles({
    drive,
    idle: tool === null && !jointDialog.open && movingId === null,
    selectedInstanceId,
    selectInstance,
    select: setSelectedInstanceId,
  });
  const driveTarget = handles.target;
  const movingInstance = instances.find((i) => i.id === movingId) ?? null;
  const selectedInstance =
    instances.find((i) => i.id === selectedInstanceId) ?? null;
  // What the drop is compared with — the pose the part had before the drag.
  const movingBase =
    movingInstance === null
      ? null
      : componentPose(movingInstance, evaluation, subPoses);
  const movingTransform =
    movingInstance === null || movingBase === null
      ? null
      : placementToScene(moveOverride(movingInstance.id) ?? movingBase);
  const movingMated =
    movingId !== null &&
    mates.some((m) => mateInstanceIds(m.mate).includes(movingId));
  // Copy the component, then select the copy and open Move on it.
  const copyWriting = mutationInFlight || historyStep !== null;
  const copyComponent = useCallback(
    (instance: InstanceResponse) => {
      if (copyWriting) return;
      setTool(null);
      setAddOpen(false);
      cancelMove();
      void copy(instance.id).then((created) => {
        if (created) startMove(created);
        noteLast("assembly", "copy");
      });
    },
    [copyWriting, setTool, cancelMove, copy, startMove, noteLast],
  );
  // A session ends when its part is grounded or removed.
  useEffect(() => {
    if (movingId === null) return;
    if (movingInstance === null || movingInstance.grounded) {
      cancelMove();
    }
  }, [movingId, movingInstance, cancelMove]);

  // One command at a time; Enter and Esc act on it (`assembly/assemblyCommands`).
  const moveOk = useRef<(() => void) | null>(null);
  const command = useOneCommand([
    {
      name: "mate",
      open: tool !== null || jointDialog.open,
      cancel: () => {
        jointDialog.cancel();
        setTool(null);
      },
      ...(jointDialog.open
        ? { ok: jointDialog.submit }
        : tool !== null && isParametricMate(tool) && picks.length === 2
          ? { ok: commitMate }
          : {}),
    },
    {
      name: "move",
      open: movingId !== null || drive.armed !== null,
      cancel: () => {
        cancelMove();
        armDrive(null);
      },
      ok: () => (movingId === null ? armDrive(null) : moveOk.current?.()),
    },
    { name: "add", open: addOpen, cancel: () => setAddOpen(false) },
    patterns.command,
    mirrors.command,
    ...fasteners.commands,
  ]);

  // Escape at rest selects nothing again, as it does in a part.
  useGlobalKeys(
    "clear the selection",
    command === null && (selectedInstanceId !== null || picked !== null)
      ? (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          setSelectedInstanceId(null);
          pick(null);
        }
      : null,
  );

  const canMate = instances.length >= 2;
  const canCheckInterference = evaluateRequest !== null && canMate;

  // One predicate owns "who holds Ctrl+Z right now": an armed mate tool or the
  // open part picker. Both the keyboard effect below and the band's disabled
  // reason read THIS value, so the keys and the buttons can never disagree (a
  // third owning state added to one and not the other was the drift risk).
  const historyLockReason: string | null =
    movingId !== null || drive.dragging
      ? "Finish the move first"
      : jointDialog.open || tool === "joint"
        ? "Finish the joint first"
        : tool !== null
          ? `Finish the ${mateToolLabel(tool)} mate first`
          : addOpen
            ? "Close the part picker first"
            : command !== null && command.name !== "move"
              ? `Finish the ${command.name} first`
              : null;

  // Undo/redo keyboard grammar: Ctrl/⌘+Z, Ctrl/⌘+Shift+Z, Ctrl+Y — assembly
  // idle only. An armed mate tool owns the session (a mid-pick Ctrl+Z must
  // never yank the graph out from under the picks) and the open part picker
  // owns the keys the same way, matching the band's History lock. A focused
  // text field (the mate value input, the picker's filter) keeps its NATIVE
  // undo — the typing-target guard is resolved inside the pure grammar helper.
  useEffect(() => {
    if (historyLockReason !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const step = undoRedoStep(event, isTypingTarget(event.target));
      if (step === null) return;
      // The chord is ours in the workspace even at a history bound — swallow
      // it so the browser never runs its own undo behind the tool.
      event.preventDefault();
      if (step === "undo") triggerUndo();
      else triggerRedo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [historyLockReason, triggerUndo, triggerRedo]);

  const onInstance =
    (act: (instance: InstanceResponse) => unknown) => (id: string) => {
      const instance = instances.find((i) => i.id === id);
      if (instance !== undefined) void act(instance);
    };
  const menus = useAssemblyPageMenus({
    assemblyId,
    instances,
    mates,
    selectedInstanceId,
    setSelected: setSelectedInstanceId,
    command,
    moving: movingInstance,
    writing: copyWriting,
    view: { visibility, hiddenCount, ...viewVerbs },
    inner,
    jointDialog,
    drive,
    fasteners,
    patterns,
    mirrors,
    dropPress: () => handles.cancelRef.current?.(),
    startMove,
    copyComponent,
    rename: ({ id, name }) =>
      useAssemblyBrowserStore.getState().rename({ id, was: name }),
    toggleGrounded,
    remove: handleDeleteInstance,
    removeMate,
    partsList: () => askInspector("bom"),
    adding: addOpen,
    checking: clashBusy,
  });
  useAssemblyKeys({
    canMate,
    canCheckInterference,
    runInterference,
    toggleTool,
    selectedInstanceId,
    copies,
    hiddenCount,
    inside: pickedPart === null ? null : menus.inside(pickedPart).actions,
    isolate,
    showAll,
    toggleVisibility,
    toggleSeveral,
    selectedInstance,
    startMove,
    jointDialogOpen: jointDialog.open,
    copyComponent,
    toggleAdd,
  });

  // ---------------------------------------------------------------------
  // WHAT MAY BE CLAIMED ABOUT THE SOLVE ON SCREEN (`features/assemblySolve`).
  //
  // `keepPreviousData` above is deliberate and stays — it is what stops the
  // camera teleporting mid-refetch. What was missing is that nothing said the
  // retained solve WAS retained: the status cell read `Under constrained` off
  // the pre-mate evaluation, the DOF cell read its 6, and the 3D view drew its
  // poses, all with the confidence of a settled answer. A kernel investigation
  // measured the gap end to end and found the API, documents and geometry all
  // correct — the observer was the defect.
  //
  // Both facts the workspace knows before its caches do are inputs:
  //
  //   writing  a graph write is in flight. TRUE FROM THE CLICK — every mutation
  //            here holds its flag across `await fn(); await refreshGraph()`,
  //            so it spans the POST *and* the graph refetch, and hands over to
  //            `loading`/`placeholder` without a gap. Seeding this only when
  //            the reply lands would leave most of the measured window open.
  //   loading  the graph or the part rows are refetching. This is the window
  //            the evaluate query cannot see: a new `doc_version` moves the
  //            part-docs key, `partTrees` goes undefined, and the evaluate
  //            query is DISABLED — quiet, not fetching, still serving the old
  //            solve as placeholder data.
  //   drawing  the solve has landed HERE but the viewport has not drawn it:
  //            name tags and meshes commit from other React roots a scheduler
  //            task or two after this one (MATE-OBS-3).
  // ---------------------------------------------------------------------
  const solve = deriveAssemblySolve({
    writing: mutationInFlight || historyStep !== null,
    loading: graphQuery.isFetching || partDocsQuery.isFetching || subs.fetching,
    evaluating: evalQuery.isFetching,
    solvable:
      graph !== undefined &&
      instances.length > 0 &&
      partTrees !== undefined &&
      subs.ready,
    placeholder: evalQuery.isPlaceholderData,
    failed: evalQuery.isError,
    drawing,
    evaluation,
  });
  const short = useShortScrews(
    mates,
    instances,
    evaluation?.instances,
    partTrees,
    solve,
  );
  useReleaseWhenSolved(move, docVersion, !solve.stale);
  usePublishAssemblyModel({
    assemblyId,
    solving: solve.activity === "solving",
    failed: graphQuery.isError || evalQuery.isError,
    evaluation,
    drawn: byMeshId,
  });
  // A solve that dropped or could not satisfy a mate still places every part
  // it can, so the file is writable but misplaced: "Partial", named, `-partial`
  // in the filename, and one confirm before it writes (QA 2026-10-10).
  // A part that failed to build is in no file at all: Partial, named, asked.
  const failed = failedParts(solve.failedRows, evaluateRequest);
  const subFaults = subFaultNotes(solve.subFaults, evaluateRequest);
  const lacking = incompleteParts(solve.incompleteRows, evaluateRequest);
  const brokenByComponent = failuresByComponent([...failed, ...lacking]);
  const facts = solveFacts(solve);
  const exportGate = assemblyExportGate(facts, mates, failed, lacking);
  const exportBlockedReason = assemblyExportBlockedReason(
    exportDisabledReason,
    solve,
  );
  const exportPartial = exportGate.partial;
  const gatedExporter = useMemo(
    () => assemblyExporter(exporter, exportPartial),
    [exporter, exportPartial],
  );
  useReleaseJointHold(jointDialog, docVersion, !solve.stale);
  jointDrive.useReleaseDriveWhenSolved(drive, docVersion, !solve.stale);

  // Camera fit inputs for the shared Viewport rig. The fit key is the set of
  // instances whose mesh has LOADED — the fit fires when geometry actually
  // lands (fixing the add-instance race where the fit read stale/partial
  // bounds) and never on a re-solve of the same set (the mate snap-together
  // motion plays without the camera jumping).
  const sceneBounds = useMemo(
    () => assemblyBounds(sceneInstances),
    [sceneInstances],
  );
  const sceneFitKey = useMemo(
    () =>
      sceneInstances
        .filter((instance) => instance.geometry !== null)
        .map((instance) => instance.id)
        .sort()
        .join("|"),
    [sceneInstances],
  );

  return (
    <DocumentUnitProvider unit={lengthUnit}>
      <div className="flex h-full flex-col">
        <AssemblyHeader
          assembly={graph?.assembly}
          docVersion={docVersion}
          refreshGraph={refreshGraph}
          mode={
            tool !== null ? mateToolLabel(tool) : addOpen ? "Add part" : null
          }
          lengthUnit={lengthUnit}
          unit={unit}
          exporter={gatedExporter}
          exportBlockedReason={exportBlockedReason}
          exportGate={exportGate}
          drawing={{ drawingBusy, openDrawing }}
        />
        <TopToolbar>
          <div className="flex items-stretch divide-x divide-hairline">
            <AssemblyCommandBand
              historyReady={graph !== undefined}
              canUndo={canUndo}
              canRedo={canRedo}
              historyHold={historyStep}
              historyHoldReason={
                mutationInFlight ? "Waiting for the current edit…" : null
              }
              historyLockReason={historyLockReason ?? undefined}
              onUndo={triggerUndo}
              onRedo={triggerRedo}
              canAddPart={graph !== undefined}
              onAddPart={() => setAddOpen((open) => !open)}
              fastener={fasteners.band}
              moveActive={movingId !== null || drive.armed !== null}
              moveBlocker={moveBlocker(selectedInstance)}
              onMove={() =>
                movingId !== null
                  ? cancelMove()
                  : drive.armed !== null
                    ? armDrive(null)
                    : selectedInstance !== null && startMove(selectedInstance)
              }
              pattern={patterns.band}
              mirror={mirrors.band}
              copyBlocker={copyBlocker(selectedInstance, copyWriting)}
              onCopy={() =>
                selectedInstance !== null && copyComponent(selectedInstance)
              }
              canMate={canMate}
              activeTool={tool}
              onToggleTool={toggleTool}
              canCheckInterference={canCheckInterference}
              interferenceBusy={clashBusy}
              onCheckInterference={runInterference}
              search={{
                selectedId: selectedInstanceId,
                anyHidden: hiddenCount > 0,
                busy: busy || historyStep !== null,
                toggleVisibility,
                isolate,
                showAll,
                toggleGrounded: onInstance(toggleGrounded),
                remove: onInstance(handleDeleteInstance),
                exportBlocked: exportBlockedReason ?? null,
                drawing: openDrawing,
                drawingBlocked:
                  graph === undefined || drawingBusy ? "not ready yet" : null,
              }}
            />
            {/* The way OUT of the assembly and onto paper. It sits on the band
                rather than in a menu because drafting is what a solved
                assembly is FOR, and a next step nobody can see is a next step
                nobody takes. `labelPriority` above the default: "Drawing"
                names a destination the sheet glyph cannot spell. */}
            <ToolGroup eyebrow="Document" labelPriority={40}>
              <ToolButton
                icon={<DrawingSheetIcon />}
                label="Drawing"
                showLabel
                disabled={graph === undefined || drawingBusy}
                caption={
                  graph === undefined
                    ? "Loading the assembly…"
                    : drawingBusy
                      ? "Creating the sheet…"
                      : "Draft this assembly on a sheet"
                }
                data-testid="assembly-drawing"
                onClick={openDrawing}
              />
            </ToolGroup>
          </div>
        </TopToolbar>
        {/* Full-bleed scene; tree + inspector float over it (Batch 1, P0-4). */}
        {/*
          `data-eval-stale` STAMPS THE WHOLE WORKSPACE, not just the status
          cell, because the readout that misled the investigation was not a
          status at all — it was a name tag's `data-solved-*` pose, drawn by the
          viewport with no cell of its own to be honest in. Every readout in the
          assembly (the solve title block, the component tree, each name tag's
          pose) is a descendant of this element, so a reader holding any of them
          can ask `closest("[data-eval-stale]")` in the same DOM read and learn
          whether the number it just took is the answer for the graph as it
          stands. `assemblyFlow.ts`'s `waitForSolved` and `drawnPose` are
          built on exactly that, which is why no assembly spec can read through
          a superseded solve by accident any more.
        */}
        <div className="flex min-h-0 grow">
          <main
            className="relative min-w-0 grow"
            data-testid="assembly-workspace"
            data-eval-stale={solve.stale ? "true" : "false"}
            data-doc-version={docVersion}
            onPointerDownCapture={menus.notePress}
          >
            <Viewport
              worldBounds={sceneBounds}
              fitKey={sceneFitKey}
              groundShadow={false}
              onContextMenu={menus.openViewMenu}
              hud={
                <>
                  <MateHud
                    submitError={submitError}
                    submitting={submitting}
                    onCommit={commitMate}
                  />
                  <JointHud
                    dialog={jointDialog}
                    drive={drive}
                    driveTarget={driveTarget}
                    instances={instances}
                    mates={mates}
                    nested={nested}
                  />
                  {movingInstance !== null && movingBase !== null ? (
                    <MoveInstancePanel
                      instanceName={movingInstance.name}
                      seed={move.session?.seed ?? 0}
                      placement={moveOverride(movingInstance.id) ?? movingBase}
                      mated={movingMated}
                      committing={move.committing}
                      okRef={moveOk}
                      onPreview={(placement) => move.preview(placement, false)}
                      onCommit={() => move.commit(movingBase, true)}
                      onCancel={cancelMove}
                    />
                  ) : null}
                  {patterns.hud}
                  {mirrors.hud}
                  {fasteners.hud}
                  {addOpen ? (
                    <AddInstancePanel
                      addingPartId={addingPartId}
                      error={addError}
                      onAdd={handleAddPart}
                      assemblyId={assemblyId}
                      onAddAssembly={(sub) => handleAddPart(sub, "assembly")}
                      onClose={() => setAddOpen(false)}
                    />
                  ) : null}
                  {/* The way back from an isolate / a hand-hidden scene. Renders
                    only while something IS hidden — no decorative chrome. */}
                  <InContextIssues
                    evaluation={evaluation}
                    instances={instances}
                  />
                  <PickGeometryStatus
                    active={overlayActive}
                    overlays={pickOverlays}
                  />
                  <VisibilityStamp
                    isolatedName={isolatedName}
                    hiddenCount={hiddenCount}
                    onShowAll={showAll}
                  />
                  <ElsewhereNotice
                    part={pickedPart}
                    openOwner={(part) => menus.inside(part).actions.openOwner()}
                  />
                  <HistoryErrorAlert
                    error={historyError}
                    onDismiss={() => setHistoryError(null)}
                  />
                  {actionError ? (
                    <div
                      role="alert"
                      data-testid="assembly-action-error"
                      className="absolute bottom-3 left-3 max-w-sm border border-flag bg-anvil px-3 py-2"
                    >
                      <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
                        Action failed
                      </span>
                      <span className="mt-1 block font-body text-xs text-mist">
                        {actionError}
                      </span>
                      <button
                        type="button"
                        onClick={() => setActionError(null)}
                        className="mt-2 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : null}
                  {instances.length === 0 ? (
                    <div
                      data-testid="assembly-hint"
                      // Inline pointer-events beats the HUD's `[&>*]:pointer-events-auto`
                      // so this centred hint never intercepts a click on the add
                      // panel beneath it.
                      style={{ pointerEvents: "none" }}
                      className="absolute inset-0 flex items-center justify-center"
                    >
                      <p className="max-w-xs text-center font-body text-sm text-gauge">
                        Add a part to begin. Ground the first one, then join the
                        rest to it.
                      </p>
                    </div>
                  ) : null}
                </>
              }
            >
              <AssemblyMenuProbe probeRef={menus.probeRef} />
              <ComponentHover />
              <AssemblyScene
                instances={drawnInstances}
                reducedMotion={reducedMotion}
                selectedInstanceId={menus.menuInstanceId ?? selectedInstanceId}
                // An open command lights what it is about itself.
                {...(command === null ? { alsoLit: litInView } : {})}
                onSelectInstance={selectInstance}
                overlaysByInstance={overlaysByInstance}
                clashingInstanceIds={clashIds.measured}
                unverifiedInstanceIds={clashIds.unverifiedOnly}
                onPoseDrawn={onPoseDrawn}
                bodiesPickable={
                  movingId === null && !fastening && !patternPicking
                }
                seeThrough={patterns.seeThrough}
                {...(command === null || command.name === "move"
                  ? { onBodyPress: handles.onBodyPress }
                  : {})}
              />
              <PlacementPreviewLayer
                parts={fasteners.previewed ?? patterns.previewed}
              />
              <JointDragLayer
                target={driveTarget}
                showHandle={drive.armed !== null}
                pressRef={handles.pressRef}
                cancelRef={handles.cancelRef}
                onPreview={drive.preview}
                onRelease={handles.onRelease}
              />
              {movingTransform !== null && movingBase !== null ? (
                <MoveTriad
                  transform={movingTransform}
                  enabled={!move.committing}
                  onDrag={(placement) => move.preview(placement, true)}
                  onDragEnd={() => move.commit(movingBase, false)}
                />
              ) : null}
            </Viewport>
            <AssemblyBrowserRail
              assemblyId={assemblyId}
              graph={graph}
              graphError={graphQuery.error}
              nested={nested}
              inner={inner}
              innerMissing={innerMissing}
              clashingInside={clashIds}
              solve={solve}
              partTrees={partTrees}
              partNames={partNames}
              partMaterials={partMaterials}
              subStamp={subs.stamp}
              clashing={treeClashIds.measured}
              unverified={treeClashIds.unverifiedOnly}
              failedByComponent={brokenByComponent}
              subFaults={subFaults}
              shortScrews={short.byInstance}
              view={{ visibility, hiddenCount, ...viewVerbs }}
              selectedInstanceId={selectedInstanceId}
              onSelect={setSelectedInstanceId}
              menus={menus}
              commandOpen={command !== null}
              busy={busy || historyStep !== null}
              jointDialog={jointDialog}
              drive={drive}
              patterns={patterns}
              mirrors={mirrors}
              onRemoveMate={removeMate}
              onRename={renameInstance}
              onBatch={batch}
            />
            <FloatingPanel
              {...inspectorPanelProps(inspectorView)}
              asked={inspectorAsked}
            >
              <AssemblyInspectorPanel
                view={inspectorView}
                onViewChange={setInspectorView}
                evaluation={evaluation}
                solve={solve}
                bom={bomQuery.data}
                bomLoading={bomQuery.isLoading}
                bomError={bomQuery.error}
                instances={instances}
                mates={mates}
                onDeleteMate={removeMate}
                subFaults={subFaults}
                name={graph?.assembly.name ?? "Assembly"}
                selected={
                  copies.length > 0 ? (
                    <CopiesCard
                      ids={copies}
                      instances={instances}
                      evaluation={evaluation}
                      visibility={visibility}
                      onVisibility={viewVerbs.setModeOfSeveral}
                      onClear={() => pick(null)}
                    />
                  ) : pickedPart !== null ? (
                    <InnerCard
                      part={pickedPart}
                      inner={inner}
                      view={menus.inside(pickedPart)}
                      onClear={() => pick(null)}
                    />
                  ) : selectedInstance === null ? null : (
                    <ComponentCard
                      instance={selectedInstance}
                      evaluation={evaluation}
                      subPoses={subPoses}
                      materials={partMaterials?.get(
                        selectedInstance.ref_document_id,
                      )}
                      tree={partTrees?.get(selectedInstance.ref_document_id)}
                      verbs={menus.component(selectedInstance)}
                      onClear={() => setSelectedInstanceId(null)}
                    />
                  )
                }
                busy={busy || historyStep !== null}
                clashResult={clashResult}
                clashBusy={clashBusy}
                clashError={clashError}
                nested={nested}
                failedDocumentIds={failedDocumentIds(failed)}
                shortDocumentIds={short.byDocument}
                assemblyId={assemblyId}
                cutListRevision={
                  graph === undefined
                    ? undefined
                    : `${docVersion}|${partStamp}|${subs.stamp}`
                }
              />
            </FloatingPanel>
          </main>
          <OutputDock />
        </div>
      </div>
      {menus.menu}
    </DocumentUnitProvider>
  );
}
