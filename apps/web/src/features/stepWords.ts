/** What a step of the timeline does, in words and as a kind. */
import {
  type LengthUnit,
  lengthUnitLabel,
  type NumberFormat,
} from "@loft/design";

import type { FeatureResponse } from "../api/parts";
import { formatLength } from "../lib/format";
import { featureTypeLabel } from "./featureLabels";

/** Whether a step puts material on, takes it off, or neither. */
export type StepKind = "adds" | "removes" | "neither";

type Feature = FeatureResponse["feature"];

export function stepKind(
  { type, params }: Feature,
  features: readonly FeatureResponse[],
): StepKind {
  switch (type) {
    case "extrude":
    case "revolve":
    case "sweep":
    case "loft":
    case "pipe":
      return params.operation === "cut" ? "removes" : "adds";
    case "boolean":
      return params.operation === "union" ? "adds" : "removes";
    case "hole":
    case "shell":
    case "sheet_metal_corner_relief":
      return "removes";
    case "rib":
    case "import":
    case "sheet_metal_base_flange":
    case "sheet_metal_edge_flange":
    case "sheet_metal_hem":
      return "adds";
    case "pattern":
    case "mirror": {
      // A copy of features does what they do; of a body, it adds.
      if (params.scope?.kind !== "features") return "adds";
      const copied = params.scope.features.map((ref) => {
        const of = features.find(({ id }) => id === ref.feature_id);
        return of === undefined ? "neither" : stepKind(of.feature, features);
      });
      const [first = "neither"] = copied;
      return copied.every((kind) => kind === first) ? first : "neither";
    }
    default:
      return "neither";
  }
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Extrude 30 mm, cut": the kind of step, its main size, and which way. */
export function stepWords(
  { type, params }: Feature,
  unit: LengthUnit,
  places: NumberFormat,
): string {
  const name = capital(featureTypeLabel(type));
  const size = (mm: number) =>
    `${formatLength(mm, unit, places)} ${lengthUnitLabel(unit)}`;
  switch (type) {
    case "extrude": {
      const far = {
        one_side: size(params.distance_mm),
        symmetric: `${size(params.distance_mm)}, both sides`,
        through_all: "through all",
        through_all_both: "through all, both ways",
        to_next: "to the next face",
        to_face: "to a face",
      }[params.extent ?? "one_side"];
      return `${name} ${far}, ${params.operation}`;
    }
    case "revolve":
      return `${name} ${params.angle_deg}°, ${params.operation}`;
    case "sweep":
    case "loft":
      return `${name}, ${params.operation}`;
    case "pipe":
      return `${name} ${size(params.outer_diameter_mm)} across, ${params.operation}`;
    case "hole":
      return `${name} ${size(params.diameter_mm)} across, ${
        params.depth.kind === "blind"
          ? `${size(params.depth.depth_mm)} deep`
          : params.depth.kind === "to"
            ? "to picked geometry"
            : "through all"
      }`;
    case "fillet":
      return `${name}, ${size(params.radius_mm)} radius`;
    case "chamfer":
      return `${name}, ${size(params.distance_mm)}`;
    case "shell":
      return `${name}, ${size(params.thickness_mm)} walls`;
    case "draft":
      return `${name}, ${params.angle_deg}°`;
    case "rib":
      return `${name}, ${size(params.thickness_mm)} thick`;
    case "boolean":
      return `Combine, ${params.operation}`;
    case "datum":
      return "Plane";
    case "custom":
      return "Add-on";
    default:
      return name;
  }
}
