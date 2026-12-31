/**
 * Which look each face of a mesh is drawn with, and which body it is on. The
 * body matters as much as the look: wood grain runs along ITS length, from ITS
 * corner, whatever else shares the mesh.
 */
import type { MaterialKey } from "../../api/materials";
import type { CustomMaterial } from "../../api/ownMaterials";
import type {
  BodyAppearance,
  FaceAppearance,
  ResolvedAppearances,
} from "../../api/parts";
import { winningEntries } from "../../features/faceAppearances";
import {
  bodyLook,
  type DrawnLook,
  materialLook,
  storedLook,
} from "./lookTypes";

/** One body's look and the id its grain is told apart by. */
export interface BodyLook {
  id: string;
  look: DrawnLook;
}

/** A mesh's looks: one body for all of it, or face by face. */
export type MeshLooks =
  | { kind: "whole"; body: BodyLook }
  | {
      kind: "faces";
      bodies: readonly BodyLook[];
      /** Per face, its body as an index into `bodies`. */
      faceBodies: readonly (number | null)[];
      /** The faces with a look of their own. */
      own: ReadonlyMap<number, DrawnLook>;
    };

export const NO_LOOK: DrawnLook = materialLook(null);

/** The look face *face* is drawn with. */
export function lookOfFace(looks: MeshLooks, face: number): DrawnLook {
  if (looks.kind === "whole") return looks.body.look;
  const own = looks.own.get(face);
  if (own !== undefined) return own;
  const body = looks.faceBodies[face] ?? null;
  return body === null ? NO_LOOK : (looks.bodies[body]?.look ?? NO_LOOK);
}

/** Every body's look, from what is stored and what each is made of. */
export function bodyLooks(
  bodies: readonly { base_feature_id: string; material?: MaterialKey | null }[],
  appearances: readonly BodyAppearance[],
  copies: readonly CustomMaterial[],
): BodyLook[] {
  const stored = new Map(appearances.map((a) => [a.base_feature_id, a]));
  return bodies.map((body) => ({
    id: body.base_feature_id,
    look: bodyLook(
      stored.get(body.base_feature_id),
      body.material ?? null,
      copies,
    ),
  }));
}

/** Geometry's answer (asked `with_bodies`) as looks. */
export function placedLooks(
  placed: ResolvedAppearances,
  appearances: readonly BodyAppearance[],
  faceAppearances: readonly FaceAppearance[],
  copies: readonly CustomMaterial[],
): MeshLooks {
  const own = new Map<number, DrawnLook>();
  for (const [face, index] of winningEntries(placed.entries)) {
    const entry = faceAppearances[index];
    if (entry !== undefined) own.set(face, storedLook(entry));
  }
  return {
    kind: "faces",
    bodies: bodyLooks(placed.bodies ?? [], appearances, copies),
    faceBodies: placed.face_bodies ?? [],
    own,
  };
}
