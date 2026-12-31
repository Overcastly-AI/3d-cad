import type { FeatureRowPlace } from "../../features/partBrowser";

/**
 * Between which places a step can go: after the last step it is built on and
 * before the first one built on it. The first and last such place, both
 * included; the step's own place is always one.
 */
export function openRange(
  rows: readonly FeatureRowPlace[],
  from: number,
): { first: number; last: number } {
  const idsOf = ({ feature, sketches }: FeatureRowPlace) => [
    feature.id,
    ...sketches.map((sketch) => sketch.id),
  ];
  const moved = rows[from];
  if (moved === undefined) return { first: 0, last: rows.length - 1 };
  const mine = new Set(idsOf(moved));
  const users = new Set(moved.users);
  let first = 0;
  let last = rows.length - 1;
  rows.forEach((row, at) => {
    if (at < from && row.users.some((id) => mine.has(id))) first = at + 1;
    if (at > from && at <= last && idsOf(row).some((id) => users.has(id)))
      last = at - 1;
  });
  return { first, last };
}
