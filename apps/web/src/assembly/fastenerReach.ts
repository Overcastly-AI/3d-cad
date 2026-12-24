/**
 * Screws that no longer reach through their nut (FASTENER-LENGTH-FOLLOW). A
 * placed screw keeps its length when its plates get thicker, so after every
 * solve each screw with a nut on it is measured where it stands. Nothing is stored.
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { Quaternion, Vector3 } from "three";

import type {
  InstancePlacementResult,
  InstanceResponse,
  MateResponse,
} from "../api/assemblies";
import {
  type FastenerCatalog,
  type FastenerSpec,
  fetchFastenerCatalog,
} from "../api/fasteners";
import type { FeatureTreeResponse } from "../api/parts";
import type { AssemblySolve } from "../features/assemblySolve";
import { mateInstanceIds } from "./mates";

/** Closer than this to the nut's outer face is flush with it (mm). */
const FLUSH_MM = 0.01;
/** Positions nearer than this are the same place (mm). */
const SAME_MM = 0.05;
/** Axes within about a degree of each other are parallel. */
const PARALLEL_COS = 0.9998;
/** A nut no stack ties to the screw is on it up to this many thread diameters
 * past the tip; farther along the line it is something else's. */
const PAST_TIP = 3;

/** How far each short screw ends before its nut's outer face (mm). */
export interface ShortScrews {
  byInstance: ReadonlyMap<string, number>;
  /** The worst of each library part, for its line in the parts list. */
  byDocument: ReadonlyMap<string, number>;
}

type Trees = ReadonlyMap<string, Pick<FeatureTreeResponse, "fastener">>;

const NONE: ShortScrews = { byInstance: new Map(), byDocument: new Map() };

type PlacedRow = Pick<
  InstancePlacementResult,
  "instance_id" | "placement" | "pattern" | "mirror"
>;

/** A library screw or nut where the solve put it (a copy counts for its seed). */
interface Placed {
  /** The component it is, or is a copy of. */
  id: string;
  /** Which copy it is; empty for the component itself. */
  copy: string;
  documentId: string;
  size: FastenerSpec["size"];
  /** Nominal thread diameter (mm). */
  thread: number;
  /** A screw's length, or a nut's height (mm). */
  long: number;
  at: Vector3;
  up: Vector3;
}

/** Where `nut` is on `screw`'s axis: how deep below the seat its two faces are
 * (mm), or null when it is not on the shank side of that axis. */
function onShank(screw: Placed, nut: Placed) {
  if (Math.abs(screw.up.dot(nut.up)) < PARALLEL_COS) return null;
  // The shank runs down the screw's own axis from its seat (a countersunk
  // head's top), and the length is measured from there.
  const depth = -nut.at.clone().sub(screw.at).dot(screw.up);
  const off = nut.at.clone().sub(screw.at).addScaledVector(screw.up, depth);
  if (off.length() >= Math.max(screw.thread, nut.thread) / 2) return null;
  const end = depth - nut.long * nut.up.dot(screw.up);
  const inner = Math.min(depth, end);
  return inner < -SAME_MM ? null : { inner, outer: Math.max(depth, end) };
}

/** A nut on a screw. */
interface OnScrew {
  screw: Placed;
  inner: number;
  outer: number;
  /** Their stack says so, not only where they are. */
  tagged: boolean;
}

/** The one screw `nut` is on by where it is, or null when that is not clear. */
function screwByPosition(
  nut: Placed,
  screws: readonly Placed[],
): OnScrew | null {
  const on = screws
    .flatMap((screw) => {
      const span = onShank(screw, nut);
      return span === null ? [] : [{ screw, ...span, tagged: false }];
    })
    .sort((a, b) => a.inner - b.inner);
  const [first, second] = on;
  if (first === undefined || first.screw.size !== nut.size) return null;
  if (first.inner > first.screw.long + PAST_TIP * nut.thread) return null;
  if (second === undefined) return first;
  if (second.inner - first.inner < SAME_MM) return null;
  if (on.slice(1).some(({ screw, outer }) => screw.long >= outer)) return null;
  // Another joint shares the line. A nut's seat faces the head it is pulled
  // against, so one that faces away from the nearest screw may be the other's.
  return first.screw.up.dot(nut.up) < 0 ? first : null;
}

/**
 * Every screw that ends before the outer face of a nut on it. A nut goes with
 * the screw of its stack, copy with copy. Without one on its line (it was put
 * on, or patterned, by itself) it is told by position: same thread, on the
 * shank side of the same axis, and no other screw nearer. When it is not clear
 * which screw a nut is on, nothing is said.
 */
