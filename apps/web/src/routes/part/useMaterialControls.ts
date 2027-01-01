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
  updatePartMaterials,
} from "../../api/materials";
import { fetchOwnMaterials, OWN_MATERIALS } from "../../api/ownMaterials";
import { bodyMaterialRows, sameAssignment } from "../../features/materials";
import { copyPrints, knownMaterials } from "../../features/ownMaterials";
import { hasFeatures, refreshTree, startRebuild } from "./rebuild";
import type { PartDocument } from "./usePartDocument";
import type { FeatureCatalog } from "./useFeatureCatalog";
import { notSaved } from "../../lib/notSaved";
import { type LastSave, savePart, setsUnseen } from "./savePart";

/** An edit to whatever the part's materials are when it is made. */
export type MaterialChange = (now: MaterialAssignment) => MaterialAssignment;

const NOTHING: MaterialAssignment = { default_material: null, bodies: [] };

/** An assignment by what it sets: the part, or a body. One of the user's own
 * materials counts with its density, so an update made elsewhere is seen. */
const byBody = (assignment: MaterialAssignment) => {
  const prints = copyPrints(assignment);
  const said = (key: string) => prints.get(key) ?? key;
  return new Map<string, string>([
    ...(assignment.default_material == null
      ? []
      : [["part", said(assignment.default_material)] as const]),
    ...(assignment.bodies ?? []).map(
      (row) => [row.base_feature_id, said(row.material)] as const,
    ),
  ]);
};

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
  // Read again when the window comes back: another may have changed one.
  const own = useQuery({
    queryKey: OWN_MATERIALS,
    queryFn: () => fetchOwnMaterials(),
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
          send: async (next, version) => {
            const reply = await updatePartMaterials(partId, next, version);
            if (hasFeatures(queryClient, partId))
              void startRebuild(queryClient, partId, reply.tree_version);
            return reply;
          },
        });
        await queryClient.invalidateQueries({ queryKey: ["part", partId] });
        await refreshTree(queryClient, partId);
        return stored;
      } catch (error) {
        setMaterialError(notSaved("The material", error));
        // The part as it is now, which the user is asked to look at.
        await queryClient.invalidateQueries({ queryKey: ["part", partId] });
        return false;
      } finally {
        setMaterialBusy(false);
      }
    },
    [materialBusy, partId, queryClient, shown],
  );
  const materialControls = useMemo(
    () => ({
      /** Every material the part's bodies can name: the library's, and the
       * part's own copies. */
      library: knownMaterials(materialLibrary.data ?? [], assignment),
      /** The user's own, as they are now. */
      mine: own.data ?? [],
      mineError: own.error instanceof Error ? own.error.message : null,
      libraryError:
        materialLibrary.error instanceof Error
          ? materialLibrary.error.message
          : null,
      assignment,
      rows: materialRows,
      busy: materialBusy,
      error: materialError,
      assign: assignMaterials,
    }),
    [
      materialLibrary.data,
      materialLibrary.error,
      own.data,
      own.error,
      assignment,
      materialRows,
      materialBusy,
      materialError,
      assignMaterials,
    ],
  );
  return { materialControls };
}

export type MaterialControls = ReturnType<typeof useMaterialControls>;
