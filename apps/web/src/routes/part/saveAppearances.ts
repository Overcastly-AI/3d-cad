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
  type BodyAppearance,
  type FaceAppearance,
  type PartResponse,
  type ResolvedAppearances,
} from "../../api/parts";
import {
  type AppearanceChoice,
  choiceOf,
  type GrainTurn,
  sameAppearances,
  withAppearance,
} from "../../features/appearances";
import {
  faceAppearanceOf,
  faceKeyOf,
  sameFaceAppearances,
  winningEntries,
  withFaceAppearance,
} from "../../features/faceAppearances";

import {
  EditRefusedError,
  type LastSave,
  type Planned,
  savePart,
  setsUnseen,
} from "./savePart";

/** The change to make to the part as it is now. */
export type AppearancePlan = (
  part: PartResponse,
  seen?: PartResponse,
) => Planned<AppearanceChange> | Promise<Planned<AppearanceChange>>;

export type LastAppearance = LastSave<AppearanceChange>;

const holds = (change: AppearanceChange, part: PartResponse) =>
  (change.appearances === undefined ||
    sameAppearances(change.appearances, part.appearances ?? [])) &&
  (change.face_appearances === undefined ||
    sameFaceAppearances(change.face_appearances, part.face_appearances ?? []));

/** Plan and save. Resolves to whether anything was stored. */
export const saveAppearances = (
  partId: string,
  plan: AppearancePlan,
  shown?: PartResponse,
  last: LastAppearance = { current: null },
): Promise<boolean> =>
  savePart<AppearanceChange>({
    partId,
    what: "This color",
    shown,
    last,
    plan,
    has: holds,
    send: (change, version) => updatePartAppearances(partId, change, version),
  });

/** Every body's look, by body. */
const byBody = (appearances: readonly BodyAppearance[]) =>
  new Map(
    appearances.map((entry) => [
      entry.base_feature_id,
      JSON.stringify([choiceOf(entry), entry.material_look ?? false]),
    ]),
  );

/** Set these bodies to *choice* (null: back to their material's look). */
export function bodyColourPlan(
  bodyIds: readonly string[],
  choice: AppearanceChoice | GrainTurn | null,
): AppearancePlan {
  return (part, seen = part) => {
    const stored = part.appearances ?? [];
    const next = withAppearance(stored, bodyIds, choice);
    return {
      change: sameAppearances(next, stored) ? null : { appearances: next },
      unseen: setsUnseen(
        byBody(seen.appearances ?? []),
        byBody(stored),
        byBody(next),
      ),
    };
  };
}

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
  return async (part, seen) => {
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
        throw new EditRefusedError(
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
      throw new EditRefusedError(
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
    return {
      change: sameFaceAppearances(next, stored)
        ? null
        : { face_appearances: next },
      unseen: replacesNewer(shown, seen, stored, entries, choice),
    };
  };
}

/** Whether a picked face has a colour that this window never showed. */
function replacesNewer(
  shown: PickedFaces,
  seen: PartResponse | undefined,
  stored: readonly FaceAppearance[],
  entries: ResolvedAppearances["entries"],
  choice: AppearanceChoice | null,
): boolean {
  const [then, now] = [winningEntries(shown.entries), winningEntries(entries)];
  const said = (look: AppearanceChoice | null) =>
    look === null
      ? ""
      : `${look.finish} ${look.color.toLowerCase()} ${look.look ?? ""}`;
  return shown.picked.some((face) => {
    const newer = said(faceAppearanceOf(stored, now, face));
    const entry = stored[now.get(face) ?? -1];
    // Stored from here, on a screen that does not show it yet.
    const ours = (seen?.face_appearances ?? []).some(
      (known) => entry !== undefined && sameFaceAppearances([known], [entry]),
    );
    return (
      !ours &&
      newer !== "" &&
      newer !== said(choice) &&
      newer !== said(faceAppearanceOf(shown.stored, then, face))
    );
  });
}

/** Forget the colours of these stored entries, whatever else was coloured. */
export function dropFaceColoursPlan(
  dropped: readonly FaceAppearance[],
): AppearancePlan {
  const gone = new Map(dropped.map((entry) => [faceKeyOf(entry), entry]));
  return (part) => {
    const stored = part.face_appearances ?? [];
    const next = stored.filter((entry) => !gone.has(faceKeyOf(entry)));
    return {
      change: next.length === stored.length ? null : { face_appearances: next },
      unseen: stored.some((entry) => {
        const was = gone.get(faceKeyOf(entry));
        return was !== undefined && !sameFaceAppearances([was], [entry]);
      }),
    };
  };
}
