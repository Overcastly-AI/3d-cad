/**
 * THE BODY, OR THE BODY AS IT WOULD BE. While Fillet or Chamfer has a shaded
 * preview, the part's own mesh stays mounted and is not drawn, and the preview
 * is drawn in its place with the faces the blend made tinted by corner.
 *
 * The part's mesh keeps every job but being seen: it publishes the pick
 * surface, the bounds and the per-body split, so picks resolve against the
 * body before the feature and the camera never re-frames for a preview. The
 * preview publishes nothing.
 */
import { viewport } from "@loft/design/tokens";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { BufferGeometry } from "three";

import { useBlendPreviewStore } from "../features/blendPreviewStore";
import { ModelMesh, type ModelMeshProps } from "./ModelMesh";
import { useViewportPickStamp } from "./pickStamp";

export type { BodyHighlight } from "./ModelMesh";

export function PreviewableBody({ onGeometry, ...props }: ModelMeshProps) {
  const shown = useBlendPreviewStore((s) => s.shown);
  const updating = useBlendPreviewStore((s) => s.updating);
  /** The preview's mesh is parsed: only then does it replace the body. */
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (shown === null) setDrawn(false);
  }, [shown]);
  const previewing = shown !== null && drawn;

  const tints = useMemo(
    () =>
      shown === null
        ? null
        : new Map(
            [...shown.faces].map(([face, corner]) => [
              face,
              viewport.blendPreview[corner],
            ]),
          ),
    [shown],
  );
  const partGeometry = useCallback(
    (geometry: BufferGeometry) => {
      onGeometry?.(geometry);
      // The saved feature's own mesh is here: the stand-in is done.
      const { landing, landed } = useBlendPreviewStore.getState();
      if (landing === "rebuilt") landed();
    },
    [onGeometry],
  );
  const previewGeometry = useCallback(() => setDrawn(true), []);
  const previewError = useCallback((error: Error) => {
    useBlendPreviewStore.getState().fail({ message: error.message, edges: [] });
  }, []);

  /** QA hooks: what is on screen, and how many faces the blend made. */
  useViewportPickStamp(
    "blendPreview",
    previewing ? (updating ? "updating" : "shown") : null,
  );
  useViewportPickStamp(
    "blendPreviewFaces",
    previewing ? shown.faces.size : null,
  );
  return (
    <>
      <ModelMesh {...props} onGeometry={partGeometry} veiled={previewing} />
      {shown !== null ? (
        <ModelMesh
          preview
          glb={shown.glb}
          faceTints={tints}
          onGeometry={previewGeometry}
          onError={previewError}
        />
      ) : null}
    </>
  );
}
