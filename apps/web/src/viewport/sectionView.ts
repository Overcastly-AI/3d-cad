/**
 * SECTION VIEW (benchmark 2026-12, item 11) — Fusion's Section Analysis and
 * SolidWorks' Section View in the part workspace: the displayed model cut by
 * a plane, the cut capped so the user sees solid material.
 *
 * ## A view state, not a feature
 *
 * Nothing here reaches the server. The cut is a renderer clip plane plus a
 * stencil cap (`SectionCap.tsx`); the feature tree, the evaluate, every
 * export and the mass properties never hear of it, exactly as Fusion keeps a
 * Section Analysis out of the timeline's geometry.
 *
 * ## Where it persists
 *
 * Per user and per part, in the browser's localStorage. The documents service
 * has no view-state mechanism (no camera, no visibility, no per-user row), and
 * inventing one for a section plane would make a VIEW choice a document write
 * that bumps `tree_version` for every collaborator. The part-view store's
 * visibility stops are client-only for the same reason (`partView.ts`).
 *
 * ## The plane
 *
 * One of three sources, as Fusion offers them: an origin plane, a datum plane
 * of the part, or a picked planar face. Each resolves to a SCENE-frame point
 * and normal through `sketch/plane.ts`, the one OCCT↔scene rotation, then
 * slides along its normal by the offset; Flip turns which side is removed.
 * The kept side is the one the normal points AWAY from: looking along the
 * normal at the cut face you see inside the part.
 */
import { useMemo } from "react";
import { create } from "zustand";
import { Plane, Ray, Vector3, type Raycaster } from "three";

import {
  type DatumPlaneName,
  type DatumPlaneOption,
  occtToSceneTuple,
  resolveSpecBasis,
  sceneOriginBasis,
  type Vec3Tuple,
} from "../sketch/plane";

/** Where the section plane comes from. */
export type SectionSource =
  | { kind: "origin"; plane: DatumPlaneName }
  | { kind: "datum"; featureId: string; label: string }
  | {
      /** A picked planar face, held in the KERNEL frame (Z-up, mm) as the
       * face signature reports it, so a stored section survives a re-render. */
      kind: "face";
      centroid: Vec3Tuple;
      normal: Vec3Tuple;
      label: string;
    };

export interface SectionSettings {
  source: SectionSource;
  /** Slide along the plane's normal, mm (kernel units, display-agnostic). */
  offsetMm: number;
  /** Remove the other side. */
  flip: boolean;
}

/**
 * What the user has chosen. `offsetMm` is null until the plane has been
 * PLACED: an origin plane opens through the middle of the visible bodies, and
 * only the part page knows where that is ({@link middleOffset}).
 */
export interface SectionChoice extends Omit<SectionSettings, "offsetMm"> {
  offsetMm: number | null;
}

/** A fresh part's section: parallel to XZ (front), through the middle. */
export const DEFAULT_SECTION: SectionChoice = {
  source: { kind: "origin", plane: "XZ" },
  offsetMm: null,
  flip: false,
};

/** The plane in the scene frame: a point on it and the REMOVED side's normal. */
export interface ScenePlane {
  point: Vec3Tuple;
  normal: Vec3Tuple;
  /**
   * How far INSIDE the kept side the body is clipped, mm ({@link clearanceOf}).
   * The cap is drawn at `point`, so a body face lying exactly on the plane is
   * clipped away just behind it instead of fighting it for the same depth.
   */
  clearance?: number;
}

/**
 * The clip's clearance for a body whose extent along the normal is `span`:
 * a hundred-thousandth of it, which is several times the shader's float error
 * at any normal framing and far below anything a user could see or measure.
 */
export function clearanceOf(span: readonly [number, number] | null): number {
  return span === null ? 0 : Math.max(span[1] - span[0], 1) * 1e-5;
}

/**
 * The offset that puts the plane through the middle of `span`, to a micron:
 * the kernel's box carries a tolerance gap nobody wants to read in a field.
 */
export function middleOffset(span: readonly [number, number]): number {
  const middle = Math.round(((span[0] + span[1]) / 2) * 1000) / 1000;
  return middle === 0 ? 0 : middle;
}

function normalized(v: Vec3Tuple): Vec3Tuple {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}

/**
 * The section plane in the scene frame, or null when its source no longer
 * resolves (a datum deleted or rolled back since the section was saved).
 */
