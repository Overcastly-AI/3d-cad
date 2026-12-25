/** The viewport's right-click ways into the material picker. */
import type { Appearances } from "./useAppearances";

/** What was right-clicked: a face, a body whose face is not known, or empty
 * space, which stands for the whole part. */
export type MenuTarget = { face: number } | "body" | "part";

export interface PickerActions {
  openMaterial: () => void;
  openAppearance: () => void;
}

/** Never the whole part in place of a body that is not known: then nothing is
 * chosen, and the picker asks for a body. */
export function pickerMenuActions(
  { openOn }: Pick<Appearances, "openOn">,
  target: MenuTarget,
): PickerActions {
  const on =
    target === "part"
      ? {}
      : target === "body"
        ? { bodies: [] }
        : { under: target.face };
  return {
    openMaterial: () => openOn("material", on),
    openAppearance: () => openOn("appearance", on),
  };
}
