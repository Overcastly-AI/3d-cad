/**
 * Screws that no longer reach through their nut (FASTENER-LENGTH-FOLLOW). A
 * placed screw keeps its length when its plates get thicker, so after every
 * solve each stack with a nut is measured where it stands. Nothing is stored.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Quaternion, Vector3 } from "three";

import type {
  InstancePlacementResult,
  InstanceResponse,
  MateResponse,
} from "../api/assemblies";
import { type FastenerCatalog, fetchFastenerCatalog } from "../api/fasteners";
import type { FeatureTreeResponse } from "../api/parts";
import type { AssemblySolve } from "../features/assemblySolve";
import type { StackRow } from "./fastenerStacks";

/** Closer than this to the nut's outer face is flush with it (mm). */
const FLUSH_MM = 0.01;
/** A nut farther than this off the screw's axis is not on it (mm). */
const ON_AXIS_MM = 0.05;

/** How far each short screw ends before its nut's outer face (mm). */
export interface ShortScrews {
  byInstance: ReadonlyMap<string, number>;
  /** The worst of each library part, for its line in the parts list. */
  byDocument: ReadonlyMap<string, number>;
}

type Trees = ReadonlyMap<string, Pick<FeatureTreeResponse, "fastener">>;

const NONE: ShortScrews = { byInstance: new Map(), byDocument: new Map() };

export function shortScrews(
  mates: readonly Pick<MateResponse, "id" | "mate">[],
  instances: readonly InstanceResponse[],
  placed: readonly Pick<InstancePlacementResult, "instance_id" | "placement">[],
  trees: Trees,
  catalog: FastenerCatalog,
  /** Joints that did not solve: what they hold is not where it should be. */
  unsolved: ReadonlySet<string> = new Set(),
): ShortScrews {
  const stacks = new Map<string, Partial<Record<StackRow["role"], string>>>();
  for (const { id, mate } of mates) {
    if (mate.type !== "joint" || mate.fastener == null) continue;
    if (unsolved.has(id)) continue;
    const { stack_id, role } = mate.fastener;
    const stack = stacks.get(stack_id) ?? {};
    stack[role] = mate.b.instance_id;
    stacks.set(stack_id, stack);
  }
  const documentOf = new Map(instances.map((i) => [i.id, i.ref_document_id]));
  const poseOf = new Map(placed.map((row) => [row.instance_id, row.placement]));
  const read = (id: string | undefined) => {
    const pose = poseOf.get(id ?? "");
    const documentId = documentOf.get(id ?? "") ?? "";
    const spec = trees.get(documentId)?.fastener?.spec;
    if (id === undefined || pose === undefined || spec === undefined) {
      return null;
    }
    const { position: p, orientation: q } = pose;
    const up = new Vector3(0, 0, 1).applyQuaternion(
      new Quaternion(q.x, q.y, q.z, q.w).normalize(),
    );
    return { id, documentId, spec, at: new Vector3(p.x, p.y, p.z), up };
  };
  const byInstance = new Map<string, number>();
  const byDocument = new Map<string, number>();
  for (const stack of stacks.values()) {
    const screw = read(stack.screw);
    const nut = read(stack.nut);
    const length = screw?.spec.length_mm;
    if (screw === null || nut === null || length == null) continue;
    const height = catalog.types
      .find((type) => type.kind === nut.spec.kind)
      ?.sizes.find((row) => row.size === nut.spec.size)?.height_mm;
    if (height === undefined) continue;
    // The shank runs down the screw's own axis from its seat (a countersunk
    // head's top), and the length is measured from there.
    const depth = (point: Vector3) =>
      -point.clone().sub(screw.at).dot(screw.up);
    const seat = depth(nut.at);
    const off = nut.at.clone().sub(screw.at).addScaledVector(screw.up, seat);
    if (off.length() > ON_AXIS_MM) continue;
    const outer = Math.max(
      seat,
      depth(nut.at.clone().addScaledVector(nut.up, height)),
    );
    const missing = outer - length;
    if (missing <= FLUSH_MM) continue;
    byInstance.set(screw.id, missing);
    byDocument.set(
      screw.documentId,
      Math.max(missing, byDocument.get(screw.documentId) ?? 0),
    );
  }
  return byInstance.size === 0 ? NONE : { byInstance, byDocument };
}

/** The short screws of the solve on screen; none while it is out of date. */
export function useShortScrews(
  mates: readonly MateResponse[],
  instances: readonly InstanceResponse[],
  placed: readonly InstancePlacementResult[] | undefined,
  trees: Trees | undefined,
  solve: Pick<AssemblySolve, "stale" | "mateErrors">,
): ShortScrews {
  const catalog = useQuery({
    queryKey: ["fastener-catalog"],
    enabled: mates.some(
      ({ mate }) => mate.type === "joint" && mate.fastener?.role === "nut",
    ),
    queryFn: () => fetchFastenerCatalog(),
    staleTime: Infinity,
  }).data;
  const { stale, mateErrors } = solve;
  return useMemo(() => {
    if (stale || !placed || !trees || !catalog) return NONE;
    const unsolved = new Set(mateErrors.map((error) => error.mate_id));
    return shortScrews(mates, instances, placed, trees, catalog, unsolved);
  }, [stale, mateErrors, mates, instances, placed, trees, catalog]);
}
