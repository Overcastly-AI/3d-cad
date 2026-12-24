/**
 * The open pattern's viewport layer (CRAFT-11 + PATTERN-GRID): the ghosts and
 * gauges of a row, and the instance and axis-face marks of any pattern.
 *
 * A pattern of features ghosts those features alone, in a row, a grid or a
 * ring (`FeatureGhosts`). A pattern of the whole body ghosts the body's
 * silhouette translated to each kept instance, so rows and grids only: a ring's
 * copies are rotated, which a translated outline cannot show, and its marks
 * preview it.
 */
import { useMemo } from "react";
import { MathUtils, Matrix4, Vector3, type BufferGeometry } from "three";

import type { Vec3 } from "../../api/parts";
import type { InstancePlacement } from "../../features/patternGrid";
import { occtToScene } from "../../measure/geometry";
import { sceneToOcctTuple } from "../../sketch/plane";
import { PatternGaugeLayer } from "../../viewport/PatternGaugeLayer";
import { FeatureGhosts } from "../../viewport/FeatureGhosts";
import { faceCount } from "../../viewport/glbGeometry";
import {
  PatternInstanceMarks,
  previewInstances,
} from "../../viewport/PatternInstanceMarks";
import type { PatternAnchor } from "../../viewport/patternAnchor";
import type { PatternPreviewState } from "../../viewport/patternGhost";
import type { PatternPicking } from "./usePatternPicking";

/** A copy's placement as a scene transform: a shift, or a turn on the axis. */
export function placeMatrix(
  { ring }: Pick<PatternPreviewState, "ring">,
  place: InstancePlacement,
): Matrix4 {
  if (ring === null)
    return new Matrix4().makeTranslation(...occtToScene(place.offset));
  const axis = new Vector3(...occtToScene(ring.direction)).normalize();
  const [x, y, z] = occtToScene(ring.point);
  return new Matrix4()
    .makeTranslation(x, y, z)
    .multiply(
      new Matrix4().makeRotationAxis(axis, MathUtils.degToRad(place.angleDeg)),
    )
    .multiply(new Matrix4().makeTranslation(-x, -y, -z));
}

export function PatternPreviewLayer({
  preview,
  anchor,
  bodyGeometry,
  picking,
  onCountChange,
  onSpacingChange,
}: {
  preview: PatternPreviewState;
  anchor: PatternAnchor | null;
  bodyGeometry: BufferGeometry | null;
  picking: PatternPicking;
  onCountChange: (count: number) => void;
  onSpacingChange: (mm: number) => void;
}) {
  // The seed's centre in the kernel frame: the scoped faces' centre where the
  // pattern names features, else the drawn body's box centre.
  const seedAt = useMemo<Vec3 | null>(() => {
    if (picking.seedCentre !== null) return picking.seedCentre;
    const box = bodyGeometry?.boundingBox ?? null;
    if (box === null) return null;
    const [x, y, z] = sceneToOcctTuple([
      (box.min.x + box.max.x) / 2,
      (box.min.y + box.max.y) / 2,
      (box.min.z + box.max.z) / 2,
    ]);
    return { x, y, z };
  }, [picking.seedCentre, bodyGeometry]);

  const ghostOffsets = useMemo(
    () =>
      preview.instances
        .filter((p) => !p.skipped)
        .map((p) => occtToScene(p.offset)),
    [preview.instances],
  );

  // Where each kept copy of the features goes, in the scene frame.
  const { ghostFaces } = picking;
  const places = useMemo(
    () =>
      ghostFaces === null || seedAt === null
        ? []
        : previewInstances(preview, seedAt)
            .filter((p) => !p.skipped)
            .map((p) => placeMatrix(preview, p)),
    [ghostFaces, preview, seedAt],
  );
  // The faces are named by ordinal, so they must be this mesh's own.
  const drawn =
    ghostFaces !== null &&
    bodyGeometry !== null &&
    faceCount(bodyGeometry) === ghostFaces.faceCount;

  return (
    <>
      {drawn ? (
        <FeatureGhosts
          geometry={bodyGeometry}
          faces={ghostFaces}
          places={places}
        />
      ) : null}
      {preview.ring === null && anchor !== null ? (
        <PatternGaugeLayer
          anchor={anchor}
          count={preview.count}
          spacingMm={preview.spacingMm}
          onCountChange={onCountChange}
          onSpacingChange={onSpacingChange}
          bodyGeometry={ghostFaces === null ? bodyGeometry : null}
          instanceOffsets={ghostOffsets}
          gauges={preview.gauges}
        />
      ) : null}
      {seedAt === null ? null : (
        <PatternInstanceMarks
          preview={preview}
          seedAt={seedAt}
          onToggle={picking.toggleSkip}
          axisFaces={picking.axisFaces}
          onPickAxisFace={picking.pickAxisFace}
        />
      )}
    </>
  );
}
