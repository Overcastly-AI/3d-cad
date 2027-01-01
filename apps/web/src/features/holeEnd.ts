/**
 * WHERE A HOLE ENDS (HOLE-DRILL-POINT): its depth mode, the geometry a "To" hole
 * is drilled to, and the shape of its bottom.
 *
 * As Fusion 360 and SolidWorks: the depth is to the SHOULDER, where the full
 * diameter ends, and an angled bottom (a drill point, 118 degrees unless said
 * otherwise) goes past it. A hole stored before drill points existed carries no
 * tip angle, which is a flat bottom, and stays that way until it is changed here.
 */
import type { LengthUnit } from "@loft/design";

import type { HoleDepth, PlanarFaceSignature, Vec3 } from "../api/parts";
import { parsePositiveLengthMm } from "../units/length";
import {
  buildMidplaneSide,
  EMPTY_MIDPLANE_SIDE,
  type MidplaneSideForm,
  midplaneSideForm,
} from "./datum";
import {
  storedLengthMm,
  storedNumber,
  storedNumberInput,
} from "./storedNumber";

/** Through everything, a typed depth, or up to picked geometry. */
export type HoleDepthMode = HoleDepth["kind"];

/** A blind or "To" hole's bottom: square, or a drill point. */
export type HoleBottom = "flat" | "angled";

type ToDepth = Extract<HoleDepth, { kind: "to" }>;
/** A model vertex as the wire names it: one end of a picked edge. */
export type VertexTarget = Extract<ToDepth["target"], { kind: "vertex" }>;

/** What a "To" hole ends at, as authored: a plane or face in the same form an
 * extrude's To Face takes, or a picked vertex. */
export type HoleTargetForm =
  MidplaneSideForm | { source: "vertex"; vertex: VertexTarget };

/** The fields of the hole form this module owns. */
export interface HoleEndForm {
  depthMode: HoleDepthMode;
  /** Blind depth, as typed; read when `depthMode === "blind"`. */
  depthInput: string;
  /** The "To" target; read when `depthMode === "to"`. */
  target: HoleTargetForm;
  /** Read for every depth but through all. */
  bottom: HoleBottom;
  /** The drill point's included angle (deg), as typed; read when angled. */
  tipAngleInput: string;
}

/** The standard twist drill's point. */
export const DEFAULT_TIP_ANGLE = "118";

/** A new hole's end: through all, and angled as soon as it has a bottom. */
export function defaultHoleEnd(): HoleEndForm {
  return {
    depthMode: "through_all",
    depthInput: "10",
    target: EMPTY_MIDPLANE_SIDE,
    bottom: "angled",
    tipAngleInput: DEFAULT_TIP_ANGLE,
  };
}

/** `depth` as the form shows it; `length` spells a stored length in the field. */
export function holeEndForm(
  depth: HoleDepth,
  length: (mm: number) => string,
): HoleEndForm {
  const base = { ...defaultHoleEnd(), depthMode: depth.kind };
  if (depth.kind === "through_all") return base;
  const tip = depth.tip_angle_deg ?? null;
  return {
    ...base,
    ...(depth.kind === "blind"
      ? { depthInput: length(depth.depth_mm) }
      : { target: holeTargetForm(depth.target) }),
    bottom: tip === null ? "flat" : "angled",
    tipAngleInput: tip === null ? base.tipAngleInput : storedNumberInput(tip),
  };
}

function holeTargetForm(target: ToDepth["target"]): HoleTargetForm {
  return target.kind === "vertex"
    ? { source: "vertex", vertex: target }
    : midplaneSideForm(target);
}

/** The wire target, or null while none is picked. */
export function buildHoleTarget(
  target: HoleTargetForm,
): ToDepth["target"] | null {
  return target.source === "vertex" ? target.vertex : buildMidplaneSide(target);
}

/** An included angle in degrees, or null when it is not in (0, 180). */
export function parseIncludedAngleDeg(input: string): number | null {
  const trimmed = input.trim();
  if (trimmed === "") return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 && value < 180 ? value : null;
}

/** Field-level message for an included angle, or null (empty is pending). */
export function includedAngleError(input: string): string | null {
  if (input.trim() === "" || parseIncludedAngleDeg(input) !== null) return null;
  return "Angle must be between 0 and 180 degrees.";
}

/** The form's wire depth, or null while a field is missing or wrong. `stored`
 * is the depth being edited: an untouched number goes back exactly. */
export function buildHoleDepth(
  form: HoleEndForm,
  unit: LengthUnit,
  stored?: HoleDepth,
): HoleDepth | null {
  if (form.depthMode === "through_all") return { kind: "through_all" };
  const tip =
    form.bottom === "flat"
      ? undefined
      : storedNumber(
          form.tipAngleInput,
          stored === undefined || stored.kind === "through_all"
            ? undefined
            : (stored.tip_angle_deg ?? undefined),
          parseIncludedAngleDeg,
        );
  if (tip === null) return null;
  const point = tip === undefined ? {} : { tip_angle_deg: tip };
  if (form.depthMode === "to") {
    const target = buildHoleTarget(form.target);
    return target === null ? null : { kind: "to", target, ...point };
  }
  const depth = storedLengthMm(
    form.depthInput,
    unit,
    stored?.kind === "blind" ? stored.depth_mm : undefined,
    parsePositiveLengthMm,
  );
  return depth === null ? null : { kind: "blind", depth_mm: depth, ...point };
}

/** Where a picked vertex is. */
export function vertexPosition({ edge, end }: VertexTarget): Vec3 {
  const { end_a, end_b } = edge.selector.signature;
  return end === "a" ? end_a : end_b;
}

const ORIGIN_NORMAL = {
  "origin:XY": { x: 0, y: 0, z: 1 },
  "origin:XZ": { x: 0, y: 1, z: 0 },
  "origin:YZ": { x: 1, y: 0, z: 0 },
} as const;

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/**
 * How deep a "To" hole goes, for the picture in the view: the kernel measures it
 * again on every rebuild. Null when the hole never gets there, and for a datum
 * feature, whose plane only the kernel knows.
 */
export function targetDepthMm(
  face: PlanarFaceSignature,
  position: Vec3,
  target: HoleTargetForm,
): number | null {
  const into = { x: -face.normal.x, y: -face.normal.y, z: -face.normal.z };
  let normal: Vec3 = into;
  let point: Vec3;
  if (target.source === "vertex") point = vertexPosition(target.vertex);
  else if (target.source === "face") {
    normal = target.face.signature.normal;
    point = target.face.signature.centroid;
  } else if (target.value in ORIGIN_NORMAL) {
    normal = ORIGIN_NORMAL[target.value as keyof typeof ORIGIN_NORMAL];
    point = { x: 0, y: 0, z: 0 };
  } else return null;
  const across = dot(normal, into);
  if (Math.abs(across) < 1e-9) return null;
  const depth = (dot(point, normal) - dot(position, normal)) / across;
  return depth > 1e-7 ? depth : null;
}
