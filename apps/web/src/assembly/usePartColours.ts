/**
 * What colour each part of an assembly is drawn in (APPEARANCE-ASSEMBLY-MIXED):
 * its own, as in the part workspace, at any depth.
 *
 * A part of one colour is drawn by tinting its material, which costs nothing.
 * One with coloured faces, or with several bodies, asks geometry once which
 * faces its colours are on, however many times the part is used; every
 * occurrence then draws one shared set of vertex colours.
 */
import type { MaterialAssignment } from "../api/materials";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import { placeAppearances } from "../api/appearances";
import { MESH_LINEAR_DEFLECTION_MM } from "../api/client";
import type { EvaluateTreeRequest } from "../api/measure";
import {
  type BodyAppearance,
  type FaceAppearance,
  type FeatureTreeResponse,
  fetchPart,
  type ResolvedAppearances,
} from "../api/parts";
import { appearanceTint } from "../features/appearances";
import { computeBodies } from "../features/bodies";
import { placedTints } from "../features/faceAppearances";
import { buildEvaluateTree } from "../measure/geometry";
import type { NestedPart } from "./subAssemblies";

/** The colours a part stores. */
export interface StoredColours {
  appearances: readonly BodyAppearance[];
  faceAppearances: readonly FaceAppearance[];
  /** What its bodies are made of (the realistic display style draws it). */
  materials?: MaterialAssignment | null;
}

/** How a part's occurrences are drawn: one tint, or a tint per face. */
export interface PartColours {
  tint: string | null;
  faces: {
    /** The mesh the faces are numbered in, and how many it has. */
    meshGlbId: string | null;
    count: number;
    tints: ReadonlyMap<number, string>;
  } | null;
}

const UNCOLOURED: PartColours = { tint: null, faces: null };

/** Features that leave the part's bodies as `computeBodies` counts them. */
export const COUNTED: ReadonlySet<string> = new Set([
  "sketch",
  "datum",
  "extrude",
  "revolve",
  "sweep",
  "pipe",
  "loft",
  "fillet",
  "chamfer",
  "shell",
  "draft",
  "hole",
  "rib",
]);

/** The colours of a part that needs no placing, else null: nothing stored, or
 * one body that *tree* says is the whole part. */
export function plainColours(
  stored: StoredColours,
  tree: Pick<FeatureTreeResponse, "features"> | undefined,
): PartColours | null {
  if (stored.faceAppearances.length > 0) return null;
  if (stored.appearances.length === 0) return UNCOLOURED;
  if (
    tree === undefined ||
    !tree.features.every((row) => COUNTED.has(row.feature.type))
  ) {
    return null;
  }
  const bodies = computeBodies(tree.features);
  if (bodies.length !== 1) return null;
  const own = stored.appearances.find(
    (entry) => entry.base_feature_id === bodies[0]?.baseFeatureId,
  );
  if (own === undefined) return null;
  return own.material_look === true
    ? UNCOLOURED
    : { tint: appearanceTint(own.color), faces: null };
}

/** Geometry's answer as the scene draws it: one tint where every face agrees. */
export function placedColours(placed: ResolvedAppearances): PartColours {
  const tints = placedTints(placed);
  const count = placed.face_colors.length;
  const used = new Set(tints.values());
  const [only] = used;
  if (only === undefined) return UNCOLOURED;
  if (used.size === 1 && tints.size === count) {
    return { tint: only, faces: null };
  }
  return {
    tint: null,
    faces: { meshGlbId: placed.mesh_glb_id, count, tints },
  };
}

/** The faces' tints for one occurrence, or null when its mesh is not the one
 * they are numbered in. An opposite-hand copy is a reflected mesh of its own
 * with the part's faces in the part's order. */
export function occurrenceTints(
  colours: PartColours | undefined,
  meshGlbId: string | null,
  oppositeHand = false,
): { tints: ReadonlyMap<number, string>; count: number } | null {
  const faces = colours?.faces ?? null;
  if (faces === null) return null;
  return oppositeHand || faces.meshGlbId === meshGlbId ? faces : null;
}

