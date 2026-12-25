/** The viewport's right-click ways into the material picker. */
import type { Appearances } from "./useAppearances";

/** On the face under the pointer, and the body it is on where that is known. */
export function pickerMenuActions(
  { openOn, bodyOfFace }: Pick<Appearances, "openOn" | "bodyOfFace">,
  face: number | null,
) {
  const body = face === null ? null : bodyOfFace(face);
  const bodies = body === null ? null : [body];
  return {
    openMaterial: () => openOn("material", { bodies }),
    openAppearance: () => openOn("appearance", { bodies }),
    openFaceAppearance:
      face === null ? undefined : () => openOn("appearance", { faces: [face] }),
  };
}
