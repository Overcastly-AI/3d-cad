/**
 * One-click edits of a part's feature tree: its row menus, a rename, a drag, the
 * rollback bar. Never over what another window did to the same thing
 * (`lib/saveEdit.ts`).
 */
import type { QueryClient } from "@tanstack/react-query";

import {
  type FeatureResponse,
  type FeatureTreeResponse,
  fetchFeatureTree,
} from "../../api/parts";
import { type EditOf, sameValue, saveEdit } from "../../lib/saveEdit";

export type TreeEdit = EditOf<FeatureTreeResponse>;

const featureIn = (tree: FeatureTreeResponse, id: string) =>
  tree.features.find((row) => row.id === id);

export const featureRename = (
  { id }: FeatureResponse,
  name: string,
): TreeEdit => ({
  what: "This name",
  of: (tree) => featureIn(tree, id)?.name,
  done: (tree) => featureIn(tree, id)?.name === name,
});

export const featureSuppression = (
  { id, name }: FeatureResponse,
  suppressed: boolean,
): TreeEdit => {
  const of = (tree: FeatureTreeResponse) => {
    const row = featureIn(tree, id);
    return row === undefined ? null : (row.feature.suppressed ?? false);
  };
  return { what: name, of, done: (tree) => of(tree) === suppressed };
};

/** A boolean's separate pieces become one body. */
export const keptAsOne = ({ id, name }: FeatureResponse): TreeEdit => {
  const of = (tree: FeatureTreeResponse) => {
    const feature = featureIn(tree, id)?.feature;
    return feature?.type === "boolean"
      ? (feature.params.allow_disjoint ?? false)
      : null;
  };
  return { what: name, of, done: (tree) => of(tree) === true };
};

export const featureRemoval = ({ id, name }: FeatureResponse): TreeEdit => ({
  what: name,
  of: (tree) => featureIn(tree, id)?.feature,
  done: (tree) => featureIn(tree, id) === undefined,
});

/** An order is the whole tree's, so it holds only for the order it was made on. */
export const featureOrder = (order: readonly string[]): TreeEdit => {
  const of = (tree: FeatureTreeResponse) => tree.features.map((row) => row.id);
  return {
    what: "The order",
    of,
    done: (tree) => sameValue(of(tree), order),
    message:
      "The features changed in another window, so nothing was moved. Check the tree, then move it again.",
  };
};

export const barMove = (to: string | null): TreeEdit => {
  const of = (tree: FeatureTreeResponse) => tree.rollback_feature_id ?? null;
  return { what: "The rollback bar", of, done: (tree) => of(tree) === to };
};

/** Send *edit*, made on *shown* (the tree on screen unless it says otherwise).
 * Answers the version it left the tree at. */
export async function saveTreeEdit(
  partId: string,
  queryClient: QueryClient,
  edit: TreeEdit,
  send: (
    version: number,
    tree: FeatureTreeResponse,
  ) => Promise<{ tree_version: number }>,
  shownIn: (tree: FeatureTreeResponse) => FeatureTreeResponse = (tree) => tree,
  readFirst = false,
): Promise<number> {
  const current =
    queryClient.getQueryData<FeatureTreeResponse>(["features", partId]) ??
    (await fetchFeatureTree(partId));
  const reply = await saveEdit<FeatureTreeResponse, { tree_version: number }>({
    doc: partId,
    edit,
    shown: shownIn(current),
    current,
    readFirst,
    version: current.tree_version,
    versionOf: (tree) => tree.tree_version,
    fetch: () => fetchFeatureTree(partId),
    send,
    landed: (tree) => tree,
  });
  return reply.tree_version;
}

/** The tree as it was when *feature* was read. */
export const withFeature =
  (feature: FeatureResponse) =>
  (tree: FeatureTreeResponse): FeatureTreeResponse => ({
    ...tree,
    features: tree.features.some((row) => row.id === feature.id)
      ? tree.features.map((row) => (row.id === feature.id ? feature : row))
      : [...tree.features, feature],
  });
