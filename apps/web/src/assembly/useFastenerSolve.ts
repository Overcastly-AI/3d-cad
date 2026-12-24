/**
 * A fastener dialog's live preview: the server solves the assembly as it would
 * be, and runs the same interference check Clash does, so a screw too long for
 * its hole says so before OK. Shared by insert and change in place.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import {
  checkInterference,
  evaluateAssembly,
  type EvaluateAssemblyRequest,
  type EvaluateAssemblyResult,
  type InstancePlacementResult,
} from "../api/assemblies";
import { fetchBodyMesh } from "../api/mesh";
import { useSettled } from "../lib/useSettled";
import type { PreviewedPart } from "../viewport/PlacementPreviewLayer";
import { useInstanceGeometries } from "../viewport/useInstanceGeometries";

/** How long the choices must rest before the preview re-solves. */
export const PREVIEW_DEBOUNCE_MS = 180;
/** Overlap below this (mm³) is a touching seat, not a clash. */
const CLASH_MM3 = 0.01;

const NO_MESHES = new Map<string, ArrayBuffer>();
const NO_FASTENERS: readonly PreviewedPart[] = [];

export interface FastenerSolveInput {
  open: boolean;
  assemblyId: string;
  docVersion: number;
  /** The assembly to solve, or null while there is nothing to preview. */
  request: { key: string; body: EvaluateAssemblyRequest } | null;
  /** The rows the dialog adds or changes. Stable across renders. */
  isOurs: (row: InstancePlacementResult) => boolean;
  /** The joints and patterns that place them. */
  placedBy: ReadonlySet<string>;
  nameOf: (instanceId: string) => string;
}

export interface FastenerSolve {
  solved: EvaluateAssemblyResult | undefined;
  /** `solved` is this request's, not the last one's held over. */
  ready: boolean;
  rows: readonly InstancePlacementResult[];
  previewed: readonly PreviewedPart[];
  /** Why the solve could not seat a fastener, or null. */
  problem: string | null;
  /** The parts the fasteners run into, by name. */
  clashesWith: readonly string[];
}

export function useFastenerSolve(input: FastenerSolveInput): FastenerSolve {
  const { open, assemblyId, docVersion, request, isOurs, placedBy, nameOf } =
    input;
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

  const rows = useMemo(
    () => (solved?.instances ?? []).filter(isOurs),
    [solved, isOurs],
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

  const problem = useMemo(() => {
    if (solveQuery.isError) return solveQuery.error.message;
    if (request === null) return null;
    return (
      solveQuery.data?.mate_errors?.find((e) => placedBy.has(e.mate_id))?.error
        .message ??
      solveQuery.data?.pattern_states?.find(
        (s) => placedBy.has(s.pattern_id) && s.error_message != null,
      )?.error_message ??
      null
    );
  }, [solveQuery, request, placedBy]);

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

  return { solved, ready, rows, previewed, problem, clashesWith };
}
