/**
 * `ModelMesh` in the realistic style: puts the part's looks on its mesh and
 * hands back the materials that draw them, one for each of the mesh's states, so
 * every state (hovered, selected, ghosted, hidden, sectioned) reads as it does
 * shaded. Null in the shaded style, which draws exactly as before.
 */
import { viewport } from "@loft/design/tokens";
import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo } from "react";
import type { BufferGeometry, Material, Plane } from "three";

import type { BodyHighlight } from "../ModelMesh";
import type { PartBodyView } from "../partView";
import { useDisplayStyle } from "./displayStyle";
import { type MeshLooks, NO_LOOK } from "./faceLooks";
import { LookMaterial } from "./lookMaterial";
import { usePartLookStore } from "./lookStore";
import { applyLooks, clearFaces } from "./lookSurface";

/** `ModelMesh`'s slots, and where the see-through twin of each is. */
const BASE = 0;
const FEATURE = 1;
const GHOST = 2;
const HIDDEN = 3;
const HOVER = 4;
const CLEAR = 5;
/** How strongly a highlight covers the look. */
const MARK = { selected: 0.72, feature: 0.78, face: 0.6, body: 0.45 } as const;

export interface BodyLooks {
  /** In `ModelMesh`'s slot order, then the see-through base, feature, hover. */
  materials: Material[];
  /** Whether some faces are see-through, so the mesh needs its slots. */
  layered: boolean;
  /** The slot to draw *face* in, given the one its state asks for. */
  slot: (face: number, state: number) => number;
}

interface BodyLooksInput {
  geometry: BufferGeometry | null;
  /** The bytes *geometry* was parsed from. */
  source: unknown;
  bodies: readonly PartBodyView[];
  /** Each body's faces, or null when the mesh cannot be split here. */
  bodyFaces: readonly (readonly number[])[] | null;
  /** Colors of a preview's own faces. */
  tints: ReadonlyMap<number, string> | null;
  highlight: BodyHighlight;
  /** The hover is on one face, not the whole body. */
  faceHovered: boolean;
  clip: Plane | null;
}

/** The looks of a mesh split here, body by body. */
function splitLooks(
  looks: ReturnType<typeof usePartLookStore.getState>["bodies"],
  bodies: readonly PartBodyView[],
  bodyFaces: readonly (readonly number[])[] | null,
): MeshLooks | null {
  const of = new Map(looks.map((one) => [`body:${one.id}`, one]));
  const drawn = bodies.map(
    (body) => of.get(body.key) ?? { id: body.key, look: NO_LOOK },
  );
  const [only] = drawn;
  if (only === undefined) return null;
  if (drawn.length === 1) return { kind: "whole", body: only };
  if (bodyFaces === null) return null;
  const faceBodies: (number | null)[] = [];
  bodyFaces.forEach((faces, body) => {
    for (const face of faces) faceBodies[face] = body;
  });
  return { kind: "faces", bodies: drawn, faceBodies, own: new Map() };
}

export function useBodyLooks({
  geometry,
  source,
  bodies,
  bodyFaces,
  tints,
  highlight,
  faceHovered,
  clip,
}: BodyLooksInput): BodyLooks | null {
  const realistic = useDisplayStyle() === "realistic";
  const invalidate = useThree((state) => state.invalidate);
  const looks = usePartLookStore((state) => state.bodies);
  const placed = usePartLookStore((state) => state.placed);

  const meshLooks = useMemo<MeshLooks | null>(() => {
    if (!realistic || geometry === null) return null;
    const found: MeshLooks = (placed !== null && placed.glb === source
      ? placed.looks
      : splitLooks(looks, bodies, bodyFaces)) ?? {
      kind: "whole",
      body: { id: "", look: NO_LOOK },
    };
    if (tints === null || tints.size === 0) return found;
    const own = new Map(found.kind === "faces" ? found.own : []);
    for (const [face, color] of tints) {
      own.set(face, { look: "plastic_molded", color, turned: false });
    }
    return found.kind === "faces"
      ? { ...found, own }
      : {
          kind: "faces",
          bodies: [found.body],
          faceBodies: Array.from(
            { length: Math.max(0, ...own.keys()) + 1 },
            () => 0,
          ),
          own,
        };
  }, [realistic, geometry, source, placed, looks, bodies, bodyFaces, tints]);

  const materials = useMemo(() => {
    if (!realistic) return null;
    const solid = () => new LookMaterial(false);
    const clear = () => new LookMaterial(true);
    const ghost = clear();
    ghost.opacity = viewport.preview.surfaceOpacity;
    const hidden = solid();
    hidden.visible = false;
    return [
      solid(),
      solid(),
      ghost,
      hidden,
      solid(),
      clear(),
      clear(),
      clear(),
    ] as const;
  }, [realistic]);
  useEffect(
    () => () => materials?.forEach((material) => material.dispose()),
    [materials],
  );

  useLayoutEffect(() => {
    if (geometry === null || meshLooks === null) return;
    applyLooks(geometry, meshLooks);
    invalidate();
  }, [geometry, meshLooks, invalidate]);

  useEffect(() => {
    if (materials === null) return;
    const [base, feature, , , hover, clearBase, clearFeature, clearHover] =
      materials;
    for (const one of [base, clearBase]) {
      if (highlight === "selected") {
        one.setMark(viewport.selectedSurfaceTint, MARK.selected);
      } else if (highlight === "hover" && !faceHovered) {
        one.setMark(viewport.hoverSurfaceTint, MARK.body);
      } else one.setMark(null);
    }
    for (const one of [feature, clearFeature]) {
      one.setMark(viewport.featureSelect.faceTint, MARK.feature);
    }
    for (const one of [hover, clearHover]) {
      one.setMark(viewport.facePick.hoverTint, MARK.face);
    }
    invalidate();
  }, [materials, highlight, faceHovered, invalidate]);

  useEffect(() => {
    if (materials === null) return;
    for (const material of materials) {
      material.clippingPlanes = clip === null ? [] : [clip];
      material.needsUpdate = true;
    }
    invalidate();
  }, [materials, clip, invalidate]);

  return useMemo(() => {
    if (materials === null || meshLooks === null || geometry === null) {
      return null;
    }
    const clear = clearFaces(geometry, meshLooks);
    return {
      materials: [...materials],
      layered: clear !== null,
      slot: (face, state) => {
        if (clear?.has(face) !== true) return state;
        if (state === BASE) return CLEAR;
        if (state === FEATURE) return CLEAR + 1;
        return state === HOVER ? CLEAR + 2 : state === GHOST ? GHOST : HIDDEN;
      },
    };
  }, [materials, meshLooks, geometry]);
}
