/**
 * The inspector's material panel: the served library and the wholesale
 * assignment write.
 * Split out of `PartPage.tsx` (SPLIT-PARTPAGE); behaviour unchanged.
 */

import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useRef, useState } from "react";

import {
  fetchMaterials,
  type MaterialAssignment,
  type MaterialKey,
  updatePartMaterials,
} from "../../api/materials";
import {
  bodyMaterialRows,
  sameAssignment,
  withBodyMaterial,
  withDefaultMaterial,
} from "../../features/materials";
import type { PartDocument } from "./usePartDocument";
import type { FeatureCatalog } from "./useFeatureCatalog";
import { notSaved } from "../../lib/notSaved";
import { ChangedElsewhereError } from "../../lib/saveOver";
import { type LastSave, savePart, setsUnseen } from "./savePart";

/** An edit to whatever the part's materials are when it is made. */
export type MaterialChange = (now: MaterialAssignment) => MaterialAssignment;

const NOTHING: MaterialAssignment = { default_material: null, bodies: [] };

/** An assignment by what it sets: the part, or a body. */
const byBody = (assignment: MaterialAssignment) =>
  new Map<string, string>([
    ...(assignment.default_material == null
      ? []
      : [["part", assignment.default_material] as const]),
    ...(assignment.bodies ?? []).map(
      (row) => [row.base_feature_id, row.material] as const,
    ),
  ]);

type MaterialControlsParams = Pick<
  PartDocument,
  "partId" | "queryClient" | "part" | "evaluation"
> &
  Pick<FeatureCatalog, "bodies">;

export function useMaterialControls({
  partId,
  queryClient,
  part,
  evaluation,
  bodies,
}: MaterialControlsParams) {
  // MATERIAL (docs/design/materials.md). The library is SERVED, never typed
  // client-side — a density is a physical constant with one home, and a second
  // copy in TS would silently drift. It is a fixed table, so one fetch per
  // session; a failure disables the picker and says why rather than guessing.
  const materialLibrary = useQuery({
    queryKey: ["materials"],
    queryFn: () => fetchMaterials(),
    staleTime: Infinity,
    retry: false,
  });
  // A stored NULL reads back as the EMPTY assignment (§4), so the panel has ONE
  // shape to render and never has to tell null from empty.
  const assignment = useMemo<MaterialAssignment>(
    () => part.data?.materials ?? NOTHING,
    [part.data?.materials],
  );
  // One row per body: the tree's names/ordinals joined to the evaluation's
  // RESOLVED material + mass. Resolution is the server's single function
  // (`resolve_body_material`); nothing here re-derives it.
  const materialRows = useMemo(
    () => bodyMaterialRows(bodies, evaluation.data?.bodies ?? [], assignment),
    [bodies, evaluation.data?.bodies, assignment],
  );
  const [materialBusy, setMaterialBusy] = useState(false);
  const [materialError, setMaterialError] = useState<string | null>(null);
  const last = useRef<LastSave<MaterialAssignment>["current"]>(null);
  const shown = part.data;
  // Assignment is a WHOLESALE replacement under the tree-version OCC guard
  // (§2), so *change* is made to the assignment the part has now, on every
  // attempt: another window's materials stay, and one it gave to the same body
  // is not replaced unseen. Resolves to whether anything was
  // stored. Unlike a rename
  // or a unit change this really does invalidate the recorded evaluate — mass
  // was derived from the material — so the tree refetch bumps `tree_version`,
  // which re-keys the evaluate query and rebuilds with the new density.
  const assignMaterials = useCallback(
    async (change: MaterialChange): Promise<boolean> => {
      if (materialBusy) return false;
      setMaterialBusy(true);
      setMaterialError(null);
      try {
        const stored = await savePart<MaterialAssignment>({
          partId,
          what: "This material",
          shown,
          last,
          plan: (fresh, seen) => {
            const now = fresh.materials ?? NOTHING;
            const next = change(now);
            return {
              change: sameAssignment(next, now) ? null : next,
              unseen: setsUnseen(
                byBody(seen === undefined ? now : (seen.materials ?? NOTHING)),
                byBody(now),
                byBody(next),
              ),
            };
          },
          has: (sent, fresh) =>
            sameAssignment(sent, fresh.materials ?? NOTHING),
          send: (next, version) => updatePartMaterials(partId, next, version),
        });
        await queryClient.invalidateQueries({ queryKey: ["part", partId] });
        await queryClient.invalidateQueries({
          queryKey: ["features", partId],
        });
        await queryClient.invalidateQueries({
          queryKey: ["evaluate", partId],
        });
        return stored;
      } catch (error) {
        setMaterialError(
          error instanceof ChangedElsewhereError
            ? error.message
            : notSaved("The material", error),
        );
        // The part as it is now, which the user is asked to look at.
        await queryClient.invalidateQueries({ queryKey: ["part", partId] });
        return false;
      } finally {
        setMaterialBusy(false);
      }
    },
    [materialBusy, partId, queryClient, shown],
  );
  const assignDefaultMaterial = useCallback(
    (material: MaterialKey | null) =>
      void assignMaterials((now) => withDefaultMaterial(now, material)),
    [assignMaterials],
  );
  const assignBodyMaterial = useCallback(
    (baseFeatureId: string, material: MaterialKey | null) =>
      void assignMaterials((now) =>
        withBodyMaterial(now, baseFeatureId, material),
      ),
    [assignMaterials],
  );
  const materialControls = useMemo(
    () => ({
      library: materialLibrary.data ?? [],
      libraryError:
        materialLibrary.error instanceof Error
          ? materialLibrary.error.message
          : null,
      assignment,
      rows: materialRows,
      busy: materialBusy,
      error: materialError,
      assign: assignMaterials,
      onAssignDefault: assignDefaultMaterial,
      onAssignBody: assignBodyMaterial,
    }),
    [
      materialLibrary.data,
      materialLibrary.error,
      assignment,
      materialRows,
      materialBusy,
      materialError,
      assignMaterials,
      assignDefaultMaterial,
      assignBodyMaterial,
    ],
  );
  return { materialControls };
}

export type MaterialControls = ReturnType<typeof useMaterialControls>;
