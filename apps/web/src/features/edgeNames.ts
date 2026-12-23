/**
 * What a picked edge is CALLED in the Fillet and Chamfer dialogs: "Edge 37 ·
 * 76 mm · concave", "+5 tangent" beside it when the blend runs on. The number
 * is the one the viewport's marks and Select Other use for the same edge, so
 * the list, the marks and an error all name one edge one way.
 */
import { formatLength, type LengthUnit } from "@loft/design";

import type { PreviewEdge } from "../api/edgePreview";
import type { EdgeSignature } from "../api/parts";

/** What the edge preview knows about one pick. */
export interface PickFacts {
  corner: PreviewEdge["corner"];
  /** Edges the blend takes with this one along its tangent chain. */
  tangent: number;
}

/** Facts per pick position, from the edge preview of the same pick list. */
export function pickFacts(
  edges: readonly PreviewEdge[],
): Map<number, PickFacts> {
  const out = new Map<number, PickFacts>();
  for (const edge of edges) {
    if (typeof edge.pick === "number" && edge.is_pick === true) {
      out.set(edge.pick, { corner: edge.corner, tangent: 0 });
    }
  }
  for (const edge of edges) {
    if (typeof edge.pick !== "number" || edge.is_pick === true) continue;
    const facts = out.get(edge.pick);
    if (facts !== undefined) facts.tangent += 1;
  }
  return out;
}

const CURVE: Record<EdgeSignature["curve"], string> = {
  line: "",
  circle: "arc ",
  other: "curve ",
};

/** The number the viewport calls overlay edge `index` by. */
export function edgeNumberName(index: number | undefined): string {
  return index === undefined ? "Edge" : `Edge ${index + 1}`;
}

export function pickedEdgeName(
  signature: EdgeSignature,
  index: number | undefined,
  corner: PreviewEdge["corner"] | undefined,
  unit: LengthUnit,
): string {
  const length = formatLength(signature.length_mm, unit, {
    maxFractionDigits: 2,
  });
  const parts = [
    edgeNumberName(index),
    `${CURVE[signature.curve]}${length}`,
    // "other" is an edge with no corner to round; nothing useful to say.
    ...(corner === undefined || corner === "other" ? [] : [corner]),
  ];
  return parts.join(" · ");
}

/** "Edge 3", "Edges 3 and 7", "Edges 3, 7 and 9". */
export function edgesInWords(names: readonly string[]): string {
  const numbers = names.map((name) => name.replace(/^Edge /, ""));
  if (numbers.length <= 1) return names[0] ?? "";
  return `Edges ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1) ?? ""}`;
}
