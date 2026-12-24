/**
 * Insert fastener in the assembly workspace (FASTENER-LIBRARY): the dialog's
 * state, its server-solved preview and the one write, owned here so the page
 * only mounts what this returns.
 *
 * The preview evaluates the assembly with the unstored fasteners of every
 * picked hole (`fastenerPreview`), and runs the same interference check Clash does,
 * so a screw too long for its hole says so before it is inserted. OK sends one
 * write: one undo step takes every fastener back.
 */
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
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
} from "../api/assemblies";
import {
  type FastenerPreview,
  type FastenerRole,
  fetchFastenerCatalog,
  insertFasteners,
  previewFastener,
} from "../api/fasteners";
import type { OverlayResult } from "../api/measure";
import { fetchBodyMesh } from "../api/mesh";
import type { FeatureTreeResponse } from "../api/parts";
import { FastenerPanel } from "../components/FastenerPanel";
import { useSettled } from "../lib/useSettled";
import type { SceneInstance } from "../viewport/AssemblyScene";
import type { PreviewedPart } from "../viewport/PlacementPreviewLayer";
import { useInstanceGeometries } from "../viewport/useInstanceGeometries";
import type { AssemblyCommand } from "./assemblyCommands";
import {
  fastenerPreviewRequest,
  previewFastenerId,
  previewMembers,
  previewPatternId,
  seatOrigin,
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

/** What every previewed fastener's, and pattern's, id starts with. */
const PREVIEW_IDS = previewFastenerId(0).slice(0, -4);
const PREVIEW_PATTERNS = previewPatternId(0).slice(0, -4);

const NO_MESHES = new Map<string, ArrayBuffer>();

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
}

export interface FastenerInsertApi {
  /** The dialog, as the workspace's one-command rule sees it. */
  command: AssemblyCommand;
  writing: boolean;
  band: { active: boolean; blocker: string | null; onToggle: () => void };
  hud: ReactNode;
  previewed: readonly PreviewedPart[];
}

