/** One component's own mass, volume and size, from the assembly's result. */
import type {
  EvaluateAssemblyResult,
  InstancePlacementResult,
  InstanceResponse,
} from "../api/assemblies";
import type { ShapeProperties } from "../api/tessellate";
import { withoutNote } from "./unbuilt";

export interface ComponentNumbers {
  /** Null while any part in it has no material: a partial sum would look whole. */
  massG: number | null;
  volume: number | null;
  /** A part's own box; a sub-assembly's is not reported. */
  box: ShapeProperties["bounding_box"] | null;
  /** What did not build, so is not in them. */
  without: string | null;
  /** The part's mesh: a new one may have other bodies. */
  meshGlbId: string | null;
}

export function componentNumbers(
  instance: InstanceResponse,
  evaluation: EvaluateAssemblyResult | undefined,
): ComponentNumbers {
  const nested = instance.ref_document_kind === "assembly";
  // Copies made by this assembly's patterns and mirrors are not this component.
  const rows = (evaluation?.instances ?? []).filter(
    (row) =>
      row.pattern == null &&
      row.mirror == null &&
      (nested
        ? row.path?.[0] === instance.id
        : row.instance_id === instance.id),
  );
  return innerNumbers(rows, { single: !nested });
}

/** The same of what was solved for one: a part, or all that is in it. */
export function innerNumbers(
  rows: readonly InstancePlacementResult[],
  { single }: { single: boolean },
): ComponentNumbers {
  const built = rows.flatMap((row) => (row.properties ? [row.properties] : []));
  const without = withoutNote(rows, { single });
  const meshGlbId = single ? (rows[0]?.part_mesh_glb_id ?? null) : null;
  if (built.length === 0) {
    return { massG: null, volume: null, box: null, without, meshGlbId };
  }
  const sum = (values: (number | null | undefined)[]) =>
    values.reduce<number | null>(
      (total, value) =>
        total === null || value == null ? null : total + value,
      0,
    );
  return {
    massG: sum(built.map((one) => one.mass_g)),
    volume: sum(built.map((one) => one.volume)),
    box: single ? (built[0]?.bounding_box ?? null) : null,
    without,
    meshGlbId,
  };
}
