/**
 * What an export of the sheet would leave off (DRAW-ERROR-PRINTS).
 *
 * A dimension that lost its reference has no number to print, and a view that
 * failed has no geometry. The sheet flags both on screen; neither the flag nor
 * its words ever print. So the export asks first, and this is the question.
 */
import type { ComposedSheet } from "../api/drawings";

const counted = (n: number, noun: string) =>
  `${n} ${noun}${n === 1 ? "" : "s"}`;

/** "2 dimensions and 1 view cannot be drawn.", or null when all of it prints. */
export function printGapReason(
  sheet: ComposedSheet | undefined,
): string | null {
  let dimensions = 0;
  let views = 0;
  for (const view of sheet?.views ?? []) {
    if (view.failed) views += 1;
    else {
      dimensions += (view.dimensions ?? []).filter(
        (dim) => dim.kind === "error",
      ).length;
    }
  }
  const parts = [
    ...(dimensions > 0 ? [counted(dimensions, "dimension")] : []),
    ...(views > 0 ? [counted(views, "view")] : []),
  ];
  return parts.length === 0 ? null : `${parts.join(" and ")} cannot be drawn.`;
}
