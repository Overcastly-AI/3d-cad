/**
 * What an open Edit may refer to: only what comes before the feature. A later
 * profile, plane or body is a forward reference the write refuses, and a body
 * the feature itself used up (a Combine's tool) is not in the tip's list at all.
 */
import type {
  EvaluateTreeResult,
  FeatureResponse,
  FeatureTreeResponse,
} from "../api/parts";
import { resolveDatumPlaneOptions } from "../sketch/plane";
import { type BodyInfo, type BodyNaming, partBodies } from "./bodies";

export interface EditCatalog {
  /** Ids of the features the edited one may name; null for a new feature. */
  before: ReadonlySet<string> | null;
  bodies: BodyInfo[];
  datumPlaneOptions: ReturnType<typeof resolveDatumPlaneOptions>;
}

/**
 * The catalog for editing `featureId`. `inputBodies` is the kernel's body set
 * of the input body, or null until it is known (the tree is replayed then).
 */
export function editCatalog(
  tip: Omit<EditCatalog, "before">,
  features: readonly FeatureResponse[],
  featureId: string | null,
  inputBodies: EvaluateTreeResult["bodies"] | null,
  naming: BodyNaming,
): EditCatalog {
  const at =
    featureId === null ? -1 : features.findIndex((f) => f.id === featureId);
  if (at < 0) return { ...tip, before: null };
  // An edit ignores the stored stop, as the input body's evaluation does.
  const before = features
    .slice(0, at)
    .map((f) => (f.rolled_back ? { ...f, rolled_back: false } : f));
  return {
    before: new Set(before.map((f) => f.id)),
    bodies: partBodies(before, inputBodies ?? null, naming),
    datumPlaneOptions: resolveDatumPlaneOptions(before),
  };
}

/** The options of a picker that come before the edited feature. */
export function earlier<T extends { id: string }>(
  options: readonly T[],
  before: ReadonlySet<string> | null,
): T[] {
  return before === null
    ? [...options]
    : options.filter((option) => before.has(option.id));
}

/** The features the viewport leaves out while `editedId` is edited. */
export function laterFeatures(
  features: readonly FeatureResponse[],
  editedId: string | null,
): FeatureResponse[] {
  const at =
    editedId === null ? -1 : features.findIndex((f) => f.id === editedId);
  return at < 0 ? [] : features.slice(at + 1);
}

/** The sketch layers drawn while `editedId` is edited: none of a later sketch. */
export function layersBefore<T extends { featureId: string }>(
  layers: readonly T[],
  tree: FeatureTreeResponse | undefined,
  editedId: string | null,
): readonly T[] {
  const later = new Set(
    laterFeatures(tree?.features ?? [], editedId).map((f) => f.id),
  );
  return later.size === 0
    ? layers
    : layers.filter((layer) => !later.has(layer.featureId));
}
