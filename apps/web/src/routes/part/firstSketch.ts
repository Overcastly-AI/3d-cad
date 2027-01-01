/**
 * A component started on a face opens with a sketch on that face: its own XY
 * plane, which is there (docs/design/one-file, slice 3). Asked once, in this
 * window, so going back to the part or reloading it starts nothing.
 */
import { useEffect } from "react";

import type { SketchPlaneSpec } from "../../sketch/plane";

let asked: string | null = null;

export function askFirstSketch(partId: string): void {
  asked = partId;
}

export function useFirstSketch(
  partId: string,
  /** The part's features are read, and there are none. */
  empty: boolean,
  startSketchOn: (plane: SketchPlaneSpec) => void,
): void {
  useEffect(() => {
    if (!empty || asked !== partId) return;
    asked = null;
    startSketchOn({ kind: "origin", base: "XY" });
  }, [partId, empty, startSketchOn]);
}
