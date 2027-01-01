/**
 * Renaming a body in the Bodies panel (BODY-NAMES), as Fusion renames one in
 * its browser. The write replaces the part's whole rename set, so it is planned
 * from the names the part has by then: another window's stay, and a name it gave
 * to this same body is not replaced unseen.
 */
import { useCallback, useRef, useState } from "react";

import { updatePartBodyNames } from "../../api/bodyNames";
import { fetchPart, type PartResponse } from "../../api/parts";
import { type BodyInfo, withBodyRename } from "../../features/bodies";
import { saveEdit } from "../../lib/saveEdit";
import { keepBuild } from "./rebuild";
import type { PartDocument } from "./usePartDocument";

type BodyRenamesParams = Pick<PartDocument, "partId" | "queryClient">;

export function useBodyRenames({ partId, queryClient }: BodyRenamesParams) {
  const [error, setError] = useState<string | null>(null);
  // Sent in turn. The browser shows a name at once, so a second rename starts
  // from this one's.
  const chain = useRef<Promise<void>>(Promise.resolve());
  const renameBody = useCallback(
    (body: BodyInfo, name: string, shown: string) => {
      setError(null);
      const id = body.baseFeatureId;
      const named = (part: PartResponse, to: string): PartResponse => ({
        ...part,
        body_names: withBodyRename(
          part.body_names ?? [],
          id,
          to,
          body.unrenamed,
        ),
      });
      const nameIn = (part: PartResponse) =>
        part.body_names?.find((entry) => entry.base_feature_id === id)?.name ??
        body.unrenamed;
      // Blank gives a body its own name back.
      const wanted = name.trim() || body.unrenamed;
      queryClient.setQueryData<PartResponse>(
        ["part", partId],
        (part) => part && named(part, wanted),
      );
      chain.current = chain.current.then(async () => {
        try {
          let now = await fetchPart(partId);
          await saveEdit<PartResponse, unknown>({
            doc: partId,
            edit: {
              what: "This name",
              of: nameIn,
              done: (part) => nameIn(part) === wanted,
            },
            shown: named(now, shown),
            current: now,
            version: now.tree_version,
            versionOf: (part) => part.tree_version,
            fetch: async () => (now = await fetchPart(partId)),
            send: async (version) => {
              const reply = await updatePartBodyNames(
                partId,
                named(now, wanted).body_names ?? [],
                version,
              );
              keepBuild(queryClient, partId, version, reply.tree_version);
            },
            landed: () => null,
          });
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : "The body could not be renamed.",
          );
        }
        await queryClient.invalidateQueries({ queryKey: ["part", partId] });
        await queryClient.invalidateQueries({ queryKey: ["features", partId] });
      });
    },
    [partId, queryClient],
  );
  return { renameBody, renameError: error };
}

export type BodyRenames = ReturnType<typeof useBodyRenames>;
