/**
 * When the part is rebuilt: once per stored change, asked for as soon as the
 * save is answered. The result is kept under the version it was asked at, so an
 * older one can never take the place of a newer one: the page draws only the
 * version its tree is at.
 */
import { type QueryClient, queryOptions } from "@tanstack/react-query";

import {
  evaluatePart,
  type EvaluateTreeResult,
  type FeatureTreeResponse,
} from "../../api/parts";
import { geometryRetry, geometryRetryDelay } from "../../api/geometryBusy";

const builtAt = (partId: string, version: number | undefined) =>
  ["evaluate", partId, version] as const;

/** Whether the tree, as last read, has a feature (other than *besides*). */
export const hasFeatures = (
  queryClient: QueryClient,
  partId: string,
  besides?: string,
): boolean =>
  queryClient
    .getQueryData<FeatureTreeResponse>(["features", partId])
    ?.features.some((row) => row.id !== besides) ?? false;

/** The part as built at *version* of its tree. */
export const rebuildQuery = (partId: string, version: number | undefined) =>
  queryOptions({
    queryKey: builtAt(partId, version),
    queryFn: ({ signal }) => evaluatePart(partId, undefined, undefined, signal),
    // A busy worker is asked again, at most its Retry-After apart (CONC-2).
    retry: geometryRetry,
    retryDelay: geometryRetryDelay,
    staleTime: Infinity,
  });

/** The part's rebuilds at versions that *found* picks. Not an open editor's
 * previews, whose keys are longer: the page replaces those with its tree. */
const rebuilds = (partId: string, found: (at: number) => boolean) => ({
  queryKey: ["evaluate", partId],
  predicate: ({ queryKey }: { queryKey: readonly unknown[] }) =>
    queryKey.length === 3 && found(queryKey[2] as number),
});

/** Whether a later edit has asked for its rebuild already: the one at *version*
 * is then not worth starting. */
export const isSuperseded = (
  queryClient: QueryClient,
  partId: string,
  version: number,
): boolean =>
  queryClient.getQueryCache().findAll(rebuilds(partId, (at) => at > version))
    .length > 0;

/**
 * Ask for the part at *version*, unless that or a newer one has been asked for
 * already, and drop any older rebuild still running. Settles when it is
 * answered; never throws.
 */
export async function startRebuild(
  queryClient: QueryClient,
  partId: string,
  version: number,
): Promise<void> {
  if (isSuperseded(queryClient, partId, version)) return;
  void queryClient.cancelQueries(rebuilds(partId, (at) => at < version));
  await queryClient.prefetchQuery(rebuildQuery(partId, version));
}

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
  const built = queryClient.getQueryData<EvaluateTreeResult>(
    builtAt(partId, from),
  );
  // Built from another version after all, or not built yet.
  if (built?.tree_version !== from) return;
  // A link into an assembly moved without a new version: being built again.
  const state = queryClient.getQueryState(builtAt(partId, from));
  if (state?.isInvalidated === true) return;
  queryClient.setQueryData<EvaluateTreeResult>(builtAt(partId, to), {
    ...built,
    tree_version: to,
  });
}

/**
 * Read the tree again, then wait for the part as built at its version, which is
 * asked for here only if nothing has: another window's change, or a rebuild
 * that failed.
 */
export async function refreshTree(
  queryClient: QueryClient,
  partId: string,
): Promise<void> {
  await queryClient.invalidateQueries({ queryKey: ["features", partId] });
  const tree = queryClient.getQueryData<FeatureTreeResponse>([
    "features",
    partId,
  ]);
  if (tree === undefined || tree.features.length === 0) return;
  await startRebuild(queryClient, partId, tree.tree_version);
  // A mesh the server no longer has comes back only with a rebuild.
  const key = builtAt(partId, tree.tree_version);
  const meshId = queryClient.getQueryData<EvaluateTreeResult>(key)?.mesh_glb_id;
  const mesh = ["mesh", partId, meshId];
  if (queryClient.getQueryState(mesh)?.status !== "error") return;
  await queryClient.invalidateQueries({ queryKey: key, exact: true });
  await queryClient.invalidateQueries({ queryKey: mesh });
}
