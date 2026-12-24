/**
 * The parts an open dialog would add (fasteners in holes, a pattern's copies),
 * at the poses the server solved for them. Drawn in the selection's brass, and
 * with no pointer handler, so a head never covers the rim under it from the
 * next pick.
 */
import { type Placement, placementToScene } from "../assembly/placement";
import { InstanceMesh } from "./InstanceMesh";
import { useViewportPickStamp } from "./pickStamp";
import type { InstanceGeometry } from "./useInstanceGeometries";

export interface PreviewedPart {
  id: string;
  placement: Placement;
  geometry: InstanceGeometry;
}

export function PlacementPreviewLayer({
  parts,
}: {
  parts: readonly PreviewedPart[];
}) {
  // QA hook: where the previewed parts are drawn (kernel mm).
  useViewportPickStamp(
    "placementPreview",
    parts.length === 0
      ? null
      : parts
          .map(({ placement: { position: p } }) =>
            [p.x, p.y, p.z].map((n) => n.toFixed(3)).join(","),
          )
          .join(";"),
  );
  return (
    <>
      {parts.map((part) => (
        <InstanceMesh
          key={part.id}
          geometry={part.geometry}
          transform={placementToScene(part.placement)}
          selected
          reducedMotion
        />
      ))}
    </>
  );
}
