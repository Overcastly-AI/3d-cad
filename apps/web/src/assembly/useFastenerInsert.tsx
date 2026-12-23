/**
 * Insert fastener in the assembly workspace (FASTENER-LIBRARY): the dialog's
 * state, its server-solved preview and the one write, owned here so the page
 * only mounts what this returns.
 *
 * The preview evaluates the assembly with one unstored fastener per picked
 * hole (`fastenerPreview`), and runs the same interference check Clash does,
 * so a screw too long for its hole says so before it is inserted. OK sends one
 * write: one undo step takes every fastener back.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  checkInterference,
  evaluateAssembly,
  type EvaluateAssemblyRequest,
  type InstanceResponse,
  type Placement,
} from "../api/assemblies";
import {
  fetchFastenerCatalog,
  insertFasteners,
  previewFastener,
} from "../api/fasteners";
import type { OverlayResult } from "../api/measure";
import { fetchBodyMesh } from "../api/mesh";
import type { FeatureTreeResponse } from "../api/parts";
import { FastenerPanel } from "../components/FastenerPanel";
import { isTypingTarget } from "../lib/isTypingTarget";
import type { SceneInstance } from "../viewport/AssemblyScene";
import {
  type InstanceGeometry,
  useInstanceGeometries,
} from "../viewport/useInstanceGeometries";
import {
  fastenerPreviewRequest,
  holeOrigin,
  previewFastenerId,
  previewJointId,
} from "./fastenerPreview";
import {
  calloutsOf,
  type FastenerForm,
  NEW_FASTENER,
  planFastener,
  readRims,
  type StackPart,
} from "./fasteners";
import { useFastenerPickStore } from "./fastenerStore";
import { sceneToPlacement } from "./placement";
import type { NestedPart } from "./subAssemblies";

/** How long the choices must rest before the preview re-solves. */
const PREVIEW_DEBOUNCE_MS = 180;
/** Overlap below this (mm³) is a touching seat, not a clash. */
const CLASH_MM3 = 0.01;

const NO_MESHES = new Map<string, ArrayBuffer>();

export interface PreviewedFastener {
  id: string;
  placement: Placement;
  geometry: InstanceGeometry;
}

export interface UseFastenerInsertInput {
  assemblyId: string;
  docVersion: number;
  instances: readonly InstanceResponse[];
  /** Every placed part as drawn, sub-assembly parts included. */
  sceneInstances: readonly SceneInstance[];
  overlaysByInstance: ReadonlyMap<string, OverlayResult>;
  partTrees: ReadonlyMap<string, FeatureTreeResponse> | undefined;
  nested: ReadonlyMap<string, NestedPart>;
  evaluateRequest: EvaluateAssemblyRequest | null;
  nameOf: (instanceId: string) => string;
  refreshGraph: () => Promise<unknown>;
  /** The dialog opens: disarm whatever else holds the viewport. */
  onOpen: () => void;
  /** Another tool took the viewport: the dialog closes. */
  displaced: boolean;
}

export interface FastenerInsertApi {
  open: boolean;
  writing: boolean;
  band: { active: boolean; blocker: string | null; onToggle: () => void };
  hud: ReactNode;
  previewed: readonly PreviewedFastener[];
}

const NO_FASTENERS: readonly PreviewedFastener[] = [];

