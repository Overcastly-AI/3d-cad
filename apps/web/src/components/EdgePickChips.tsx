/**
 * The fillet/chamfer SELECTION LIST: one chip per picked edge, named by its
 * curve and length in the document unit. A click on a chip removes that pick;
 * hovering one lights its edge in the viewport. Reads and writes the shared
 * edge-pick store, so the chips, the marks and the count can never disagree.
 */
import { formatLength, PickChips, type PickChip } from "@loft/design";
import { useMemo } from "react";

import type { EdgeSignature } from "../api/parts";
import { edgeSignatureKey } from "../features/edge";
import { useEdgePickStore } from "../features/edgePickStore";
import type { LengthUnit } from "@loft/design";

const CURVE: Record<EdgeSignature["curve"], string> = {
  line: "Line",
  circle: "Arc",
  other: "Curve",
};

/** "Line 20 mm" — what a chip says about one picked edge. */
export function edgeChipLabel(signature: EdgeSignature, unit: LengthUnit) {
  return `${CURVE[signature.curve]} ${formatLength(signature.length_mm, unit, {
    maxFractionDigits: 2,
  })}`;
}

export function EdgePickChips({
  unit,
  "data-testid": testId,
}: {
  unit: LengthUnit;
  "data-testid"?: string;
}) {
  const picked = useEdgePickStore((s) => s.picked);
  const overlay = useEdgePickStore((s) => s.overlay);
  const toggle = useEdgePickStore((s) => s.toggle);
  const setHoverEdge = useEdgePickStore((s) => s.setHoverEdge);

  const byKey = useMemo(
    () => new Map(picked.map((s) => [edgeSignatureKey(s), s])),
    [picked],
  );
  const chips = useMemo<PickChip[]>(
    () =>
      picked.map((s) => ({
        key: edgeSignatureKey(s),
        label: edgeChipLabel(s, unit),
      })),
    [picked, unit],
  );

  return (
    <PickChips
      label="Picked edges"
      chips={chips}
      data-testid={testId}
      onRemove={(key) => {
        const signature = byKey.get(key);
        if (signature !== undefined) toggle(signature);
        setHoverEdge(null);
      }}
      onHover={(key) => {
        if (key === null || overlay === null) {
          setHoverEdge(null);
          return;
        }
        const index = overlay.edges.findIndex(
          (edge) => edgeSignatureKey(edge.signature) === key,
        );
        setHoverEdge(index < 0 ? null : index);
      }}
    />
  );
}
