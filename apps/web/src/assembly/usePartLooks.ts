/**
 * What an assembly's parts are drawn as in the realistic display style: each
 * body's appearance, else its material. Nothing is read or asked while the style
 * is shaded.
 *
 * A one-body part is known from its own row. For any other, documents says what
 * each member is made of and geometry says which face is whose, once per part
 * however often it is used.
 */
import { useQueries } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import { placeAppearances } from "../api/appearances";
import { fetchEvaluationRequest } from "../api/measure";
import type { FeatureTreeResponse } from "../api/parts";
import { computeBodies } from "../features/bodies";
import { useDisplayStyle } from "../viewport/looks/displayStyle";
import { type MeshLooks, placedLooks } from "../viewport/looks/faceLooks";
import { bodyLook, type DrawnLook } from "../viewport/looks/lookTypes";
import {
  COUNTED,
  type PartColourInputs,
  type StoredColours,
  useStoredColours,
} from "./usePartColours";

export interface PartLooks {
  looks: MeshLooks;
  /** The mesh its faces are numbered in; null when it needs no numbers. */
  meshGlbId: string | null;
}

/** A one-body part's looks from its own row, or null when geometry must say. */
export function plainLooks(
  stored: StoredColours,
  tree: Pick<FeatureTreeResponse, "features"> | undefined,
): PartLooks | null {
  if (tree === undefined || stored.faceAppearances.length > 0) return null;
  if (!tree.features.every((row) => COUNTED.has(row.feature.type))) return null;
  const [body, second] = computeBodies(tree.features);
  if (body === undefined || second !== undefined) return null;
  const id = body.baseFeatureId;
  const material =
    stored.materials?.bodies?.find((entry) => entry.base_feature_id === id)
      ?.material ??
    stored.materials?.default_material ??
    null;
  const look = bodyLook(
    stored.appearances.find((entry) => entry.base_feature_id === id),
    material,
    stored.materials?.custom,
  );
  return wholeLooks(id, look);
}

const whole = new Map<string, PartLooks>();

/** One object for one look of one body, however often it is worked out: the
 * mesh made for it is found by it, so every edit of the assembly would
 * otherwise make another. */
function wholeLooks(id: string, look: DrawnLook): PartLooks {
  const key = `${id} ${look.look} ${look.color} ${look.turned}`;
  let held = whole.get(key);
  if (held === undefined) {
    held = { looks: { kind: "whole", body: { id, look } }, meshGlbId: null };
    whole.set(key, held);
  }
  return held;
}

/** The looks for one occurrence, or null when its mesh is not the one they are
 * numbered in. An opposite-hand copy has the part's faces in the part's order. */
export function occurrenceLooks(
  part: PartLooks | undefined,
  meshGlbId: string | null,
  oppositeHand = false,
): MeshLooks | null {
  if (part === undefined) return null;
  return part.meshGlbId === null || oppositeHand || part.meshGlbId === meshGlbId
    ? part.looks
    : null;
}

const NONE: ReadonlyMap<string, StoredColours> = new Map();

export function usePartLooks({
  assemblyId,
  colours,
  trees,
  nested,
}: PartColourInputs): ReadonlyMap<string, PartLooks> {
  const realistic = useDisplayStyle() === "realistic";
  const { inner, stored: all } = useStoredColours({
    assemblyId,
    colours,
    nested,
  });
  const stored = realistic ? all : NONE;

  const { plain, jobs } = useMemo(() => {
    const plain = new Map<string, PartLooks>();
    const jobs: { id: string; stored: StoredColours; shape: unknown }[] = [];
    for (const [id, own] of stored) {
      const tree = trees?.get(id);
      const known = plainLooks(own, tree);
      if (known !== null) plain.set(id, known);
      else {
        const shape = tree?.features ?? inner.get(id)?.features;
        if (shape !== undefined) jobs.push({ id, stored: own, shape });
      }
    }
    return { plain, jobs };
  }, [stored, trees, inner]);

  // Stable, so the scene is rebuilt only when a look arrives.
  const combine = useCallback(
    (results: { data?: PartLooks | undefined }[]) => {
      const out = new Map(plain);
      results.forEach((result, index) => {
        const id = jobs[index]?.id;
        if (id !== undefined && result.data !== undefined) {
          out.set(id, result.data);
        }
      });
      return out;
    },
    [plain, jobs],
  );
  return useQueries({
    queries: jobs.map((job) => ({
      queryKey: ["part-looks", job.id, JSON.stringify([job.shape, job.stored])],
      queryFn: async (): Promise<PartLooks> => {
        const { appearances, faceAppearances } = job.stored;
        const placed = await placeAppearances(
          await fetchEvaluationRequest(job.id),
          appearances,
          faceAppearances,
          { bodies: true },
        );
        return {
          looks: placedLooks(
            placed,
            appearances,
            faceAppearances,
            job.stored.materials?.custom ?? [],
          ),
          meshGlbId: placed.mesh_glb_id,
        };
      },
      staleTime: Infinity,
      retry: false,
    })),
    combine,
  });
}
