/**
 * Renaming a body in the Bodies panel (BODY-NAMES), as Fusion renames one in
 * its browser. The write replaces the part's whole rename set, so it is planned
 * from the names the part has now: another window's stay.
 */
import { useCallback, useState } from "react";

import { updatePartBodyNames } from "../../api/bodyNames";
import { type BodyInfo, withBodyRename } from "../../features/bodies";
import type { PartDocument } from "./usePartDocument";
import { writeFromFreshPart } from "./writeFromFresh";

type BodyRenamesParams = Pick<PartDocument, "partId" | "queryClient">;

export function useBodyRenames({ partId, queryClient }: BodyRenamesParams) {
  const [error, setError] = useState<string | null>(null);
  const renameBody = useCallback(
    (body: BodyInfo, name: string) => {
      setError(null);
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
              return same ? null : next;
            },
            (next, version) => updatePartBodyNames(partId, next, version),
          );
          await queryClient.invalidateQueries({ queryKey: ["part", partId] });
          await queryClient.invalidateQueries({
            queryKey: ["features", partId],
          });
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : "The body could not be renamed.",
          );
        }
      })();
    },
    [partId, queryClient],
  );
  return { renameBody, renameError: error };
}

export type BodyRenames = ReturnType<typeof useBodyRenames>;
