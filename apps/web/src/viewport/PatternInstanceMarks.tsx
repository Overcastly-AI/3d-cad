/**
 * The pattern's instance marks and axis-face marks (PATTERN-GRID).
 *
 * One `PickNode` stands on every instance the open pattern places (not the
 * seed): clicking it skips that instance, clicking again restores it, which is
 * SolidWorks' Instances to Skip and Fusion's click-to-suppress in the preview.
 * A skipped mark reads pressed. While the circular axis pick is armed, a
 * centre mark stands on every cylindrical face, and clicking one turns the
 * ring about that face's axis.
 *
 * Presentational: positions arrive in the kernel frame and are converted here;
 * the parent owns the skip list and the pick.
 */
import { PickNode } from "@loft/design";
import { useMemo } from "react";

import type { OverlayFace, Vec3 } from "../api/parts";
import {
  circularInstances,
  type InstancePlacement,
} from "../features/patternGrid";
import { occtToScene } from "../measure/geometry";
import type { PatternPreviewState } from "./patternGhost";
import { PickMark } from "./PickMark";
import { useViewportPickStamp } from "./pickStamp";

export interface PatternInstanceMarksProps {
  preview: PatternPreviewState;
  /** Where the seed sits (kernel mm): the scoped faces' centre, else the body's. */
  seedAt: Vec3;
  onToggle: (i: number, j: number) => void;
  /** Cylindrical faces offered as the axis while that pick is armed. */
  axisFaces: readonly { face: OverlayFace; at: Vec3; diameterMm: number }[];
  onPickAxisFace: (face: OverlayFace) => void;
}

/** The instances the preview places, ring or grid, in the kernel frame. */
export function previewInstances(
  preview: PatternPreviewState,
  seedAt: Vec3,
): InstancePlacement[] {
  const ring = preview.ring;
  if (ring === null) return preview.instances;
  return (
    circularInstances(
      ring.point,
      ring.direction,
      ring.angleDeg,
      ring.count,
      seedAt,
      preview.skip,
    ) ?? []
  );
}

function label(p: InstancePlacement): string {
  return p.j === 0 ? `${p.i}` : `${p.i}, ${p.j}`;
}

export function PatternInstanceMarks({
  preview,
  seedAt,
  onToggle,
  axisFaces,
  onPickAxisFace,
}: PatternInstanceMarksProps) {
  const instances = useMemo(
    () => previewInstances(preview, seedAt),
    [preview, seedAt],
  );
  useViewportPickStamp("patternInstanceMarks", instances.length);
  useViewportPickStamp(
    "patternSkippedMarks",
    instances.filter((p) => p.skipped).length,
  );
  return (
    <group name="pattern-instance-marks">
      {instances.map((p) => (
        <PickMark
          key={`pi${p.i},${p.j}`}
          position={occtToScene({
            x: seedAt.x + p.offset.x,
            y: seedAt.y + p.offset.y,
            z: seedAt.z + p.offset.z,
          })}
          zIndexRange={[36, 18]}
        >
          <PickNode
            shape="face"
            selected={p.skipped}
            data-testid={`pattern-instance-${p.i}-${p.j}`}
            aria-label={
              p.skipped
                ? `Restore instance ${label(p)}`
                : `Skip instance ${label(p)}`
            }
            onClick={() => onToggle(p.i, p.j)}
          />
        </PickMark>
      ))}
      {axisFaces.map(({ face, at, diameterMm }) => (
        <PickMark
          key={`pa${face.index}`}
          position={occtToScene(at)}
          zIndexRange={[36, 18]}
        >
          <PickNode
            shape="center"
            data-testid={`pattern-axis-face-${face.index}`}
            aria-label={`Turn about the axis of the Ø${Number(diameterMm.toFixed(3))} cylindrical face`}
            onClick={() => onPickAxisFace(face)}
          />
        </PickMark>
      ))}
    </group>
  );
}
