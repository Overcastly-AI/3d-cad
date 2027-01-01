/**
 * The model's vertices, offered while a "To" hole picks the one it ends at
 * (HOLE-DRILL-POINT). The same targets and marks a 3D sketch point snaps to, so a
 * vertex is named the same way: one end of a model edge.
 */
import { PickNode } from "@loft/design";
import { useMemo } from "react";

import type { OverlayEdge } from "../api/measure";
import { vertexTargets } from "../features/sketch3dSnaps";
import { formatVec3Mm, occtToScene } from "../measure/geometry";
import { ANNOTATION_LAYER } from "./instruments";
import { PickMark } from "./PickMark";

export interface HoleVertexLayerProps {
  /** The body's edges, or null until they are read. */
  edges: readonly OverlayEdge[] | null;
  onPick: (edge: OverlayEdge["signature"], end: "a" | "b") => void;
}

export function HoleVertexLayer({ edges, onPick }: HoleVertexLayerProps) {
  const targets = useMemo(() => vertexTargets(edges ?? []), [edges]);
  return (
    <group userData={ANNOTATION_LAYER}>
      {targets.map(({ index, end, position, signature }) => (
        <PickMark
          key={`${index}-${end}`}
          position={occtToScene(position)}
          zIndexRange={[34, 16]}
        >
          <PickNode
            shape="vertex"
            recede
            data-testid={`hole-to-vertex-${index}-${end}`}
            aria-label={`Drill to the vertex at ${formatVec3Mm(position)} millimeters`}
            onClick={() => onPick(signature, end)}
          />
        </PickMark>
      ))}
    </group>
  );
}
