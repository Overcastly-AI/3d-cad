/**
 * TRYING A LOOK ON THE MODEL without storing it (the material picker's hover).
 *
 * A preview is laid over what the part stores, each time the viewport is told
 * what to draw. Nothing is written to the part, its history or the query cache,
 * so taking the preview away is all it takes to put the model back.
 *
 * It belongs to one version of the part: once the part changes under it (an
 * undo, another window) it draws nothing. Applying it holds it on screen until
 * the saved part is drawn, or takes it away if the save fails.
 */
import { create } from "zustand";

import type { BodyLumpInfo, MaterialKey } from "../api/materials";
import type { CustomMaterial } from "../api/ownMaterials";
import type { BodyAppearance, ResolvedAppearances } from "../api/parts";
import type { MeshLooks } from "../viewport/looks/faceLooks";
import { storedLook } from "../viewport/looks/lookTypes";
import {
  type AppearanceChoice,
  appearanceTint,
  type GrainTurn,
  withAppearance,
} from "./appearances";
import { placedTints, winningEntries } from "./faceAppearances";

export type LookPreview =
  /** What each body would be made of, and the user's own among them. */
  | {
      kind: "material";
      bodies: ReadonlyMap<string, MaterialKey | null>;
      copies: readonly CustomMaterial[];
    }
  /** Bodies in another look; null is their material's own. */
  | {
      kind: "bodies";
      bodyIds: readonly string[];
      choice: AppearanceChoice | GrainTurn | null;
    }
  /** Faces of one mesh in another look; null is their body's. */
  | {
      kind: "faces";
      mesh: string | null;
      faces: readonly number[];
      choice: AppearanceChoice | null;
    };

/** `trying` under the pointer, `saving` once applied, `saved` until drawn. */
export type PreviewPhase = "trying" | "saving" | "saved";

interface LookPreviewState {
  shown: {
    preview: LookPreview;
    phase: PreviewPhase;
    /** The version of the part it was tried on. */
    version: number | undefined;
  } | null;
  /** Try *preview*; ignored while an applied one is on its way. */
  tryOn: (preview: LookPreview, version: number | undefined) => void;
  /** Take back what is only being tried. Says whether there was anything. */
  putBack: () => boolean;
  /** Hold what is applied on screen until *save* has settled: true when it
   * stored something, which is then drawn. False puts the model back. */
  apply: (
    preview: LookPreview,
    version: number | undefined,
    save: Promise<boolean>,
  ) => Promise<boolean>;
  clear: () => void;
}

export const useLookPreview = create<LookPreviewState>((set, get) => ({
  shown: null,
  tryOn: (preview, version) => {
    const { shown } = get();
    if (shown !== null && shown.phase !== "trying") return;
    set({ shown: { preview, phase: "trying", version } });
  },
  putBack: () => {
    if (get().shown?.phase !== "trying") return false;
    set({ shown: null });
    return true;
  },
  apply: async (preview, version, save) => {
    const held = { preview, phase: "saving" as const, version };
    set({ shown: held });
    let ok = false;
    try {
      ok = await save;
    } finally {
      // Unless the page left, or something else is shown, in the meantime.
      if (get().shown === held) {
        set({ shown: ok ? { ...held, phase: "saved" } : null });
      }
    }
    return ok;
  },
  clear: () => set({ shown: null }),
}));

/** What to draw over a part at *version*: a tried look only on its own. */
export function previewOf(
  shown: LookPreviewState["shown"],
  version: number | undefined,
): LookPreview | null {
  if (shown === null) return null;
  if (shown.phase === "trying" && shown.version !== version) return null;
  return shown.preview;
}

/** The bodies with a tried material in place of their own. */
export function previewMaterials<
  T extends Pick<BodyLumpInfo, "base_feature_id" | "material">,
>(bodies: readonly T[], preview: LookPreview | null): readonly T[] {
  if (preview?.kind !== "material") return bodies;
  return bodies.map((body) => {
    const material = preview.bodies.get(body.base_feature_id);
    return material === undefined ? body : { ...body, material };
  });
}

/** The stored body appearances with a tried one in place. */
export function previewAppearances(
  stored: readonly BodyAppearance[],
  preview: LookPreview | null,
): readonly BodyAppearance[] {
  return preview?.kind === "bodies"
    ? withAppearance(stored, preview.bodyIds, preview.choice)
    : stored;
}

/** A mesh's looks with tried faces in place. */
export function previewFaces(
  looks: MeshLooks,
  mesh: string | null,
  preview: LookPreview | null,
): MeshLooks {
  if (
    preview?.kind !== "faces" ||
    preview.mesh !== mesh ||
    looks.kind !== "faces"
  ) {
    return looks;
  }
  const own = new Map(looks.own);
  for (const face of preview.faces) {
    if (preview.choice === null) own.delete(face);
    else own.set(face, storedLook(preview.choice));
  }
  return { ...looks, own };
}

/** The shaded style's tint of every face, with what is tried in place. *whose*
 * says which body each face is on: *placed* itself, when it was asked to. */
export function previewTints(
  placed: ResolvedAppearances,
  whose: ResolvedAppearances,
  stored: readonly BodyAppearance[],
  preview: LookPreview | null,
): ReadonlyMap<number, string> {
  const tints = placedTints(placed);
  if (preview === null || preview.kind === "material") return tints;
  const out = new Map(tints);
  const ids = (whose.bodies ?? []).map((body) => body.base_feature_id);
  const colors = new Map(
    previewAppearances(stored, preview)
      .filter((one) => one.material_look !== true)
      .map((one) => [one.base_feature_id, one.color]),
  );
  const faceBodies = whose.face_bodies ?? [];
  const put = (face: number, color: string | undefined) => {
    if (color === undefined) out.delete(face);
    else out.set(face, appearanceTint(color));
  };
  const ofBody = (face: number) => {
    const body = faceBodies[face];
    return body == null ? undefined : colors.get(ids[body] ?? "");
  };
  const own = winningEntries(placed.entries);
  faceBodies.forEach((_, face) => {
    if (!own.has(face)) put(face, ofBody(face));
  });
  if (preview.kind === "faces" && preview.mesh === placed.mesh_glb_id) {
    for (const face of preview.faces) {
      put(face, preview.choice?.color ?? ofBody(face));
    }
  }
  return out;
}
