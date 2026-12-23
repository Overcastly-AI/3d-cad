/**
 * What a picked edge is CALLED in the Fillet and Chamfer dialogs: "Edge 37 ·
 * 76 mm · concave", "+5 tangent" beside it when the blend runs on. The number
 * is the one the viewport's marks and Select Other use for the same edge, so
 * the list, the marks and an error all name one edge one way.
 */
import { formatLength, type LengthUnit } from "@loft/design";

import type { PreviewEdge } from "../api/edgePreview";
import type { EdgeSignature } from "../api/parts";
import type { BlendPreviewFailure } from "./blendPreviewStore";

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

/**
 * Why the previewed blend cannot be built, naming the edges at fault: the
 * picked ones by their number, a rule's by how many (the view marks them).
 */
export function blendFailureText(
  failure: BlendPreviewFailure,
  context: {
    /** Failing picks, "Edge 78" each. */
    picked: readonly string[];
    /** How many edges the selection takes. */
    of: number;
    chamfer: boolean;
    unit: LengthUnit;
  },
): string {
  const { picked, of, chamfer, unit } = context;
  const count = failure.edges.length;
  if (count === 0) return failure.message;
  const which =
    picked.length > 0
      ? edgesInWords(picked)
      : `${count} of the ${of} edges (marked in the view)`;
  const { sizeMm, sizeFit = "unrelated", together = false } = failure;
  if (sizeMm === undefined || sizeFit === "unrelated") {
    const verb = chamfer ? "beveled" : "rounded";
    return `${which} cannot be ${verb}${together ? " together" : ""}. ${failure.message}`;
  }
  const size = formatLength(sizeMm, unit, { maxFractionDigits: 4 });
  const noun = chamfer ? "distance" : "radius";
  const smaller = `Try a smaller ${noun}`;
  // No one edge is to blame: each of them takes this size on its own.
  if (together) {
    return sizeFit === "too_large"
      ? `${which} don't fit together at the ${size} ${noun}. ${smaller}.`
      : `${which} may not fit together at the ${size} ${noun}. ${smaller} or other edges.`;
  }
  const beside = which.replace(/^E/, "e");
  return sizeFit === "too_large"
    ? `The ${size} ${noun} doesn't fit next to ${beside}. ${smaller}.`
    : `The ${size} ${noun} may not fit next to ${beside}. ${smaller} or other edges.`;
}
