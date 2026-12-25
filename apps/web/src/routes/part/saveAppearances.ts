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
  faceAppearanceOf,
  faceKeyOf,
  sameFaceAppearances,
  winningEntries,
  withFaceAppearance,
} from "../../features/faceAppearances";

/** What to write, and what the user should know once it is written. */
export interface PlannedChange {
  change: AppearanceChange;
  notice?: string;
}

/** The change to make to the part as it is now; null when there is none. */
export type AppearancePlan = (
  part: PartResponse,
) => PlannedChange | null | Promise<PlannedChange | null>;

/** Plan and write, once more if the part changed in between. Returns what the
 * user should know about it; null when there was nothing to change. */
export async function saveAppearances(
  partId: string,
  plan: AppearancePlan,
): Promise<{ notice: string | null } | null> {
  const attempt = async () => {
    const part = await fetchPart(partId);
    const planned = await plan(part);
    if (planned === null) return null;
    await updatePartAppearances(partId, planned.change, part.tree_version);
    return { notice: planned.notice ?? null };
  };
  try {
    return await attempt();
  } catch (failure) {
    if (failure instanceof AppearanceRefusedError) throw failure;
    return await attempt();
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
  /** The colours on screen. */
  stored: readonly FaceAppearance[];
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
        { references: true },
      );
      if (now.mesh_glb_id !== shown.meshGlbId) {
        throw new AppearanceRefusedError(
          "The part was changed in another window, so the color was not applied. Pick the faces again on the new shape.",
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
        "A picked face cannot be told apart from another face of the part, so it cannot have its own color.",
      );
    }
    const next = withFaceAppearance(
      stored,
      entries,
      references,
      shown.picked,
      choice,
    );
    if (sameFaceAppearances(next, stored)) return null;
    const change = { face_appearances: next };
    const replaced = replacedNewer(shown, stored, entries, choice);
    if (replaced === 0) return { change };
    return {
      change,
      notice:
        replaced === 1
          ? "This replaced a newer color that another window had put on the face. Undo brings it back."
          : `This replaced newer colors that another window had put on ${replaced} of the faces. Undo brings them back.`,
    };
  };
}

/** How many picked faces had a colour that this window never showed. */
function replacedNewer(
  shown: PickedFaces,
  stored: readonly FaceAppearance[],
  entries: ResolvedAppearances["entries"],
  choice: AppearanceChoice | null,
): number {
  const [then, now] = [winningEntries(shown.entries), winningEntries(entries)];
  const said = (look: AppearanceChoice | null) =>
    look === null
      ? ""
      : `${look.finish} ${look.color.toLowerCase()} ${look.look ?? ""}`;
  return shown.picked.filter((face) => {
    const newer = said(faceAppearanceOf(stored, now, face));
    return (
      newer !== "" &&
      newer !== said(choice) &&
      newer !== said(faceAppearanceOf(shown.stored, then, face))
    );
  }).length;
}

/** Forget the colours of these stored entries, whatever else was coloured. */
export function dropFaceColoursPlan(
  dropped: readonly FaceAppearance[],
): AppearancePlan {
  const gone = new Set(dropped.map(faceKeyOf));
  return (part) => {
    const stored = part.face_appearances ?? [];
    const next = stored.filter((entry) => !gone.has(faceKeyOf(entry)));
    return next.length === stored.length
      ? null
      : { change: { face_appearances: next } };
  };
}
