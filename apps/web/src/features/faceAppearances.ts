/**
 * Face appearances (APPEARANCE-PER-FACE), the pure half: a machined face, a
 * sealing face, a painted panel in its own colour over its body's.
 *
 * Geometry decides which faces a stored entry colours; nothing here guesses.
 * An edit is made on the faces the user picked, by their number in the mesh on
 * screen, and turned into the part's whole intended list, as a body's is.
 */
import type {
  AppearanceFace,
  FaceAppearance,
  ResolvedAppearances,
} from "../api/parts";
import { type AppearanceChoice, appearanceTint, choiceOf } from "./appearances";

type Entries = ResolvedAppearances["entries"];

/** What the panel says about colours that are stored but not shown. */
export interface HiddenFaceColours {
  text: string;
  /** Their positions in the stored list, for Clear them. */
  indices: readonly number[];
}

/** The entry that colours each face: the one for the fewest faces (a piece's
 * own colour over the whole face's), a later one over an earlier. */
export function winningEntries(entries: Entries): ReadonlyMap<number, number> {
  const winner = new Map<number, number>();
  entries.forEach((entry, index) => {
    if (entry.state !== "shown") return;
    const faces = entry.faces ?? [];
    for (const face of faces) {
      const held = winner.get(face);
      const heldSize =
        held === undefined
          ? Number.POSITIVE_INFINITY
          : (entries[held]?.faces ?? []).length;
      if (faces.length <= heldSize) winner.set(face, index);
    }
  });
  return winner;
}

/** A face's own appearance, or null when it shows its body's. */
export function faceAppearanceOf(
  stored: readonly FaceAppearance[],
  winners: ReadonlyMap<number, number>,
  face: number,
): AppearanceChoice | null {
  const index = winners.get(face);
  const entry = index === undefined ? undefined : stored[index];
  return entry === undefined ? null : choiceOf(entry);
}

/** What makes two references the same face: a cut through two bodies names a
 * face of each alike, so the body counts too. */
export const faceKeyOf = (face: AppearanceFace): string =>
  `${face.base_feature_id} ${face.topo_name}`;

/**
 * The part's face appearances with the *picked* faces set to *choice* (null
 * clears them back to their body's colour). An entry that also covers faces
 * not picked (the pieces of a face a slot has cut) keeps colouring those, each
 * now by its own reference. Entries that colour nothing now are kept. A face
 * without a reference (nothing tells it from another) takes no colour.
 */
export function withFaceAppearance(
  stored: readonly FaceAppearance[],
  entries: Entries,
  references: readonly (AppearanceFace | null)[],
  picked: readonly number[],
  choice: AppearanceChoice | null,
): FaceAppearance[] {
  const targets = new Set(picked);
  const winners = winningEntries(entries);
  const kept: FaceAppearance[] = [];
  const written = new Map<string, FaceAppearance>();
  const write = (
    face: number,
    look: Pick<FaceAppearance, "finish" | "color" | "look">,
  ) => {
    const reference = references[face];
    if (reference === undefined || reference === null) return;
    written.set(faceKeyOf(reference), {
      ...reference,
      finish: look.finish,
      color: look.color,
      ...(look.look == null ? {} : { look: look.look }),
    });
  };
  stored.forEach((entry, index) => {
    const placed = entries[index];
    const faces = placed?.state === "shown" ? (placed.faces ?? []) : [];
    if (!faces.some((face) => targets.has(face))) {
      kept.push(entry);
      return;
    }
    for (const face of faces) {
      if (!targets.has(face) && winners.get(face) === index) write(face, entry);
    }
  });
  if (choice !== null) for (const face of targets) write(face, choice);
  return [
    ...kept.filter((entry) => !written.has(faceKeyOf(entry))),
    ...written.values(),
  ];
}

/** Every coloured face's tint by its number in the mesh. */
export function placedTints(
  placed: Pick<ResolvedAppearances, "palette" | "face_colors">,
): ReadonlyMap<number, string> {
  const tints = placed.palette.map(appearanceTint);
  const out = new Map<number, string>();
  placed.face_colors.forEach((color, face) => {
    const tint = color === null ? undefined : tints[color];
    if (tint !== undefined) out.set(face, tint);
  });
  return out;
}

/** Whether two face lists store the same colours for the same faces. */
export function sameFaceAppearances(
  a: readonly FaceAppearance[],
  b: readonly FaceAppearance[],
): boolean {
  const said = (entry: FaceAppearance) =>
    `${faceKeyOf(entry)} ${entry.finish} ${entry.color.toLowerCase()} ${entry.look ?? ""}`;
  const theirs = new Set(b.map(said));
  return a.length === b.length && a.every((entry) => theirs.has(said(entry)));
}

const WHY = {
  gone: ["is no longer in the part", "are no longer in the part"],
  merged: ["is now part of a larger face", "are now part of larger faces"],
  ambiguous: [
    "could now be any of several faces",
    "could each now be any of several faces",
  ],
} as const;

/** One line per reason a stored face colour is not shown. */
export function hiddenFaceColours(
  entries: Entries,
): readonly HiddenFaceColours[] {
  return (["gone", "merged", "ambiguous"] as const).flatMap((state) => {
    const indices = entries.flatMap((entry, index) =>
      entry.state === state ? [index] : [],
    );
    if (indices.length === 0) return [];
    const text =
      indices.length === 1
        ? `1 coloured face ${WHY[state][0]}. Its colour is kept but not shown.`
        : `${indices.length} coloured faces ${WHY[state][1]}. Their colours are kept but not shown.`;
    return [{ text, indices }];
  });
}

/** *picked* with *face* added, or taken out when it was in. */
export function togglePicked(
  picked: readonly number[],
  face: number,
): readonly number[] {
  return picked.includes(face)
    ? picked.filter((other) => other !== face)
    : [...picked, face];
}
