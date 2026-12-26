/**
 * THE LOOK LIBRARY, typed. The data is `looks.json`: every look, the grain and
 * textures it uses, which look each material and each older finish has, and the
 * studio's lights. Nothing about how a look is drawn lives here, so the
 * viewport and a later picture renderer read the same file.
 */
import library from "./looks.json";

export type LookKey = keyof typeof library.looks;
export type SurfaceKey = keyof typeof library.surfaces;
export type LookTexture = "softwood" | "oak" | "plywood" | "osb" | "concrete";

/** How a surface's grain is made: from a photo, by formula, or not at all. */
export type SurfaceKind =
  "smooth" | "photo" | "wood" | "plies" | "glued" | "brushed" | "pebbled";

export interface Surface {
  kind: SurfaceKind;
  texture?: LookTexture;
  /** The size one copy of the texture covers, along the grain and across. */
  tile_mm?: readonly number[];
  /** Growth ring, ply or board thickness. */
  layer_mm?: number;
  /** The size of one pebble. */
  size_mm?: number;
  strength?: number;
}

export interface Look {
  label: string;
  group: string;
  color: string;
  metalness: number;
  roughness: number;
  opacity?: number;
  surface: SurfaceKey;
  /** It comes in any color (a coating, a plastic); steel does not. */
  any_color?: boolean;
}

export interface StudioBox {
  azimuth: number;
  elevation: number;
  width: number;
  height: number;
  level: number;
}

export interface Studio {
  floor: number;
  horizon: number;
  ceiling: number;
  boxes: readonly StudioBox[];
}

export const looks: Readonly<Record<LookKey, Look>> = library.looks as Record<
  LookKey,
  Look
>;
export const surfaces: Readonly<Record<SurfaceKey, Surface>> =
  library.surfaces as Record<SurfaceKey, Surface>;
export const studio: Studio = library.studio;

/** The look of each material. Its type names every key in the data, so a new
 * material without a look fails the typecheck where the app reads it. */
export const materialLooks = library.materials as Readonly<
  Record<keyof typeof library.materials, LookKey>
>;
/** The look an appearance stored without one is drawn with. */
export const finishLooks = library.finishes as Readonly<
  Record<keyof typeof library.finishes, LookKey>
>;

export function isLookKey(value: string | null | undefined): value is LookKey {
  return value != null && Object.hasOwn(library.looks, value);
}
