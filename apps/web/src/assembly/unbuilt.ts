/** What an assembly's or a component's numbers leave out, said beside them. */
import type { InstancePlacementResult } from "../api/assemblies";

type Row = Pick<InstancePlacementResult, "error" | "incomplete" | "properties">;

const parts = (count: number) => (count === 1 ? "part" : `${count} parts`);

/**
 * The note for the numbers added up from *rows*, or null when they are whole.
 * A row with no properties added nothing; one marked `incomplete` added a body
 * without the features that failed. Pass *single* for one part's own numbers.
 */
export function withoutNote(
  rows: readonly Row[],
  { single = false } = {},
): string | null {
  const built = rows.filter((row) => row.properties);
  const missing = rows.length - built.length;
  const short = built.filter((row) => row.incomplete || row.error).length;
  if (rows.length > 0 && built.length === 0) {
    return single
      ? "No mass or size: this part did not build."
      : "No mass or volume: none of its parts built.";
  }
  if (single) {
    return short > 0 ? "Without the features that did not build." : null;
  }
  const left = [
    ...(missing > 0 ? [`the ${parts(missing)} that did not build`] : []),
    ...(short > 0
      ? [
          `the features that did not build in ${short === 1 ? "one part" : parts(short)}`,
        ]
      : []),
  ];
  return left.length > 0 ? `Without ${left.join(", or ")}.` : null;
}
