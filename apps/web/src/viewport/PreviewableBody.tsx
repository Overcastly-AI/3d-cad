/**
 * THE BODY, OR THE BODY AS IT WOULD BE. While Fillet or Chamfer has a shaded
 * preview, the part's own mesh stays mounted and is not drawn, and the preview
 * is drawn in its place with the faces the blend made tinted by corner.
 *
 * The part's mesh keeps every job but being seen: it publishes the pick
 * surface, the bounds and the per-body split, so picks resolve against the
 * body before the feature and the camera never re-frames for a preview. The
 * preview publishes nothing.
 *
 * With no `glb` (no body yet, or a saved feature still rebuilding) there is no
 * part mesh, and only a preview that has just been SAVED is drawn: it holds the
 * screen until the rebuilt body is here, instead of an empty viewport.
 *
 * Only the part a preview was built from draws it (`partId`): the store
 * outlives a route change, and an assembly or another part is a viewport too.
 */
import { viewport } from "@loft/design/tokens";
import { useThree } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { BufferGeometry } from "three";

import { useBlendPreviewStore } from "../features/blendPreviewStore";
import { useStepShapeStore } from "../features/shapeBefore";
import { ModelMesh, type ModelMeshProps } from "./ModelMesh";
import { useViewportPickStamp } from "./pickStamp";
import { StepShapeLayer } from "./StepShapeLayer";

export type { BodyHighlight } from "./ModelMesh";

export function PreviewableBody({
  glb,
  partId,
  onGeometry,
  ...props
}: Omit<ModelMeshProps, "glb"> & {
  glb: ArrayBuffer | undefined;
  partId: string | undefined;
}) {
  const shown = useBlendPreviewStore((s) =>
    s.shown?.partId === partId && (glb !== undefined || s.landing !== null)
      ? s.shown
      : null,
  );
  const updating = useBlendPreviewStore((s) => s.updating);
  /** The preview's mesh is parsed: only then does it replace the body. */
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (shown === null) setDrawn(false);
  }, [shown]);
  const previewing = shown !== null && drawn;
  /** The step pointed at in the timeline: the part before it, over this one. */
  const step = useStepShapeStore((s) =>
    s.shown?.partId === partId ? s.shown : null,
  );
  const [now, setNow] = useState<BufferGeometry | null>(null);
  // A mesh that goes takes its own effects with it, and r3f asks for no frame
  // on a removal: without this the last picture of it stays on the canvas.
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    invalidate();
  }, [glb, shown, previewing, step, invalidate]);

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
      setNow(geometry);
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
      {glb !== undefined ? (
        <ModelMesh
          {...props}
          glb={glb}
          onGeometry={partGeometry}
          veiled={previewing || step !== null}
        />
      ) : null}
      {step !== null ? (
        <StepShapeLayer shape={step} now={glb === undefined ? null : now} />
      ) : null}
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
