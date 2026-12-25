/** The Appearance panel's face pick, over the body in the viewport. */
import { AppearanceFaceOverlay } from "../../viewport/AppearanceFaceOverlay";
import { type DrawnBody, useDrawnOverlay, useOnScreen } from "./bodyOverlay";
import type { Appearances } from "./useAppearances";

export function AppearanceFaces({
  appearances,
  drawnBody,
}: {
  appearances: Appearances;
  drawnBody: DrawnBody;
}) {
  const { picking, faces } = appearances;
  const { overlay } = useDrawnOverlay(drawnBody, picking);
  // A picked face is a number in the mesh asked for, so only that mesh is
  // clicked on.
  const onScreen = useOnScreen(drawnBody.meshId);
  if (!picking || !onScreen) return null;
  return (
    <AppearanceFaceOverlay
      faces={overlay?.faces ?? null}
      picked={faces.picked}
      onToggle={faces.toggle}
    />
  );
}
