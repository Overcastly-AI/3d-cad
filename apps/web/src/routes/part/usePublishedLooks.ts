/**
 * What the viewport is told to draw the part in: what the part stores, with the
 * look being tried in the material picker laid over it (`features/lookPreview`).
 */
import { useEffect, useMemo } from "react";

import type { BodyLumpInfo } from "../../api/materials";
import type { CustomMaterial } from "../../api/ownMaterials";
import type {
  BodyAppearance,
  FaceAppearance,
  ResolvedAppearances,
} from "../../api/parts";
import { bodyTints } from "../../features/appearances";
import {
  previewAppearances,
  previewFaces,
  previewMaterials,
  previewOf,
  previewTints,
  useLookPreview,
} from "../../features/lookPreview";
import { useBodyTintStore } from "../../viewport/bodyTints";
import { bodyLooks, placedLooks } from "../../viewport/looks/faceLooks";
import {
  NO_PART_LOOKS,
  usePartLookStore,
} from "../../viewport/looks/lookStore";

const NO_TINTS: ReadonlyMap<string, string> = new Map();
const NO_FACES: readonly FaceAppearance[] = [];

/** Geometry's answer, with the lists it was asked about. */
interface Placed {
  answer: ResolvedAppearances;
  appearances: readonly BodyAppearance[];
  faceAppearances: readonly FaceAppearance[];
}

export function usePublishedLooks({
  glb,
  appearances,
  evaluatedBodies,
  copies: stored,
  placed,
  whose,
  treeVersion,
  caughtUp,
}: {
  /** The drawn mesh's bytes. */
  glb: ArrayBuffer | undefined;
  appearances: readonly BodyAppearance[];
  evaluatedBodies: readonly BodyLumpInfo[];
  /** The part's own copies of the user's materials. */
  copies: readonly CustomMaterial[];
  /** Which faces the stored colors are on, when geometry was asked. */
  placed: Placed | null;
  /** Which body each face is on, while the picker is open. */
  whose: ResolvedAppearances | null;
  treeVersion: number | undefined;
  /** Everything here is the part at *treeVersion*. */
  caughtUp: boolean;
}): void {
  const shown = useLookPreview((state) => state.shown);
  const preview = previewOf(shown, treeVersion);
  const copies = preview?.kind === "material" ? preview.copies : stored;

  // An applied look gives way to the stored one once that is what is drawn.
  const drawn =
    shown?.phase === "saved" && caughtUp && treeVersion !== shown.version;
  useEffect(() => {
    if (drawn) useLookPreview.getState().clear();
  }, [drawn]);

  // A part with one plain look is not placed; a look tried on it may need it.
  const base = useMemo<Placed | null>(
    () =>
      placed ??
      (whose === null || preview === null || preview.kind === "material"
        ? null
        : { answer: whose, appearances, faceAppearances: NO_FACES }),
    [placed, whose, preview, appearances],
  );

  useEffect(() => {
    const store = useBodyTintStore.getState();
    store.setTints(bodyTints(previewAppearances(appearances, preview)));
  }, [appearances, preview]);
  useEffect(() => {
    useBodyTintStore.getState().setFaces(
      base === null || glb === undefined
        ? null
        : {
            glb,
            tints: previewTints(
              base.answer,
              whose ?? base.answer,
              base.appearances,
              preview,
            ),
          },
    );
  }, [base, whose, glb, preview]);
  useEffect(() => {
    usePartLookStore.setState({
      bodies: bodyLooks(
        previewMaterials(evaluatedBodies, preview),
        previewAppearances(appearances, preview),
        copies,
      ),
    });
  }, [evaluatedBodies, appearances, copies, preview]);
  useEffect(() => {
    const bodies = base?.answer.bodies ?? [];
    usePartLookStore.setState({
      placed:
        base === null || glb === undefined || bodies.length === 0
          ? null
          : {
              glb,
              looks: previewFaces(
                placedLooks(
                  {
                    ...base.answer,
                    bodies: [...previewMaterials(bodies, preview)],
                  },
                  previewAppearances(base.appearances, preview),
                  base.faceAppearances,
                  copies,
                ),
                base.answer.mesh_glb_id,
                preview,
              ),
            },
    });
  }, [base, glb, copies, preview]);
  useEffect(
    () => () => {
      useLookPreview.getState().clear();
      usePartLookStore.setState(NO_PART_LOOKS);
      useBodyTintStore.getState().setTints(NO_TINTS);
      useBodyTintStore.getState().setFaces(null);
    },
    [],
  );
}
