/** The viewport's right-click ways into the material picker. */
import type { Appearances } from "./useAppearances";

/** On the face under the pointer or the body it is on; else the whole part. */
export function pickerMenuActions(
  { openOn }: Pick<Appearances, "openOn">,
  face: number | null,
) {
  return {
    openMaterial: () => openOn("material", { under: face }),
    openAppearance: () => openOn("appearance", { under: face }),
    openFaceAppearance:
      face === null ? undefined : () => openOn("appearance", { faces: [face] }),
  };
}