/** A value once it has stopped changing. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export function useFastenerInsert(
  input: UseFastenerInsertInput,
): FastenerInsertApi {
  const { assemblyId, docVersion, evaluateRequest, refreshGraph } = input;
  const open = useFastenerPickStore((s) => s.active);
  const holes = useFastenerPickStore((s) => s.holes);
  const setActive = useFastenerPickStore((s) => s.setActive);
  const toggleHole = useFastenerPickStore((s) => s.toggleHole);
  const [form, setForm] = useState<FastenerForm>(NEW_FASTENER);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const catalogQuery = useQuery({
    queryKey: ["fastener-catalog"],
    enabled: open,
    queryFn: () => fetchFastenerCatalog(),
    staleTime: Infinity,
  });
  const catalog = catalogQuery.data;

  // The placed parts as the hole reading needs them.
  const { instances, sceneInstances, overlaysByInstance, partTrees, nested } =
    input;
  const parts = useMemo<StackPart[]>(() => {
    if (!open) return [];
    const documentOf = new Map(instances.map((i) => [i.id, i.ref_document_id]));
    return sceneInstances.flatMap((scene) => {
      const overlay = overlaysByInstance.get(scene.id);
      if (overlay === undefined || scene.visibility === "hidden") return [];
      const inner = nested.get(scene.id);
      const tree = partTrees?.get(documentOf.get(scene.id) ?? "");
      const fastener = inner?.fastener ?? tree?.fastener ?? null;
      return [
        {
          id: scene.id,
          placement: sceneToPlacement(scene.transform),
          rims: readRims(overlay),
          callouts: calloutsOf(
            inner !== undefined
              ? inner.features.map((f) => f.feature)
              : (tree?.features ?? [])
                  .filter((f) => !f.rolled_back)
                  .map((f) => f.feature),
          ),
          isScrew: fastener?.thread?.external === true,
        },
      ];
    });
  }, [open, instances, sceneInstances, overlaysByInstance, partTrees, nested]);

  const plan = useMemo(
    () =>
      catalog === undefined ? null : planFastener(form, holes, parts, catalog),
    [form, holes, parts, catalog],
  );

  const specKey = plan === null ? "" : JSON.stringify(plan.spec);
  const previewQuery = useQuery({
    queryKey: ["fastener-preview", specKey],
    enabled: open && plan !== null,
    queryFn: () => previewFastener((plan as NonNullable<typeof plan>).spec),
    staleTime: Infinity,
    retry: false,
  });
  const preview = previewQuery.data;

  // The seats as text, so a re-render with the same holes is the same request.
  const readings = plan?.readings ?? [];
  const holesKey = JSON.stringify([
    readings.map((r) => [r.hole.instanceId, r.seat.index]),
    form.flip,
  ]);
  const request = useMemo(
    () =>
      !open ||
      evaluateRequest === null ||
      preview === undefined ||
      readings.length === 0
        ? null
        : {
            key: `${specKey}|${holesKey}`,
            body: fastenerPreviewRequest(
              evaluateRequest,
              preview,
              readings,
              form.flip,
            ),
          },
    // `readings` is covered by its key.
    [open, evaluateRequest, preview, specKey, holesKey],
  );
  const settled = useSettled(request, PREVIEW_DEBOUNCE_MS);
  const live = settled !== null && settled.key === request?.key;

  const solveQuery = useQuery({
    queryKey: ["fastener-solve", assemblyId, docVersion, settled?.key ?? ""],
    enabled: settled !== null,
    queryFn: () =>
      evaluateAssembly((settled as NonNullable<typeof settled>).body),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
    retry: false,
  });
  const clashQuery = useQuery({
    queryKey: ["fastener-clash", assemblyId, docVersion, settled?.key ?? ""],
    enabled: settled !== null,
    queryFn: () =>
      checkInterference((settled as NonNullable<typeof settled>).body),
    staleTime: Infinity,
    retry: false,
  });
  const solved = request === null ? undefined : solveQuery.data;
  const ready = live && solved !== undefined && !solveQuery.isPlaceholderData;

  const meshId =
    solved?.instances.find((row) => row.instance_id === previewFastenerId(0))
      ?.part_mesh_glb_id ?? null;
  const meshQuery = useQuery({
    queryKey: ["fastener-mesh", meshId],
    enabled: meshId !== null,
    queryFn: async () => {
      const id = meshId as string;
      return new Map([[id, await fetchBodyMesh(id)]]);
    },
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
  const { byMeshId } = useInstanceGeometries(meshQuery.data ?? NO_MESHES);
  const previewed = useMemo<readonly PreviewedFastener[]>(() => {
    if (!open || solved === undefined || meshId === null) return NO_FASTENERS;
    const geometry = byMeshId.get(meshId);
    if (geometry === undefined) return NO_FASTENERS;
    const poses = new Map(
      solved.instances.map((row) => [row.instance_id, row.placement]),
    );
    return holes.flatMap((_, i) => {
      const id = previewFastenerId(i);
      const placement = poses.get(id);
      return placement === undefined ? [] : [{ id, placement, geometry }];
    });
  }, [open, solved, meshId, byMeshId, holes]);

  /** A fastener the solve could not seat, in the kernel's words. */
  const problem = useMemo(() => {
    const ids = new Set(holes.map((_, i) => previewJointId(i)));
    return (
      previewQuery.error?.message ??
      (solveQuery.isError ? solveQuery.error.message : null) ??
      (request === null
        ? null
        : (solveQuery.data?.mate_errors?.find((e) => ids.has(e.mate_id))?.error
            .message ?? null))
    );
  }, [holes, previewQuery.error, solveQuery, request]);

  /** What the previewed fasteners run into, by name. */
  const { nameOf } = input;
  const clashesWith = useMemo(() => {
    if (!live || clashQuery.data === undefined) return [];
    const ids = new Set(holes.map((_, i) => previewFastenerId(i)));
    const names = new Set<string>();
    for (const clash of clashQuery.data.clashes) {
      if (clash.unresolved || clash.overlap_volume_mm3 < CLASH_MM3) continue;
      const a = ids.has(clash.instance_a);
      const b = ids.has(clash.instance_b);
      if (a && b) names.add("another of these fasteners");
      else if (a) names.add(nameOf(clash.instance_b));
      else if (b) names.add(nameOf(clash.instance_a));
    }
    return [...names];
  }, [live, clashQuery.data, holes, nameOf]);

  const close = useCallback(() => {
    setActive(false);
    setError(null);
  }, [setActive]);
  const start = () => {
    input.onOpen();
    setForm(NEW_FASTENER);
    setError(null);
    setActive(true);
  };
  // Leaving the workspace, or arming another tool, ends the pick.
  useEffect(() => () => setActive(false), [setActive]);
  const { displaced } = input;
  useEffect(() => {
    if (open && displaced) close();
  }, [open, displaced, close]);

  const canInsert = ready && problem === null && readings.length > 0;
  const submit = useCallback(() => {
    if (!canInsert || writing || plan === null) return;
    const poses = new Map(
      (solved?.instances ?? []).map((row) => [row.instance_id, row.placement]),
    );
    setWriting(true);
    setError(null);
    void (async () => {
      try {
        await insertFasteners(
          assemblyId,
          plan.spec,
          plan.readings.map((reading, i) => ({
            origin: holeOrigin(reading, form.flip),
            placement: poses.get(previewFastenerId(i)) ?? null,
          })),
          docVersion,
        );
        await refreshGraph();
        close();
      } catch (failure) {
        setError(
          failure instanceof Error
            ? failure.message
            : "The fasteners could not be inserted.",
        );
      } finally {
        setWriting(false);
      }
    })();
  }, [
    canInsert,
    writing,
    plan,
    solved,
    assemblyId,
    form.flip,
    docVersion,
    refreshGraph,
    close,
  ]);

  // Picking leaves focus on the canvas, so Enter and Escape are read here too.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        if (!writing) close();
      } else if (
        event.key === "Enter" &&
        !(event.target instanceof HTMLButtonElement)
      ) {
        event.preventDefault();
        submit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, writing, close, submit]);

  return {
    open,
    writing,
    band: {
      active: open,
      blocker: instances.length === 0 ? "Add a part first" : null,
      onToggle: () => (open ? close() : start()),
    },
    hud: open ? (
      <FastenerPanel
        catalog={catalog ?? null}
        catalogError={catalogQuery.error?.message ?? null}
        form={form}
        onChange={setForm}
        plan={plan}
        designation={preview?.designation ?? null}
        nameOf={nameOf}
        onRemoveHole={(hole) =>
          toggleHole(hole.instanceId, hole.index, hole.signature)
        }
        previewing={readings.length > 0 && !ready && problem === null}
        previewCount={previewed.length}
        problem={problem}
        clashesWith={clashesWith}
        canInsert={canInsert}
        submitting={writing}
        error={error}
        onSubmit={submit}
        onCancel={close}
      />
    ) : null,
    previewed,
  };
}
