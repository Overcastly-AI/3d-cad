/**
 * Writing the part's colours (APPEARANCE, APPEARANCE-PER-FACE). A write replaces
 * the part's whole list, so it is always made from the list the part has now,
 * not the one on screen: a second window's colours, or a teammate's, stay.
 */
import {
  type AppearanceChange,
  placeAppearances,
  updatePartAppearances,
} from "../../api/appearances";
import { fetchEvaluationRequest } from "../../api/measure";
import {
  type AppearanceFace,
  type FaceAppearance,
  fetchPart,
  type PartResponse,
  type ResolvedAppearances,
} from "../../api/parts";
import type { AppearanceChoice } from "../../features/appearances";
import {
  sameFaceAppearances,
  withFaceAppearance,
} from "../../features/faceAppearances";

/** The change to make to the part as it is now; null when there is none. */
export type AppearancePlan = (
  part: PartResponse,
) => AppearanceChange | null | Promise<AppearanceChange | null>;

/** Plan and write, once more if the part changed in between. */
export async function saveAppearances(
  partId: string,
  plan: AppearancePlan,
): Promise<void> {
  const attempt = async () => {
    const part = await fetchPart(partId);
    const change = await plan(part);
    return change === null
      ? null
      : () => updatePartAppearances(partId, change, part.tree_version);
  };
  try {
    await (
      await attempt()
    )?.();
  } catch (failure) {
    if (failure instanceof AppearanceRefusedError) throw failure;
    await (
      await attempt()
    )?.();
  }
}

/** A colour that is not applied, for a reason the user can act on. */
export class AppearanceRefusedError extends Error {}

/** The faces the user picked, on the part as their window shows it. */
export interface PickedFaces {
  partId: string;
  /** The mesh the picks number, and the tree version it was read at. */
  meshGlbId: string | null;
  treeVersion: number | undefined;
  /** Show the part as it was before this feature (it is being edited). */
  before: string | undefined;
  picked: readonly number[];
  references: readonly (AppearanceFace | null)[];
  entries: ResolvedAppearances["entries"];
}

/** Set the picked faces to *choice* (null: back to their body's colour). */
export function faceColourPlan(
  shown: PickedFaces,
  choice: AppearanceChoice | null,
): AppearancePlan {
  return async (part) => {
    const stored = part.face_appearances ?? [];
    let { references, entries } = shown;
    if (part.tree_version !== shown.treeVersion) {
      // Changed since this window read it. The picks are numbers in this
      // window's mesh, so they hold only if the part still has that mesh.
      const now = await placeAppearances(
        await fetchEvaluationRequest(shown.partId, shown.before),
        [],
        stored,
        true,
      );
      if (now.mesh_glb_id !== shown.meshGlbId) {
        throw new AppearanceRefusedError(
          "The part was changed in another window, so the colour was not applied. Pick the faces again on the new shape.",
        );
      }
      references = now.faces ?? [];
      entries = now.entries;
    }
    if (
      choice !== null &&
      shown.picked.some((face) => (references[face] ?? null) === null)
    ) {
      throw new AppearanceRefusedError(
        "A picked face cannot be told apart from another face of the part, so it cannot have its own colour.",
      );
    }
    const next = withFaceAppearance(
      stored,
      entries,
      references,
      shown.picked,
      choice,
    );
    return sameFaceAppearances(next, stored)
      ? null
      : { face_appearances: next };
  };
}

/** Forget the colours of these stored entries, whatever else was coloured. */
export function dropFaceColoursPlan(
  dropped: readonly FaceAppearance[],
): AppearancePlan {
  const gone = new Set(dropped.map((entry) => entry.topo_name));
  return (part) => {
    const stored = part.face_appearances ?? [];
    const next = stored.filter((entry) => !gone.has(entry.topo_name));
    return next.length === stored.length ? null : { face_appearances: next };
  };
}
