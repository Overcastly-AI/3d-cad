/**
 * The fasteners an open insert dialog would add, at the poses the server
 * solved for them. Drawn in the selection's brass, and with no pointer
 * handler, so a head never covers the rim under it from the next pick.
 */
import { placementToScene } from "../assembly/placement";
import type { PreviewedFastener } from "../assembly/useFastenerInsert";
import { InstanceMesh } from "./InstanceMesh";

export function FastenerPreviewLayer({
  fasteners,
}: {
  fasteners: readonly PreviewedFastener[];
}) {
  return (
    <>
      {fasteners.map((fastener) => (
        <InstanceMesh
          key={fastener.id}
          geometry={fastener.geometry}
          transform={placementToScene(fastener.placement)}
          selected
          reducedMotion
        />
      ))}
    </>
  );
}
