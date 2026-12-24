/**
 * The live preview of a component pattern, pure: the assembly's evaluate
 * request with the dialog's pattern in it, and the copies the server placed
 * for it. The server's answer is the only source of positions, so the preview
 * is what OK will store.
 */
import type {
  EvaluateAssemblyRequest,
  EvaluateAssemblyResult,
} from "../api/assemblies";
import type { ComponentPattern, PatternCount } from "../api/patterns";
import type { PreviewedPart } from "../viewport/PlacementPreviewLayer";
import type { InstanceGeometry } from "../viewport/useInstanceGeometries";

/** The unsaved pattern's id in a preview request; never stored. */
export const PREVIEW_PATTERN_ID = "00000000-0000-4000-8000-0000000c0b1e";

/** The stored world with `pattern` added, or in place of the edited one. */
export function patternPreviewRequest(
  base: EvaluateAssemblyRequest,
  pattern: ComponentPattern,
  patternId: string | null,
): EvaluateAssemblyRequest {
  const stored = base.patterns ?? [];
  const next = stored.some((p) => p.pattern_id === patternId)
    ? stored.map((p) => (p.pattern_id === patternId ? { ...p, pattern } : p))
    : [
        ...stored,
        {
          pattern_id: PREVIEW_PATTERN_ID,
          order_index:
            stored.reduce((max, p) => Math.max(max, p.order_index), 0) + 1,
          pattern,
        },
      ];
  return { ...base, patterns: next };
}

/** The copies `patternId` placed, with the meshes already on screen. */
export function previewedCopies(
  solved: EvaluateAssemblyResult,
  patternId: string,
  byMeshId: ReadonlyMap<string, InstanceGeometry>,
): PreviewedPart[] {
  return solved.instances.flatMap((row) => {
    if (row.pattern?.pattern_id !== patternId) return [];
    const geometry = byMeshId.get(row.part_mesh_glb_id ?? "");
    return geometry === undefined
      ? []
      : [{ id: row.instance_id, placement: row.placement, geometry }];
  });
}

/** How the solve resolved `patternId`: its count, or why it places nothing. */
export function patternStateOf(
  solved: EvaluateAssemblyResult,
  patternId: string,
): PatternCount | null {
  return solved.pattern_states?.find((s) => s.pattern_id === patternId) ?? null;
}
