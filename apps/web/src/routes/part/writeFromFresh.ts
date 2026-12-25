/**
 * Part writes that replace something whole, planned from what the part holds
 * NOW rather than from what this window last read, so another window's change
 * is kept or the user is told, never silently written over.
 */
import type { QueryClient } from "@tanstack/react-query";

import {
  fetchFeatureTree,
  fetchPart,
  type FeatureResponse,
  type FeatureTreeResponse,
  type PartResponse,
} from "../../api/parts";
import {
  changedElsewhereMessage,
  sameStored,
} from "../../lib/changedElsewhere";

/**
 * Write a list or map that lives on the part's row. *plan* gets the part as it
 * is now and returns what to store, or null for nothing to do; *send* writes it
 * at that version. Planned and sent once more if the part changed in between.
 */
export async function writeFromFreshPart<T>(
  partId: string,
  plan: (part: PartResponse) => T | null,
  send: (next: T, version: number) => Promise<unknown>,
): Promise<void> {
  const attempt = async () => {
    const part = await fetchPart(partId);
    const next = plan(part);
    if (next !== null) await send(next, part.tree_version);
  };
  try {
    await attempt();
  } catch {
    await attempt();
  }
}

/** The feature changed after this window read it; `now` is what it holds. */
export class FeatureChangedError extends Error {
  constructor(readonly now: FeatureResponse) {
    super(changedElsewhereMessage(now.name));
    this.name = "FeatureChangedError";
  }
}

/** Whether a user changed the feature since *base*. A write the server makes on
 * its own (a re-resolved reference) leaves `updated_at` alone. */
export function featureChanged(
  base: FeatureResponse,
  now: FeatureResponse,
): boolean {
  return (
    base.updated_at !== now.updated_at && !sameStored(base.feature, now.feature)
  );
}

/**
 * Send a write that replaces *base*'s params, at the version of a tree in which
 * the feature is still *base*; once more from a fresh read if that is refused.
 * Throws `FeatureChangedError`, writing nothing, when it is not. No *base* (a
 * create) writes at the newest version.
 */
export async function writeOverFeature<T>(
  partId: string,
  queryClient: QueryClient,
  base: FeatureResponse | null,
  send: (version: number) => Promise<T>,
  /** The version of this window's own last write, which left *base* behind. */
  ownVersion = 0,
): Promise<T> {
  const attempt = (tree: FeatureTreeResponse) => {
    const now = tree.features.find((feature) => feature.id === base?.id);
    if (base !== null && now !== undefined && featureChanged(base, now)) {
      throw new FeatureChangedError(now);
    }
    return send(tree.tree_version);
  };
  try {
    const cached = queryClient.getQueryData<FeatureTreeResponse>([
      "features",
      partId,
    ]);
    if (cached !== undefined && ownVersion > cached.tree_version) {
      return await send(ownVersion);
    }
    return await attempt(cached ?? (await fetchFeatureTree(partId)));
  } catch (error) {
    if (error instanceof FeatureChangedError) throw error;
    return await attempt(await fetchFeatureTree(partId));
  }
}
