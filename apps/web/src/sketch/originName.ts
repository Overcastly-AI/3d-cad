/**
 * What a sketch plane's zero is called, and where the center of the face it
 * sits on is. The rule is in `origin.ts`, which stays free of this file's
 * imports: the e2e specs load it through the shortcut registry.
 */
import {
  occtToSceneTuple,
  type Point2D,
  resolveSpecBasis,
  type SketchPlaneSpec,
  worldToPlane,
} from "./plane";

/** What a plane's zero is called, and what the user must know about it. */
export interface OriginIdentity {
  /** The word the marker and the snap mark carry. */
  label: string;
  /**
   * What a face-seated sketch's zero does when the face changes, or null for a
   * datum's.
   */
  note: string | null;
}

/** Fixed datum zero — the label three of the four plane kinds carry. */
const ORIGIN: OriginIdentity = { label: "Origin", note: null };

/** Nearer than this (mm), the face's center is the sketch's zero. */
const AT_ZERO_MM = 1e-3;

/** The center of the face a sketch sits on, or null while no rebuild tells. */
export function faceCenterOf(plane: SketchPlaneSpec | null): Point2D | null {
  if (plane?.kind !== "on_face" || plane.seat == null) return null;
  if (plane.seat.center === null) return null;
  const { x, y, z } = plane.seat.center;
  const at = worldToPlane(resolveSpecBasis(plane), occtToSceneTuple([x, y, z]));
  return Math.hypot(at.x, at.y) < AT_ZERO_MM ? { x: 0, y: 0 } : at;
}

/** The plane's own snaps: its zero, and its face's center if elsewhere. */
export function originSnapOf(plane: SketchPlaneSpec | null): {
  label: string;
  faceCenter: Point2D | null;
} {
  const center = faceCenterOf(plane);
  const moved = center !== null && (center.x !== 0 || center.y !== 0);
  return {
    label: originIdentity(plane).label,
    faceCenter: moved ? center : null,
  };
}

/** What this sketch's (0,0) is, named honestly. See the module note. */
export function originIdentity(plane: SketchPlaneSpec | null): OriginIdentity {
  if (plane === null) return ORIGIN;
  switch (plane.kind) {
    case "origin":
    case "offset":
    case "datum":
      return ORIGIN;
    case "on_face": {
      const center = faceCenterOf(plane);
      if (center === null) return ORIGIN;
      return center.x === 0 && center.y === 0
        ? {
            label: "Face center",
            note: "The sketch stays here if the face is resized.",
          }
        : {
            label: "Origin",
            note: "The face's center when the sketch was placed.",
          };
    }
  }
}
