import type { MaterialAssignment } from "../api/materials";
import {
  fetchFeatureTree,
  fetchPart,
  type FeatureTreeResponse,
} from "../api/parts";
import { type StoredColours, storedColours } from "../assembly/usePartColours";

/** What the assembly page reads from each part document it instances. */
export interface AssemblyPartDocs {
  trees: Map<string, FeatureTreeResponse>;
  materials: Map<string, MaterialAssignment | null>;
  /** APPEARANCE: each part draws in its own colours, as in Fusion. */
  colours: Map<string, StoredColours>;
  /** `id@tree_version` per part: the evaluation's cache key. */
  stamp: string;
}

/** Fetch every instanced part's feature tree and part row (moved out of
 * AssemblyPage.tsx to keep that file under the size limit). */
export async function fetchAssemblyPartDocs(
  partDocIds: readonly string[],
): Promise<AssemblyPartDocs> {
  const entries = await Promise.all(
    partDocIds.map(
      async (id) =>
        [id, await fetchFeatureTree(id), await fetchPart(id)] as const,
    ),
  );
  return {
    trees: new Map(entries.map(([id, tree]) => [id, tree])),
    materials: new Map(
      entries.map(([id, , part]) => [id, part.materials ?? null]),
    ),
    colours: new Map(entries.map(([id, , part]) => [id, storedColours(part)])),
    stamp: entries
      .map(([id, , part]) => `${id}@${part.tree_version}`)
      .join("|"),
  };
}
