/**
 * The open pattern's viewport layer (CRAFT-11 + PATTERN-GRID): the ghosts and
 * gauges of a row, and the instance and axis-face marks of any pattern.
 *
 * Ghosts are the seed body's silhouette translated to each kept instance, so
 * they are drawn for rows and grids only; a ring's copies are rotated, which a
 * translated outline cannot show, so a ring is previewed by its marks.
 */
import { useMemo } from "react";
import type { BufferGeometry } from "three";

import type { Vec3 } from "../../api/parts";
import { occtToScene } from "../../measure/geometry";
import { sceneToOcctTuple } from "../../sketch/plane";
import { PatternGaugeLayer } from "../../viewport/PatternGaugeLayer";
import { PatternInstanceMarks } from "../../viewport/PatternInstanceMarks";
import type { PatternAnchor } from "../../viewport/patternAnchor";
import type { PatternPreviewState } from "../../viewport/patternGhost";
import type { PatternPicking } from "./usePatternPicking";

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

  return (
    <>
      {preview.ring === null && anchor !== null ? (
        <PatternGaugeLayer
          anchor={anchor}
          count={preview.count}
          spacingMm={preview.spacingMm}
          onCountChange={onCountChange}
          onSpacingChange={onSpacingChange}
          bodyGeometry={bodyGeometry}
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
