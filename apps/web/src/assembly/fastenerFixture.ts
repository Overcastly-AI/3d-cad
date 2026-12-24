/** Parts and a small library for the fastener unit tests (test only). */
import type { FastenerCatalog } from "../api/fasteners";
import type { OverlayResult } from "../api/measure";
import {
  type FastenerForm,
  type HoleCallout,
  NEW_FASTENER,
  planFastener,
  readRims,
  type Rim,
  type StackPart,
} from "./fasteners";
import type { Vec3 } from "./placement";

export const LENGTHS = [10, 12, 16, 20, 25, 30, 35, 40, 45, 50];
const NAMES = ["m6", "m8", "m10"] as const;
const sizes = (
  lengths: number[],
  heights: number[],
  widths: number[],
  narrowest = widths,
) =>
  NAMES.map((size, i) => ({
    size,
    label: size.toUpperCase(),
    lengths_mm: lengths,
    height_mm: heights[i] ?? 0,
    width_mm: widths[i] ?? 0,
    width_min_mm: narrowest[i] ?? 0,
  }));
export const CATALOG: FastenerCatalog = {
  types: [
    {
      kind: "socket_head_cap_screw",
      title: "Socket head cap screw",
      standard: "ISO 4762",
      countersunk_angle_deg: null,
      sizes: sizes(LENGTHS, [6, 8, 10], [10, 13, 16]),
    },
    {
      kind: "countersunk_screw",
      title: "Countersunk screw",
      standard: "ISO 10642",
      countersunk_angle_deg: 90,
      sizes: sizes(
        LENGTHS,
        [0, 0, 0],
        [13.44, 17.92, 22.4],
        [11.34, 15.24, 19.22],
      ),
    },
    {
      kind: "plain_washer",
      title: "Plain washer",
      standard: "ISO 7089",
      countersunk_angle_deg: null,
      sizes: sizes([], [1.6, 1.6, 2], [12, 16, 20]),
    },
    {
      kind: "hex_nut",
      title: "Hex nut",
      standard: "ISO 4032",
      countersunk_angle_deg: null,
      sizes: sizes([], [5.2, 6.8, 8.4], [11.547, 15.011, 18.475]),
    },
  ],
  holes: [
    {
      size: "m6",
      nominal_diameter_mm: 6,
      pitch_mm: 1,
      clearance_fine_mm: 6.4,
      clearance_medium_mm: 6.6,
      clearance_coarse_mm: 7,
      tapped_min_mm: 4.917,
      tapped_max_mm: 5.153,
    },
    {
      size: "m8",
      nominal_diameter_mm: 8,
      pitch_mm: 1.25,
      clearance_fine_mm: 8.4,
      clearance_medium_mm: 9,
      clearance_coarse_mm: 10,
      tapped_min_mm: 6.647,
      tapped_max_mm: 6.912,
    },
    {
      size: "m10",
      nominal_diameter_mm: 10,
      pitch_mm: 1.5,
      clearance_fine_mm: 10.5,
      clearance_medium_mm: 11,
      clearance_coarse_mm: 12,
      tapped_min_mm: 8.376,
      tapped_max_mm: 8.676,
    },
  ],
};

const UPRIGHT = { w: 1, x: 0, y: 0, z: 0 };
export const at = (x: number, y: number, z: number) => ({
  position: { x, y, z },
  orientation: UPRIGHT,
});

/** A circle about +Z as the overlay serves it: 25 points, closed. */
export function circle(cx: number, cy: number, z: number, d: number) {
  const r = d / 2;
  const point = (t: number): Vec3 => ({
    x: cx + r * Math.cos(t),
    y: cy + r * Math.sin(t),
    z,
  });
  const polyline = Array.from({ length: 25 }, (_, i) =>
    point((2 * Math.PI * i) / 24),
  );
  return {
    kind: "circle" as const,
    start: point(0),
    end: point(0),
    polyline,
    signature: {
      curve: "circle" as const,
      length: Math.PI * d,
      midpoint: point(Math.PI),
      end_a: point(0),
      end_b: point(0),
    },
  };
}

const plane = (index: number, z: number, up: boolean) => ({
  index,
  planar: true,
  signature: {
    normal: { x: 0, y: 0, z: up ? 1 : -1 },
    centroid: { x: 3, y: 4, z },
    area: 100,
  },
});

/** A slab from z = 0 to `t` with holes given as [diameter, z of each rim]. */
export function overlay(
  t: number,
  circles: [number, number][],
  floors: [number, boolean][] = [],
): OverlayResult {
  return {
    part_id: "p",
    tree_version: 1,
    vertices: [],
    edges: circles.map(([d, z]) => circle(0, 0, z, d)),
    faces: [
      plane(0, 0, false),
      plane(1, t, true),
      ...floors.map(([z, up], i) => plane(2 + i, z, up)),
    ],
  } as unknown as OverlayResult;
}

export const part = (
  id: string,
  z: number,
  pick: OverlayResult,
  callouts: HoleCallout[] = [],
  isScrew = false,
): StackPart => ({
  id,
  placement: at(0, 0, z),
  rims: readRims(pick),
  callouts,
  isScrew,
});

/** A 10 mm plate with one Ø6.6 through hole: rim 0 on top, rim 1 below. */
export const PLATE = overlay(10, [
  [6.6, 10],
  [6.6, 0],
]);

export const plan = (
  parts: StackPart[],
  picks: [string, number][],
  form: Partial<FastenerForm> = {},
) =>
  planFastener(
    { ...NEW_FASTENER, ...form },
    picks.map(([instanceId, index]) => ({
      instanceId,
      index,
      signature: (parts.find((p) => p.id === instanceId)?.rims[index] as Rim)
        .signature,
    })),
    parts,
    CATALOG,
  );
