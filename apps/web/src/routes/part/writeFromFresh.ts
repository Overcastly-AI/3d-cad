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
  type LengthUnit,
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

/**
 * The part's unit at *version*, or undefined once the part has moved on (a
 * write sent for that version is refused then). The server reads a formula's
 * bare numbers in the unit the part has when it takes the write, and it takes
 * it only at this version.
 */
export async function partUnitAt(
  partId: string,
  queryClient: QueryClient,
  version: number,
): Promise<LengthUnit | undefined> {
  const key = ["part", partId];
  let part = queryClient.getQueryData<PartResponse>(key);
  if (part?.tree_version !== version) {
    try {
      part = await fetchPart(partId);
    } catch (cause) {
      throw new Error(
        "Not saved. Loft could not check the part's unit. Try again.",
        { cause },
      );
    }
    queryClient.setQueryData(key, part);
  }
  return part.tree_version === version ? part.length_unit : undefined;
}

/** Reads of a part that is being changed all the while, before giving up. */
const MAX_READS = 3;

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
 *
 * A *body* with formulas typed here is a function of the part's unit, asked at
 * every try: another window may have changed it since they were typed.
 */
export async function writeOverFeature(
  partId: string,
  queryClient: QueryClient,
  basis: Basis<FeatureResponse>,
  body: FeatureBody | null | undefined | ((unit: LengthUnit) => FeatureBody),
  /** A new feature that turns out to be stored is `basis.opened` by then, and
   * is to be changed, not created again. */
  send: (
    version: number,
    tree: FeatureTreeResponse | undefined,
    unit: LengthUnit,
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
  const shown =
    cached === undefined
      ? undefined
      : ownVersion > cached.tree_version
        ? { version: ownVersion, now: null }
        : at(cached);
  let unit: LengthUnit | undefined;
  const readUnit = async (version: number) => {
    unit = await partUnitAt(partId, queryClient, version);
    return unit !== undefined;
  };
  const fresh = async () => {
    for (let reads = 1; ; reads += 1) {
      const tree = await fetchFeatureTree(partId).catch((cause: unknown) => {
        // With a save unanswered, whether it is stored is what was asked.
        const said =
          basis.sentAt === null
            ? "Not saved."
            : "No answer came, so this may not be saved.";
        throw new Error(`${said} Loft could not read the part. Try again.`, {
          cause,
        });
      });
      if (
        typeof body !== "function" ||
        (await readUnit(tree.tree_version)) ||
        reads === MAX_READS
      ) {
        return at(tree);
      }
    }
  };
  const current =
    shown !== undefined &&
    (typeof body !== "function" || (await readUnit(shown.version)));
  const reply = await saveOver({
    doc: partId,
    basis,
    cached: current ? shown : undefined,
    fetch: fresh,
    changed: featureChanged,
    holds: (sent, now, opened) =>
      sent != null &&
      sent.type === now.feature.type &&
      featureHolds(sent, now, opened),
    payload: () => (typeof body === "function" ? body(unit ?? "mm") : body),
    send: (version) => send(version, read, unit ?? "mm"),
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
