/**
 * "Line 20 mm": an edge by its curve and length in the document unit, as
 * Select Other lists the edges under the cursor.
 */
import { formatLength, type LengthUnit } from "@loft/design";

import type { EdgeSignature } from "../api/parts";

const CURVE: Record<EdgeSignature["curve"], string> = {
  line: "Line",
  circle: "Arc",
  other: "Curve",
};

export function edgeChipLabel(signature: EdgeSignature, unit: LengthUnit) {
  return `${CURVE[signature.curve]} ${formatLength(signature.length_mm, unit, {
    maxFractionDigits: 2,
  })}`;
}
