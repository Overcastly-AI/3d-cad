/** What a body or a face is drawn as in the realistic display style. */
import {
  finishLooks,
  isLookKey,
  looks,
  materialLooks,
} from "@loft/design/looks";
import type { Look, LookKey } from "@loft/design/looks";

import type { LibraryMaterialKey, MaterialKey } from "../../api/materials";
import type { AppearanceFinish } from "../../api/parts";

export interface DrawnLook {
  look: LookKey;
  /** Its sRGB color, `#rrggbb`: the look's own unless the user chose one. */
  color: string;
  /** The grain runs across the body instead of along it. */
  turned: boolean;
}

/** An appearance as it is stored, on a body or on a face. */
export interface StoredLook {
  finish: AppearanceFinish;
  color: string;
  look?: string | null | undefined;
  turned?: boolean | null | undefined;
  /** Only `turned` is its own; the rest is its material's. */
  material_look?: boolean | null | undefined;
}

// Both fail the typecheck when a material or a finish has no look.
const OF_MATERIAL: Readonly<Record<LibraryMaterialKey, LookKey>> =
  materialLooks;
const OF_FINISH: Readonly<Record<AppearanceFinish, LookKey>> = finishLooks;

export const lookOf = (drawn: DrawnLook): Look => looks[drawn.look];

export const isClear = (drawn: DrawnLook): boolean =>
  (lookOf(drawn).opacity ?? 1) < 1;

/** The look a material gives a body that has no appearance of its own. */
export function materialLook(material: MaterialKey | null): DrawnLook {
  const look =
    (OF_MATERIAL as Readonly<Record<string, LookKey>>)[material ?? ""] ??
    "unassigned";
  return { look, color: looks[look].color, turned: false };
}

/** A stored appearance. One from before looks existed, or with a look this Loft
 * does not have, is drawn by its finish. */
export function storedLook(stored: StoredLook): DrawnLook {
  return {
    look: isLookKey(stored.look) ? stored.look : OF_FINISH[stored.finish],
    color: stored.color.toLowerCase(),
    turned: stored.turned === true,
  };
}

/** A body's look: its appearance, else what it is made of. */
export const bodyLook = (
  stored: StoredLook | null | undefined,
  material: MaterialKey | null,
): DrawnLook => {
  if (stored == null) return materialLook(material);
  return stored.material_look === true
    ? { ...materialLook(material), turned: stored.turned === true }
    : storedLook(stored);
};
