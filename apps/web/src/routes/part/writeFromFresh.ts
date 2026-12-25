/**
 * Part writes that replace something whole, planned from what the part holds
 * NOW rather than from what this window last read, so another window's change
 * is kept or the user is told, never silently written over.
 */
import type { QueryClient } from "@tanstack/react-query";

import {
  createFeature,
  type FeatureCreate,
  fetchFeatureTree,
  fetchPart,
  type FeatureMutationResponse,
  type FeatureResponse,
  type FeatureTreeResponse,
  type PartResponse,
} from "../../api/parts";
import { sameStored } from "../../lib/changedElsewhere";
import { sameValue } from "../../lib/saveEdit";
import {
  type Basis,
  basisOf,
  ChangedElsewhereError,
  formulaHolds,
  holdsSent,
  saveOver,
} from "../../lib/saveOver";
import { pressedAgain } from "../../lib/saveRule";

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

/** What a one-press command that adds a feature sent last, unanswered or not. */
export interface LastFeature {
  current: Basis<FeatureResponse>;
}

/** Add a feature from a command with no editor to press OK in again. */
export async function addFeature(
  partId: string,
  queryClient: QueryClient,
  last: LastFeature,
  build: (version: number) => FeatureCreate,
): Promise<FeatureMutationResponse> {
  const body = build(0).feature;
  const shown = queryClient.getQueryData<FeatureTreeResponse>([
    "features",
    partId,
  ]);
  const again = last.current.sent.some((sent) => sameValue(sent, body));
  last.current = again
    ? pressedAgain(last.current, null, shown?.tree_version ?? 0)
    : basisOf<FeatureResponse>(null);
  try {
    return await writeOverFeature(
      partId,
      queryClient,
      last.current,
      body,
      (version) => createFeature(partId, build(version)),
    );
  } catch (error) {
    if (error instanceof ChangedElsewhereError)
      last.current = basisOf<FeatureResponse>(null);
    throw error;
  }
}

/** The feature changed after this window read it; `now` is what it holds. */
export class FeatureChangedError extends ChangedElsewhereError<FeatureResponse> {
  constructor(now: FeatureResponse) {
    super(now.name, now);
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

type FeatureBody = FeatureResponse["feature"];

/** Whether the stored feature is *sent*, as the server stores it. */
export function featureHolds(
  sent: FeatureBody,
  now: FeatureResponse,
  opened: FeatureResponse,
): boolean {
  const formulas = Object.entries(sent.expressions ?? {});
  const stored = now.feature.expressions ?? {};
  return (
    formulas.length === Object.keys(stored).length &&
    formulas.every(([field, text]) => formulaHolds(text, stored[field])) &&
    holdsSent(
      sent.params,
      now.feature.params,
      opened.feature.params,
      new Set(formulas.map(([field]) => field)),
    )
  );
}

/**
 * Send a write that replaces the params of the feature in *basis*, once more
 * from a fresh read if that is refused. Throws `FeatureChangedError`, writing
 * nothing, when another window changed it. A basis with nothing opened creates
 * it at the newest version, and never twice.
 */
export async function writeOverFeature(
  partId: string,
  queryClient: QueryClient,
  basis: Basis<FeatureResponse>,
  body: FeatureBody | null | undefined,
  /** A new feature that turns out to be stored is `basis.opened` by then, and
   * is to be changed, not created again. */
  send: (
    version: number,
    tree: FeatureTreeResponse | undefined,
  ) => Promise<FeatureMutationResponse>,
  /** The version of this window's own last write, which left the basis behind. */
  ownVersion = 0,
  noted?: () => void,
): Promise<FeatureMutationResponse> {
  const create = basis.opened === null;
  let read: FeatureTreeResponse | undefined;
  const at = (tree: FeatureTreeResponse) => {
    read = tree;
    const id = basis.opened?.id;
    return {
      version: tree.tree_version,
      now: tree.features.find((feature) => feature.id === id) ?? null,
      ...(create
        ? {
            rows: tree.features.map((feature) => ({
              id: feature.id,
              object: feature,
            })),
          }
        : {}),
    };
  };
  const cached = queryClient.getQueryData<FeatureTreeResponse>([
    "features",
    partId,
  ]);
  const reply = await saveOver({
    basis,
    cached:
      cached === undefined
        ? undefined
        : ownVersion > cached.tree_version
          ? { version: ownVersion, now: null }
          : at(cached),
    fetch: async () => at(await fetchFeatureTree(partId)),
    changed: featureChanged,
    holds: (sent, now, opened) =>
      sent != null &&
      sent.type === now.feature.type &&
      featureHolds(sent, now, opened),
    payload: () => body,
    send: (version) => send(version, read),
    landed: ({ version, now }) => ({
      feature: now as FeatureResponse,
      tree_version: version,
    }),
    refusal: (now) => new FeatureChangedError(now),
    ...(noted === undefined ? {} : { noted }),
  });
  basis.opened = reply.feature;
  // A form opened again before the tree is re-read shows, and saves over, this.
  queryClient.setQueryData<FeatureTreeResponse>(["features", partId], (tree) =>
    tree === undefined || tree.tree_version >= reply.tree_version
      ? tree
      : {
          ...tree,
          features: tree.features.map((feature) =>
            feature.id === reply.feature.id ? reply.feature : feature,
          ),
        },
  );
  return reply;
}
