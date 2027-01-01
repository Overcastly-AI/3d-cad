/**
 * What the part browser lists, worked out from the feature tree
 * (docs/design/workspace-redesign/README.md): which sketch sits under which
 * feature, how many features use a sketch, what a search or a filter keeps,
 * and the new build order when a row moves. No React, so it is unit-tested.
 */
import type { FeatureResponse } from "../api/parts";
import { featureReferenceIds } from "../components/featureOrder";

/** One feature's place in the browser. */
export interface FeatureRowPlace {
  readonly feature: FeatureResponse;
  /** 0-based build order: the number in `feature-select-<n>`. */
  readonly index: number;
  /** The feature this sketch sits under, or null for a row of its own. */
  readonly ownerId: string | null;
  /** The sketches that sit under this feature, in build order. */
  readonly sketches: readonly FeatureResponse[];
  /** Every feature that refers to this one, in build order. */
  readonly users: readonly string[];
}

export function isSketch(feature: FeatureResponse): boolean {
  return (
    feature.feature.type === "sketch" || feature.feature.type === "sketch_3d"
  );
}

/** Who refers to each feature, by id, in build order. */
export function featureUsers(
  features: readonly FeatureResponse[],
): ReadonlyMap<string, readonly string[]> {
  const known = new Set(features.map((feature) => feature.id));
  const users = new Map<string, string[]>();
  for (const feature of features) {
    for (const id of featureReferenceIds(feature)) {
      if (!known.has(id)) continue;
      const list = users.get(id);
      if (list === undefined) users.set(id, [feature.id]);
      else list.push(feature.id);
    }
  }
  return users;
}

/**
 * The Features rows, top to bottom. A sketch sits under the one feature that
 * uses it (SolidWorks). It keeps a row of its own in build order when it is
 * used twice or not at all, when its one user is another sketch, and when the
 * timeline is rolled back to between the two, where nothing uses it yet.
 *
 * @param lastBuilt index of the last feature before the roll-back point
 */
export function featureRows(
  features: readonly FeatureResponse[],
  lastBuilt: number,
): FeatureRowPlace[] {
  const users = featureUsers(features);
  const indexById = new Map(features.map((feature, i) => [feature.id, i]));
  const ownerOf = (feature: FeatureResponse, index: number): string | null => {
    if (!isSketch(feature)) return null;
    const by = users.get(feature.id) ?? [];
    const only = by[0];
    if (only === undefined || by.length !== 1) return null;
    const at = indexById.get(only) ?? -1;
    const user = features[at];
    if (user === undefined || isSketch(user)) return null;
    return index > lastBuilt === at > lastBuilt ? only : null;
  };
  const owners = features.map(ownerOf);
  const under = new Map<string, FeatureResponse[]>();
  features.forEach((feature, index) => {
    const owner = owners[index];
    if (owner == null) return;
    const list = under.get(owner);
    if (list === undefined) under.set(owner, [feature]);
    else list.push(feature);
  });
  const place = (feature: FeatureResponse, ownerId: string | null) => ({
    feature,
    index: indexById.get(feature.id) ?? -1,
    ownerId,
    sketches: under.get(feature.id) ?? [],
    users: users.get(feature.id) ?? [],
  });
  const rows: FeatureRowPlace[] = [];
  features.forEach((feature, index) => {
    if (owners[index] !== null) return;
    rows.push(place(feature, null));
    for (const sketch of under.get(feature.id) ?? []) {
      rows.push(place(sketch, feature.id));
    }
  });
  return rows;
}

// --- SEARCH AND FILTER -------------------------------------------------------

/** The kinds the filter button offers. */
export type BrowserFilter =
  "all" | "sketches" | "planes" | "wrong" | "suppressed" | "hidden";

export const FILTER_LABEL: Record<BrowserFilter, string> = {
  all: "Everything",
  sketches: "Sketches",
  planes: "Planes",
  wrong: "Not built",
  suppressed: "Suppressed",
  hidden: "Hidden bodies",
};

/** True when every word typed is somewhere in the name or the kind. */
export function matchesSearch(
  query: string,
  ...texts: readonly string[]
): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = texts.join(" ").toLowerCase();
  return words.every((word) => text.includes(word));
}

/**
 * The rows a search keeps: the ones that match, and the feature a matching
 * sketch sits under, so the reader still sees where it is.
 */
export function keptRows(
  rows: readonly FeatureRowPlace[],
  matches: (row: FeatureRowPlace) => boolean,
): { ids: ReadonlySet<string>; opened: ReadonlySet<string>; count: number } {
  const ids = new Set<string>();
  const opened = new Set<string>();
  let count = 0;
  for (const row of rows) {
    if (!matches(row)) continue;
    count += 1;
    ids.add(row.feature.id);
    if (row.ownerId !== null) {
      ids.add(row.ownerId);
      opened.add(row.ownerId);
    }
  }
  return { ids, opened, count };
}

// --- MOVING A ROW ------------------------------------------------------------

/** The rows that can move: every one that is not under another. */
export function movableRows(
  rows: readonly FeatureRowPlace[],
): FeatureRowPlace[] {
  return rows.filter((row) => row.ownerId === null);
}

/**
 * The steps the timeline marks: no sketch that is under a feature. Nested as if
 * all were built, so rolling back never adds or takes a step.
 */
export function timelineRows(
  features: readonly FeatureResponse[],
): FeatureRowPlace[] {
  return movableRows(featureRows(features, features.length - 1));
}

/**
 * The build order with row `from` moved to where row `to` is. A feature takes
 * the sketches under it along, so they still sit under it afterwards, and no
 * other row changes its place. It lands directly before or after the target
 * feature itself, never beside the target's sketch: that sketch can be built
 * far above, with other rows between the two.
 */
export function movedRowOrder(
  features: readonly FeatureResponse[],
  rows: readonly FeatureRowPlace[],
  from: number,
  to: number,
): FeatureResponse[] {
  const moved = rows[from];
  const target = rows[to];
  if (moved === undefined || target === undefined || from === to) {
    return [...features];
  }
  const block = new Set([
    moved.feature.id,
    ...moved.sketches.map((sketch) => sketch.id),
  ]);
  // Going down, a sketch listed further down still can be built in between and
  // drawn on what moves. Its row is below either way, so it stays behind it.
  const behind = new Set(
    rows
      .slice(Math.max(from, to) + 1)
      .flatMap((row) => row.sketches)
      .filter((sketch) =>
        featureReferenceIds(sketch).some((id) => block.has(id)),
      )
      .map((sketch) => sketch.id),
  );
  const seat = features.findIndex(
    (feature) => feature.id === target.feature.id,
  );
  const at = to < from ? seat : seat + 1;
  const stays = (feature: FeatureResponse, index: number) =>
    !block.has(feature.id) && !(index < at && behind.has(feature.id));
  return [
    ...features.filter((feature, i) => i < at && stays(feature, i)),
    ...features.filter((feature) => block.has(feature.id)),
    ...features.filter((feature, i) => i < at && behind.has(feature.id)),
    ...features.filter((feature, i) => i >= at && stays(feature, i)),
  ];
}