export function shortScrews(
  mates: readonly Pick<MateResponse, "id" | "mate">[],
  instances: readonly InstanceResponse[],
  placed: readonly PlacedRow[],
  trees: Trees,
  catalog: FastenerCatalog,
  /** Joints that did not solve: what they hold is not where it should be. */
  unsolved: ReadonlySet<string> = new Set(),
): ShortScrews {
  const held = new Set(instances.flatMap((i) => (i.grounded ? [i.id] : [])));
  const adrift = new Set<string>();
  const stackOf = new Map<string, string>();
  const screwIn = new Map<string, string>();
  for (const { id, mate } of mates) {
    for (const end of mateInstanceIds(mate)) {
      held.add(end);
      if (unsolved.has(id)) adrift.add(end);
    }
    if (mate.type !== "joint" || mate.fastener == null) continue;
    const { stack_id, role } = mate.fastener;
    stackOf.set(mate.b.instance_id, stack_id);
    if (role === "screw") screwIn.set(stack_id, mate.b.instance_id);
  }

  const documentOf = new Map(instances.map((i) => [i.id, i.ref_document_id]));
  const screws: Placed[] = [];
  const nuts: Placed[] = [];
  /** Screws and nuts that are somewhere, but not where they are drawn. */
  const unknown = new Set<string>();
  const keyOf = (id: string, copy: string) => `${id}|${copy}`;
  for (const { instance_id, placement, pattern, mirror } of placed) {
    const id =
      pattern?.seed_instance_id ?? mirror?.seed_instance_id ?? instance_id;
    const copy = pattern
      ? `${pattern.pattern_id}:${pattern.index}`
      : (mirror?.mirror_id ?? "");
    if (mirror?.opposite_hand || adrift.has(id)) {
      unknown.add(keyOf(id, copy));
      continue;
    }
    const documentId = documentOf.get(id) ?? "";
    const spec = trees.get(documentId)?.fastener?.spec;
    // A loose one is not in any joint yet, wherever it was put down.
    if (spec === undefined || !held.has(id)) continue;
    const thread = catalog.holes.find(
      (row) => row.size === spec.size,
    )?.nominal_diameter_mm;
    const isNut = spec.kind === "hex_nut";
    const long = isNut
      ? catalog.types
          .find((type) => type.kind === spec.kind)
          ?.sizes.find((row) => row.size === spec.size)?.height_mm
      : spec.length_mm;
    if (thread === undefined || long == null) continue;
    const { position: p, orientation: q } = placement;
    (isNut ? nuts : screws).push({
      id,
      copy,
      documentId,
      size: spec.size,
      thread,
      long,
      at: new Vector3(p.x, p.y, p.z),
      up: new Vector3(0, 0, 1).applyQuaternion(
        new Quaternion(q.x, q.y, q.z, q.w).normalize(),
      ),
    });
  }

  const screwAt = new Map(screws.map((row) => [keyOf(row.id, row.copy), row]));
  const onScrew = new Map<Placed, OnScrew[]>();
  for (const nut of nuts) {
    const own = screwIn.get(stackOf.get(nut.id) ?? "");
    const key = own === undefined ? null : keyOf(own, nut.copy);
    if (key !== null && unknown.has(key)) continue;
    const screw = key === null ? undefined : screwAt.get(key);
    const span =
      screw === undefined || screw.size !== nut.size
        ? null
        : onShank(screw, nut);
    const found =
      screw !== undefined && span !== null
        ? { screw, ...span, tagged: true }
        : screwByPosition(nut, screws);
    if (found === null) continue;
    onScrew.set(found.screw, [...(onScrew.get(found.screw) ?? []), found]);
  }
  const byInstance = new Map<string, number>();
  const byDocument = new Map<string, number>();
  for (const [{ id, documentId, long, thread }, on] of onScrew) {
    // A jam nut sits against the first nut, or a washer on it. One farther
    // down belongs to something else.
    let outer: number | null = null;
    for (const nut of on.sort((a, b) => a.inner - b.inner)) {
      const apart = outer !== null && nut.inner > outer + thread / 2;
      if (apart && !nut.tagged) continue;
      outer = Math.max(outer ?? 0, nut.outer);
    }
    const missing = (outer ?? 0) - long;
    if (missing <= FLUSH_MM) continue;
    byInstance.set(id, Math.max(missing, byInstance.get(id) ?? 0));
    byDocument.set(
      documentId,
      Math.max(missing, byDocument.get(documentId) ?? 0),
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
    enabled: [...(trees?.values() ?? [])].some(
      (tree) => tree.fastener?.spec.kind === "hex_nut",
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