export interface PartColourInputs {
  assemblyId: string;
  /** The stored colours and trees of the parts instanced directly. */
  colours: ReadonlyMap<string, StoredColours> | undefined;
  trees: ReadonlyMap<string, FeatureTreeResponse> | undefined;
  /** The parts inside sub-assemblies, by occurrence. */
  nested: ReadonlyMap<string, NestedPart>;
}

const NONE: ReadonlyMap<string, StoredColours> = new Map();

/** The parts inside sub-assemblies, one row per part document, and what every
 * part of the assembly stores. */
export function useStoredColours({
  assemblyId,
  colours: direct,
  nested,
}: Pick<PartColourInputs, "assemblyId" | "colours" | "nested">) {
  const inner = useMemo(() => {
    const docs = new Map<string, NestedPart>();
    for (const part of nested.values()) {
      if (part.partDocumentId !== "" && !docs.has(part.partDocumentId)) {
        docs.set(part.partDocumentId, part);
      }
    }
    return docs;
  }, [nested]);
  // Read on every mount and focus, as the sub-assemblies' requests are: a
  // colour changed inside one does not move this assembly's version.
  const innerIds = [...inner.keys()].filter((id) => !direct?.has(id)).sort();
  const rows = useQuery({
    queryKey: ["assembly-nested-colours", assemblyId, innerIds.join("|")],
    enabled: innerIds.length > 0,
    queryFn: async () =>
      new Map(
        await Promise.all(
          innerIds.map(
            async (id) => [id, storedColours(await fetchPart(id))] as const,
          ),
        ),
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const stored = useMemo(
    () => new Map([...(rows.data ?? NONE), ...(direct ?? NONE)]),
    [rows.data, direct],
  );
  return { inner, stored };
}

export function usePartColours({
  assemblyId,
  colours,
  trees,
  nested,
}: PartColourInputs): ReadonlyMap<string, PartColours> {
  const { inner, stored } = useStoredColours({ assemblyId, colours, nested });

  const { plain, jobs } = useMemo(() => {
    const plain = new Map<string, PartColours>();
    const jobs: {
      id: string;
      stored: StoredColours;
      tree: EvaluateTreeRequest;
    }[] = [];
    for (const [id, own] of stored) {
      const tree = trees?.get(id);
      const known = plainColours(own, tree);
      const features = inner.get(id)?.features;
      if (known !== null) plain.set(id, known);
      else if (tree !== undefined) {
        jobs.push({ id, stored: own, tree: buildEvaluateTree(tree) });
      } else if (features !== undefined) {
        jobs.push({
          id,
          stored: own,
          tree: {
            part_id: id,
            tree_version: 0,
            linear_deflection: MESH_LINEAR_DEFLECTION_MM,
            features,
          },
        });
      }
    }
    return { plain, jobs };
  }, [stored, trees, inner]);

  // Stable, so the scene is rebuilt only when a colour arrives.
  const combine = useCallback(
    (results: { data?: PartColours | undefined }[]) => {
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
      // The features and the colours: an edit that changes neither asks nothing.
      queryKey: [
        "part-colours",
        job.id,
        JSON.stringify([
          job.tree.features,
          job.stored.appearances,
          job.stored.faceAppearances,
        ]),
      ],
      queryFn: async () =>
        placedColours(
          await placeAppearances(
            job.tree,
            job.stored.appearances,
            job.stored.faceAppearances,
          ),
        ),
      staleTime: Infinity,
      retry: false,
    })),
    combine,
  });
}

/** A part row's stored colours. */
export function storedColours(part: {
  appearances?: BodyAppearance[];
  face_appearances?: FaceAppearance[];
  materials?: MaterialAssignment | null;
}): StoredColours {
  return {
    appearances: part.appearances ?? [],
    faceAppearances: part.face_appearances ?? [],
    materials: part.materials ?? null,
  };
}
