/**
 * Renaming a body in the Bodies panel (BODY-NAMES), as Fusion renames one in
 * its browser. The write replaces the part's whole rename set, so it is planned
 * from the names the part has now: another window's stay.
 */
import { useCallback, useRef, useState } from "react";

import { updatePartBodyNames } from "../../api/bodyNames";
import { type BodyInfo, withBodyRename } from "../../features/bodies";
import { changedMeanwhile } from "../../lib/saveEdit";
import { ChangedElsewhereError } from "../../lib/saveOver";
import type { PartDocument } from "./usePartDocument";
import { writeFromFreshPart } from "./writeFromFresh";

type BodyRenamesParams = Pick<PartDocument, "partId" | "queryClient">;

export function useBodyRenames({ partId, queryClient }: BodyRenamesParams) {
  const [error, setError] = useState<string | null>(null);
  // Names given here: the row shows one only once the part is read again.
  const given = useRef(new Map<string, string[]>());
  const renameBody = useCallback(
    (body: BodyInfo, name: string, shown: string) => {
      setError(null);
      const id = body.baseFeatureId;
      const ours = given.current.get(id) ?? [];
      given.current.set(id, [...ours, name.trim()]);
      void (async () => {
        try {
          await writeFromFreshPart(
            partId,
            (fresh) => {
              const current = fresh.body_names ?? [];
              const next = withBodyRename(
                current,
                body.baseFeatureId,
                name,
                body.unrenamed,
              );
              const same =
                next.length === current.length &&
                next.every((entry) =>
                  current.some(
                    (old) =>
                      old.base_feature_id === entry.base_feature_id &&
                      old.name === entry.name,
                  ),
                );
              if (same) return null;
              const stored =
                current.find((entry) => entry.base_feature_id === id)?.name ??
                body.unrenamed;
              // Blank gives a body its own name back.
              const known = [shown, ...ours.map((n) => n || body.unrenamed)];
              if (!known.includes(stored)) {
                throw new ChangedElsewhereError(
                  "This name",
                  stored,
                  changedMeanwhile("This name"),
                );
              }
              return next;
            },
            (next, version) => updatePartBodyNames(partId, next, version),
          );
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : "The body could not be renamed.",
          );
        }
        await queryClient.invalidateQueries({ queryKey: ["part", partId] });
        await queryClient.invalidateQueries({ queryKey: ["features", partId] });
      })();
    },
    [partId, queryClient],
  );
  return { renameBody, renameError: error };
}

export type BodyRenames = ReturnType<typeof useBodyRenames>;
