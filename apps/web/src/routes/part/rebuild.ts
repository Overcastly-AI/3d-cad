/**
 * When the part is rebuilt: once per stored change, asked for as soon as the
 * save is answered. The result is kept under the version it was asked at, so an
 * older one can never take the place of a newer one: the page draws only the
 * version its tree is at.
 *
 * ONE RULE FOR LINKS. A link into an assembly gets a new value without a new
 * version, from this window's check or another's. So a build is kept under the
 * link values of the tree it is shown with, and a part with links is built only
 * after that tree was read: the build then used those values or newer ones. If
 * newer, the next read of the tree says so, and asks for a build of its own.
 * For the same reason a build is forgotten once the tree has other values: a
 * link that moves back is built again.
 */
import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { useEffect } from "react";

import {
  evaluatePart,
  type EvaluateTreeResult,
  type FeatureTreeResponse,
} from "../../api/parts";
import { geometryRetry, geometryRetryDelay } from "../../api/geometryBusy";
import { linkValues } from "../../features/linkValues";

type Features = FeatureTreeResponse["features"];

/** The tree as this window last read it. */
const treeOf = (queryClient: QueryClient, partId: string) =>
  queryClient.getQueryData<FeatureTreeResponse>(["features", partId]);

const featuresOf = (queryClient: QueryClient, partId: string): Features =>
  treeOf(queryClient, partId)?.features ?? [];

/** Whether the part, as last read, has links into an assembly. */
export const hasLinks = (queryClient: QueryClient, partId: string): boolean =>
  linkValues(featuresOf(queryClient, partId)) !== null;

const builtAt = (
  partId: string,
  version: number | undefined,
  features: Features,
) => {
  const links = linkValues(features);
  return links === null
    ? ["evaluate", partId, version]
    : ["evaluate", partId, version, { links }];
};

/** The part as built at *version* of its tree, which has *features*. */
export const rebuildQuery = (
  partId: string,
  version: number | undefined,
  features: Features = [],
) =>
  queryOptions({
    queryKey: builtAt(partId, version, features),
    queryFn: ({ signal }) => evaluatePart(partId, undefined, undefined, signal),
    // A busy worker is asked again, at most its Retry-After apart (CONC-2).
    retry: geometryRetry,
    retryDelay: geometryRetryDelay,
    staleTime: Infinity,
  });

/** Forget what was built, whole or for an open editor, from other link values
 * than *features* has (the rule above). */
export function useForgetMovedLinks(
  queryClient: QueryClient,
  partId: string,
  features: Features = [],
): void {
  const now = linkValues(features);
  useEffect(() => {
    if (now === null) return;
    queryClient.removeQueries({
      queryKey: ["evaluate", partId],
      predicate: ({ queryKey: [, , , what] }) =>
        typeof what === "object" &&
        what !== null &&
        "links" in what &&
        what.links !== now,
    });
  }, [queryClient, partId, now]);
}

/** The newest version this window knows was stored. */
const newestKey = (partId: string) => ["newest-version", partId];

/** Whether a later edit than *version* is stored already: what was built at
 * *version* is then not worth asking for. */
export const isSuperseded = (
  queryClient: QueryClient,
  partId: string,
  version: number,
): boolean =>
  (queryClient.getQueryData<number>(newestKey(partId)) ?? version) > version;

/** Note that *version* is stored, and drop any older rebuild still running.
 * False when a newer one is known. */
function supersede(
  queryClient: QueryClient,
  partId: string,
  version: number,
): boolean {
  if (isSuperseded(queryClient, partId, version)) return false;
  queryClient.setQueryData(newestKey(partId), version);
  void queryClient.cancelQueries({
    queryKey: ["evaluate", partId],
    // Not an open editor's previews: the page replaces those with its tree.
    predicate: ({ queryKey: [, , at, what] }) =>
      (at as number) < version &&
      !(typeof what === "object" && what !== null && "before" in what),
  });
  return true;
}

/**
 * A save was answered with *version*, and the part now has *features*: ask for
 * its rebuild, unless that or a newer one has been asked for already. A part
 * with links is asked for once its tree has been read (the rule above).
 */
export function startRebuild(
  queryClient: QueryClient,
  partId: string,
  version: number,
  features: Features = featuresOf(queryClient, partId),
): void {
  if (!supersede(queryClient, partId, version)) return;
  if (features.length === 0 || linkValues(features) !== null) return;
  void queryClient.prefetchQuery(rebuildQuery(partId, version));
}

/** The part's features with *saved*, from a save's answer, among them. */
export const withSaved = (
  queryClient: QueryClient,
  partId: string,
  saved: Features[number],
): Features => [
  ...featuresOf(queryClient, partId).filter((row) => row.id !== saved.id),
  saved,
];

/**
 * A change that only names something was stored, taking the tree from *from* to
 * *to*: what was built at *from* is what would be built again.
 */
export function keepBuild(
  queryClient: QueryClient,
  partId: string,
  from: number,
  to: number,
): void {
  const features = featuresOf(queryClient, partId);
  const built = queryClient.getQueryData<EvaluateTreeResult>(
    builtAt(partId, from, features),
  );
  // Built from another version after all, or not built yet.
  if (built?.tree_version !== from) return;
  queryClient.setQueryData<EvaluateTreeResult>(builtAt(partId, to, features), {
    ...built,
    tree_version: to,
  });
}

/**
 * Read the tree again, then wait for the part as built from it, which is asked
 * for here only if nothing has: another window's change, a moved link, or a
 * rebuild that failed. Never throws.
 */
export async function refreshTree(
  queryClient: QueryClient,
  partId: string,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ["features", partId] });
  const tree = treeOf(queryClient, partId);
  if (tree === undefined || tree.features.length === 0) return;
  // An edit made meanwhile asks for its own.
  if (!supersede(queryClient, partId, tree.tree_version)) return;
  const build = rebuildQuery(partId, tree.tree_version, tree.features);
  await queryClient.prefetchQuery(build);
  // A mesh the server no longer has comes back only with a rebuild.
  const key = build.queryKey;
  const meshId = queryClient.getQueryData<EvaluateTreeResult>(key)?.mesh_glb_id;
  const mesh = ["mesh", partId, meshId];
  if (queryClient.getQueryState(mesh)?.status !== "error") return;
  await queryClient.invalidateQueries({ queryKey: key, exact: true });
  await queryClient.invalidateQueries({ queryKey: mesh });
}