export function resolveSectionPlane(
  settings: SectionSettings,
  datums: readonly DatumPlaneOption[],
): ScenePlane | null {
  let point: Vec3Tuple;
  let normal: Vec3Tuple;
  const source = settings.source;
  if (source.kind === "origin") {
    const basis = sceneOriginBasis(source.plane);
    point = basis.origin;
    normal = basis.normal;
  } else if (source.kind === "datum") {
    const option = datums.find((d) => d.id === source.featureId);
    if (option === undefined) return null;
    const basis = resolveSpecBasis(option.spec);
    point = basis.origin;
    normal = basis.normal;
  } else {
    point = occtToSceneTuple(source.centroid);
    normal = occtToSceneTuple(source.normal);
  }
  const n = normalized(normal);
  const sign = settings.flip ? -1 : 1;
  return {
    point: [
      point[0] + n[0] * settings.offsetMm,
      point[1] + n[1] * settings.offsetMm,
      point[2] + n[2] * settings.offsetMm,
    ],
    normal: [n[0] * sign, n[1] * sign, n[2] * sign],
  };
}

/**
 * The three.js clipping plane that KEEPS the side the normal points away from
 * (three discards a fragment whose signed distance is negative).
 */
export function clipPlaneOf(plane: ScenePlane, target = new Plane()): Plane {
  const normal = new Vector3(...plane.normal).negate();
  target.setFromNormalAndCoplanarPoint(normal, new Vector3(...plane.point));
  target.constant -= plane.clearance ?? 0;
  return target;
}

/** Whether a scene point lies in the removed half-space. */
export function isRemoved(clip: Plane, point: Vector3): boolean {
  return clip.distanceToPoint(point) < 0;
}

/** A raycaster narrowed by {@link clipRayToKept}. */
export type KeptRaycaster = Pick<Raycaster, "near" | "far"> & {
  sectionEntry?: number;
};

/**
 * Clip a pick ray to the KEPT half-space by narrowing `near`/`far`, so every
 * raycast that honours them (three's `Mesh.raycast`, `pickBvh`) skips what the
 * section removed and picks the cut model as drawn. Returns false when the
 * whole ray lies in the removed half (nothing can be picked).
 *
 * The ray is not moved: hit distances stay measured from the camera, so every
 * consumer that sorts or compares them reads the same numbers as without a
 * section.
 *
 * A ray that starts in the removed side ENTERS the kept one through the cut
 * face; `sectionEntry` records where, so the body's own raycast can ask
 * whether it entered through the cap (`sectionCapHit.ts`).
 */
export function clipRayToKept(
  clip: Plane,
  ray: Ray,
  raycaster: KeptRaycaster,
): boolean {
  const originKept = !isRemoved(clip, ray.origin);
  const denominator = clip.normal.dot(ray.direction);
  if (Math.abs(denominator) < 1e-12) {
    if (!originKept) raycaster.far = raycaster.near;
    return originKept;
  }
  const t = -clip.distanceToPoint(ray.origin) / denominator;
  if (originKept) {
    // Heading into the removed side: stop where the ray crosses the plane.
    if (t > 0) raycaster.far = Math.min(raycaster.far, t);
    return true;
  }
  // Starting in the removed side: start where the ray crosses into the kept.
  if (t <= 0) {
    raycaster.far = raycaster.near;
    return false;
  }
  raycaster.near = Math.max(raycaster.near, t);
  raycaster.sectionEntry = raycaster.near;
  return true;
}

/**
 * Run a surface raycast over the KEPT half of the ray only. The drawn surface
 * reports its nearest hit alone (`drawnSurfaceRaycast`), so dropping a removed
 * hit afterwards would lose the kept wall behind it, and with it the
 * occlusion; narrowing the ray first makes the kept wall the nearest hit.
 */
export function castKept(
  raycaster: Raycaster,
  clip: Plane | null | undefined,
  cast: () => void,
): void {
  if (clip === null || clip === undefined) {
    cast();
    return;
  }
  const { near, far } = raycaster;
  if (clipRayToKept(clip, raycaster.ray, raycaster)) cast();
  raycaster.near = near;
  raycaster.far = far;
}

// ---------------------------------------------------------------------------
// Persistence: per user, per part, localStorage.
// ---------------------------------------------------------------------------

export interface SectionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const nullStorage: SectionStorage = {
  getItem: () => null,
  setItem: () => undefined,
};

function defaultStorage(): SectionStorage {
  try {
    return globalThis.localStorage ?? nullStorage;
  } catch {
    return nullStorage;
  }
}

/** The storage key of one user's section on one part. */
export function sectionKey(userId: string, partId: string): string {
  return `loft.section.v1.${userId}.${partId}`;
}

interface StoredSection extends SectionChoice {
  active: boolean;
}

function isVec3(value: unknown): value is Vec3Tuple {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((n) => typeof n === "number" && Number.isFinite(n))
  );
}

