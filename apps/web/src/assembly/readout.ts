/**
 * Assembly title-block readouts — the pure projection the {@link
 * AssemblyInspector} renders, kept out of the component so the unit conversion
 * is testable without a DOM (the same split the extrude form uses).
 *
 * FINDINGS burn-down 2026-07-25 #7: the assembly panel had been left behind by
 * FINDINGS #17 (unit-aware readouts) — it printed raw mm³/mm²/mm while the
 * identical part panel honoured the document unit, so one product spoke two
 * conventions. Storage is canonical mm forever; the conversion happens here, at
 * the display boundary, through the SAME `lib/format` seam the part inspector
 * uses.
 */
import {
  readoutUnit,
  areaUnitLabel,
  type NumberFormat,
  type LengthUnit,
  volumeUnitLabel,
} from "@loft/design";

import type { EvaluateAssemblyResult } from "../api/assemblies";
import {
  exactExtents,
  exactVec3,
  formatArea,
  formatExtents,
  formatVec3,
  formatVolume,
} from "../lib/format";

/** Shown wherever the solve has not produced a number yet. */
export const EM_DASH = "—";

/** Every combined-mass / bounding-box cell of the assembly title block. */
export interface AssemblyReadout {
  volume: string;
  volumeUnit: string;
  area: string;
  areaUnit: string;
  centroid: string;
  extents: string;
  /** Label for the length-valued cells (centroid, extents). */
  lengthUnit: string;
  /** What a rounded cell is exactly, for its tooltip. */
  exactCentroid: string | undefined;
  exactExtents: string | undefined;
}

/** Project an evaluation (or nothing yet) into display strings in `unit`. */
export function assemblyReadout(
  evaluation: EvaluateAssemblyResult | undefined,
  unit: LengthUnit,
  places?: NumberFormat,
): AssemblyReadout {
  const props = evaluation?.properties ?? null;
  const bbox = evaluation?.bounding_box ?? null;
  return {
    volume: props ? formatVolume(props.volume, unit, places) : EM_DASH,
    volumeUnit: volumeUnitLabel(unit),
    area: props ? formatArea(props.surface_area, unit, places) : EM_DASH,
    areaUnit: areaUnitLabel(unit),
    centroid: props ? formatVec3(props.centroid, unit, places) : EM_DASH,
    extents: bbox ? formatExtents(bbox.min, bbox.max, unit, places) : EM_DASH,
    lengthUnit: readoutUnit(unit, places),
    exactCentroid:
      props && places ? exactVec3(props.centroid, unit, places) : undefined,
    exactExtents: bbox && places ? exactExtents(bbox, unit, places) : undefined,
  };
}
