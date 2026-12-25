/**
 * What the part's right panel is about: the thing selected, or the part when
 * nothing is.
 */
import type { FeatureResponse, OverlayFace } from "../api/parts";
import { featureReferenceIds } from "../components/featureOrder";
import { bodyKey } from "../viewport/partView";
import type { BodyInfo } from "./bodies";
import { customMembers, isCustomRow } from "./customFeature";

export type PartSubject =
  | { readonly is: "part" }
  | {
      readonly is: "body";
      readonly body: BodyInfo;
      readonly madeBy: FeatureResponse | undefined;
    }
  | { readonly is: "feature"; readonly feature: FeatureResponse }
  | { readonly is: "faces"; readonly faces: readonly OverlayFace[] };

const THE_PART: PartSubject = { is: "part" };

/** The feature whose row stands for *id*: itself, or the one with that member. */
export function rowOf(
  id: string | null | undefined,
  features: readonly FeatureResponse[],
): FeatureResponse | undefined {
  if (id == null) return undefined;
  return features.find(
    (feature) =>
      feature.id === id ||
      (isCustomRow(feature) &&
        customMembers(feature.feature.params).some(
          (member) => member.id === id,
        )),
  );
}

/** The feature that made all of *faces*; undefined when several did. */
export function makerOf(
  faces: readonly OverlayFace[],
  features: readonly FeatureResponse[],
): FeatureResponse | undefined {
  const makers = new Set(faces.map((face) => rowOf(face.feature_id, features)));
  return makers.size === 1 ? [...makers][0] : undefined;
}

export function partSubject({
  features,
  bodies,
  selectedFeatureId,
  pickedBody,
  faces,
  commandOpen,
}: {
  features: readonly FeatureResponse[];
  bodies: readonly BodyInfo[];
  selectedFeatureId: string | null;
  /** The body row picked in the browser, and the feature selected with it. */
  pickedBody: { readonly key: string; readonly featureId: string } | null;
  /** Faces lit by an earlier pick. */
  faces: readonly OverlayFace[];
  /** While a value is being changed, what is watched is the whole part. */
  commandOpen: boolean;
}): PartSubject {
  if (commandOpen) return THE_PART;
  if (selectedFeatureId === null) {
    return faces.length === 0 ? THE_PART : { is: "faces", faces };
  }
  if (pickedBody !== null && pickedBody.featureId === selectedFeatureId) {
    const body = bodies.find(
      (one) => bodyKey(one.baseFeatureId) === pickedBody.key,
    );
    if (body !== undefined) {
      return {
        is: "body",
        body,
        madeBy: rowOf(body.baseFeatureId, features),
      };
    }
  }
  const feature = features.find((one) => one.id === selectedFeatureId);
  return feature === undefined ? THE_PART : { is: "feature", feature };
}

/** What *feature* is built on and what is built on it, in build order. */
export function featureLinks(
  feature: FeatureResponse,
  features: readonly FeatureResponse[],
): { uses: FeatureResponse[]; usedBy: FeatureResponse[] } {
  const others = features.filter((one) => one.id !== feature.id);
  const own = new Set([
    feature.id,
    ...(isCustomRow(feature)
      ? customMembers(feature.feature.params).map((member) => member.id)
      : []),
  ]);
  const on = new Set(
    featureReferenceIds(feature).map((id) => rowOf(id, features)?.id),
  );
  return {
    uses: others.filter((one) => on.has(one.id)),
    usedBy: others.filter((one) =>
      featureReferenceIds(one).some((id) => own.has(id)),
    ),
  };
}