function parseSource(value: unknown): SectionSource | null {
  if (typeof value !== "object" || value === null) return null;
  const o = value as Record<string, unknown>;
  if (
    o.kind === "origin" &&
    (o.plane === "XY" || o.plane === "XZ" || o.plane === "YZ")
  ) {
    return { kind: "origin", plane: o.plane };
  }
  if (o.kind === "datum" && typeof o.featureId === "string") {
    return {
      kind: "datum",
      featureId: o.featureId,
      label: typeof o.label === "string" ? o.label : "Datum",
    };
  }
  if (o.kind === "face" && isVec3(o.centroid) && isVec3(o.normal)) {
    return {
      kind: "face",
      centroid: o.centroid,
      normal: o.normal,
      label: typeof o.label === "string" ? o.label : "Face",
    };
  }
  return null;
}

/** A stored section, or null when there is none or it does not parse. */
export function readSection(
  storage: SectionStorage,
  key: string,
): StoredSection | null {
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (raw === null) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const source = parseSource(o.source);
    if (source === null) return null;
    const offsetMm =
      typeof o.offsetMm === "number" && Number.isFinite(o.offsetMm)
        ? o.offsetMm
        : null;
    return {
      active: o.active === true,
      source,
      offsetMm,
      flip: o.flip === true,
    };
  } catch {
    return null;
  }
}

function writeSection(
  storage: SectionStorage,
  key: string,
  value: StoredSection,
): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // A full or refused store loses the remembered section, not the view.
  }
}

// ---------------------------------------------------------------------------
// The store both ends read: the panel writes it, the viewport draws from it.
// ---------------------------------------------------------------------------

export interface SectionViewState extends StoredSection {
  /** The storage key of the part being viewed, or null outside a part. */
  key: string | null;
  /**
   * The plane the viewport draws, resolved by the part page against its
   * datums ({@link resolveSectionPlane}); null when the source no longer
   * resolves. Not persisted: it is derived.
   */
  resolved: ScenePlane | null;
  setResolved: (plane: ScenePlane | null) => void;
  /** Load the section of one user's part (or reset outside a part). */
  setSubject: (key: string | null) => void;
  setActive: (active: boolean) => void;
  toggle: () => void;
  setSource: (source: SectionSource) => void;
  setOffset: (offsetMm: number) => void;
  setFlip: (flip: boolean) => void;
}

export function createSectionStore(storage: SectionStorage = defaultStorage()) {
  return create<SectionViewState>((set, get) => {
    const update = (patch: Partial<StoredSection>) => {
      const next: StoredSection = {
        active: get().active,
        source: get().source,
        offsetMm: get().offsetMm,
        flip: get().flip,
        ...patch,
      };
      set(next);
      const key = get().key;
      if (key !== null) writeSection(storage, key, next);
    };
    return {
      key: null,
      active: false,
      ...DEFAULT_SECTION,
      resolved: null,
      setResolved: (plane) => {
        const old = get().resolved;
        const same =
          old !== null &&
          plane !== null &&
          old.point.every((x, i) => x === plane.point[i]) &&
          old.normal.every((x, i) => x === plane.normal[i]) &&
          old.clearance === plane.clearance;
        if (!same && !(old === null && plane === null))
          set({ resolved: plane });
      },
      setSubject: (key) => {
        if (key === get().key) return;
        const stored = key === null ? null : readSection(storage, key);
        set({ key, ...(stored ?? { active: false, ...DEFAULT_SECTION }) });
      },
      setActive: (active) => update({ active }),
      toggle: () => update({ active: !get().active }),
      // An origin plane is a direction to look along, so it opens through the
      // middle. A datum or a face is a place the user chose: cut exactly there.
      setSource: (source) =>
        update({
          source,
          offsetMm: source.kind === "origin" ? null : 0,
          flip: false,
        }),
      setOffset: (offsetMm) =>
        update({ offsetMm: Number.isFinite(offsetMm) ? offsetMm : 0 }),
      setFlip: (flip) => update({ flip }),
    };
  });
}

/** THE section store of the part workspace. */
export const useSectionStore = createSectionStore();

/**
 * The active section's clip plane, or null while it is off or unresolved:
 * what every pick path outside r3f's own raycast (the edge band probe, the
 * pick marks, the face trace) reads to refuse what the section removed.
 */
export function useSectionClip(): Plane | null {
  const plane = useSectionStore((state) =>
    state.active ? state.resolved : null,
  );
  return useMemo(() => (plane === null ? null : clipPlaneOf(plane)), [plane]);
}

/** The clip plane right now, for per-frame readers outside React. */
let lastPlane: ScenePlane | null = null;
const lastClip = new Plane();
export function currentSectionClip(): Plane | null {
  const state = useSectionStore.getState();
  const plane = state.active ? state.resolved : null;
  if (plane === null) return null;
  if (plane !== lastPlane) {
    clipPlaneOf(plane, lastClip);
    lastPlane = plane;
  }
  return lastClip;
}