const NO_FASTENERS: readonly PreviewedPart[] = [];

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

  // One expanded fastener per member; the two washers are one request.
  const memberKey = JSON.stringify(
    (plan?.members ?? []).map((m) => [m.role, m.spec, m.offset]),
  );
  const { previews, previewError } = useQueries({
    queries: (plan?.members ?? []).map((member) => ({
      queryKey: ["fastener-preview", JSON.stringify(member.spec)],
      enabled: open,
      queryFn: () => previewFastener(member.spec),
      staleTime: Infinity,
      retry: false,
    })),
    combine: (results) => {
      const byRole = new Map<FastenerRole, FastenerPreview>();
      results.forEach((result, i) => {
        const role = plan?.members[i]?.role;
        if (role !== undefined && result.data !== undefined) {
          byRole.set(role, result.data);
        }
      });
      return {
        previews: byRole,
        previewError:
          results.find((result) => result.error !== null)?.error?.message ??
          null,
      };
    },
  });
  const previewsReady =
    plan !== null && plan.members.every((m) => previews.has(m.role));

  // The seats as text, so a re-render with the same holes is the same request.
  const seats = plan?.seats ?? [];
  const holesKey = JSON.stringify([
    seats.map((s) => [
      s.near.instanceId,
      s.near.rim.index,
      s.far?.instanceId,
      s.far?.rim.index,
    ]),
    plan?.flip,
    form.everyHole,
  ]);
  const request = useMemo(
    () =>
      !open ||
      evaluateRequest === null ||
      plan === null ||
      !previewsReady ||
      plan.seats.length === 0
        ? null
        : {
            key: `${memberKey}|${holesKey}`,
            members: previewMembers(plan),
            body: fastenerPreviewRequest(
              evaluateRequest,
              previews,
              plan,
              form.everyHole,
            ),
          },
    // `plan` and `previews` are covered by the keys.
    [open, evaluateRequest, previewsReady, memberKey, holesKey],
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

  /** The solved rows of the previewed fasteners and their pattern copies. */
  const rows = useMemo(
    () =>
      (solved?.instances ?? []).filter(
        (row) =>
          row.instance_id.startsWith(PREVIEW_IDS) ||
          row.pattern?.pattern_id.startsWith(PREVIEW_PATTERNS) === true,
      ),
    [solved],
  );
  const meshIds = [
    ...new Set(rows.flatMap((row) => row.part_mesh_glb_id ?? [])),
  ].sort();
  const meshQuery = useQuery({
    queryKey: ["fastener-mesh", ...meshIds],
    enabled: meshIds.length > 0,
    queryFn: async () =>
      new Map(
        await Promise.all(
          meshIds.map(async (id) => [id, await fetchBodyMesh(id)] as const),
        ),
      ),
    staleTime: Infinity,
    placeholderData: keepPreviousData,
  });
  const { byMeshId } = useInstanceGeometries(meshQuery.data ?? NO_MESHES);
  const previewed = useMemo<readonly PreviewedPart[]>(() => {
    if (!open || rows.length === 0) return NO_FASTENERS;
    return rows.flatMap((row) => {
      const geometry = byMeshId.get(row.part_mesh_glb_id ?? "");
      return geometry === undefined
        ? []
        : [{ id: row.instance_id, placement: row.placement, geometry }];
    });
  }, [open, rows, byMeshId]);

  /** A fastener the solve could not seat, in the kernel's words. */
  const problem = useMemo(() => {
    if (previewError !== null) return previewError;
    if (solveQuery.isError) return solveQuery.error.message;
    if (request === null) return null;
    const joints = new Set(request.members.map((row) => row.jointId));
    return (
      solveQuery.data?.mate_errors?.find((e) => joints.has(e.mate_id))?.error
        .message ??
      solveQuery.data?.pattern_states?.find(
        (s) =>
          s.pattern_id.startsWith(PREVIEW_PATTERNS) && s.error_message != null,
      )?.error_message ??
      null
    );
  }, [previewError, solveQuery, request]);

  /** What the previewed fasteners run into, by name. */
  const { nameOf } = input;
  const clashesWith = useMemo(() => {
    if (!live || clashQuery.data === undefined) return [];
    const ids = new Set(rows.map((row) => row.instance_id));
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
  }, [live, clashQuery.data, rows, nameOf]);

  /** Holes the whole insert fills, its patterns' included. */
  const filled = seats.reduce((sum, _, i) => {
    const state = form.everyHole
      ? solved?.pattern_states?.find(
          (s) => s.pattern_id === previewPatternId(i),
        )
      : undefined;
    return sum + (state?.count ?? 1);
  }, 0);

  const close = useCallback(() => {
    setActive(false);
    setError(null);
  }, [setActive]);
  const start = () => {
    // The washers and nut stay as last chosen, as Toolbox keeps its stacks.
    setForm(({ headWasher, far }) => ({ ...NEW_FASTENER, headWasher, far }));
    setError(null);
    setActive(true);
  };
  // Leaving the workspace ends the pick.
  useEffect(() => () => setActive(false), [setActive]);

  const canInsert = ready && problem === null && seats.length > 0;
  const submit = useCallback(() => {
    if (!canInsert || writing || plan === null) return;
    const poses = new Map(
      (solved?.instances ?? []).map((row) => [row.instance_id, row.placement]),
    );
    const members = previewMembers(plan);
    const placed = (seat: number, role: FastenerRole) =>
      poses.get(
        members.find(
          (row) => row.seatIndex === seat && row.member.role === role,
        )?.id ?? "",
      );
    setWriting(true);
    setError(null);
    void (async () => {
      try {
        await insertFasteners(
          assemblyId,
          plan.spec,
          plan.withStack,
          plan.seats.map((seat, i) => ({
            origin: seatOrigin(seat.near, plan.flip),
            far: seat.far === null ? null : seatOrigin(seat.far, false),
            every_hole: form.everyHole,
            placement: placed(i, "screw") ?? null,
            stack_placements: Object.fromEntries(
              plan.members.flatMap(({ role }) => {
                const pose = role === "screw" ? undefined : placed(i, role);
                return pose === undefined ? [] : [[role, pose]];
              }),
            ),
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
    form.everyHole,
    docVersion,
    refreshGraph,
    close,
  ]);

  return {
    command: {
      name: "fastener",
      open,
      cancel: close,
      back: () => {
        if (!writing) close();
      },
      ok: submit,
    },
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
        designation={previews.get("screw")?.designation ?? null}
        stackDesignations={(plan?.members ?? []).flatMap(({ role }) =>
          role === "screw" ? [] : (previews.get(role)?.designation ?? []),
        )}
        filled={filled}
        nameOf={nameOf}
        onRemoveHole={(hole) =>
          toggleHole(hole.instanceId, hole.index, hole.signature)
        }
        previewing={seats.length > 0 && !ready && problem === null}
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
