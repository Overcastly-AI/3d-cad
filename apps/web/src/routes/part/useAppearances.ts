/**
 * The part's APPEARANCES (benchmark 2026-12, item 11): the Appearance panel's
 * open state, the wholesale write (as body renames are: the part's whole list
 * under the tree-version guard, retried once on a stale version), and the
 * tints the viewport paints.
 */
import { useCallback, useEffect, useMemo, useState } from "react";

import { updatePartAppearances } from "../../api/appearances";
import { fetchFeatureTree } from "../../api/parts";
import {
  type AppearanceChoice,
  bodyTints,
  sameAppearances,
  withAppearance,
} from "../../features/appearances";
import { useBodyTintStore } from "../../viewport/bodyTints";
import type { PartDocument } from "./usePartDocument";

type AppearanceParams = Pick<PartDocument, "partId" | "part" | "queryClient">;

const NO_TINTS: ReadonlyMap<string, string> = new Map();

export function useAppearances({
  partId,
  part,
  queryClient,
}: AppearanceParams) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const appearances = useMemo(
    () => part.data?.appearances ?? [],
    [part.data?.appearances],
  );

  // The viewport paints what the part says; leaving the part clears it.
  useEffect(() => {
    useBodyTintStore.getState().setTints(bodyTints(appearances));
  }, [appearances]);
  useEffect(() => () => useBodyTintStore.getState().setTints(NO_TINTS), []);

  const apply = useCallback(
    (bodyIds: readonly string[], choice: AppearanceChoice | null) => {
      const next = withAppearance(appearances, bodyIds, choice);
      if (sameAppearances(next, appearances)) return;
      setBusy(true);
      setError(null);
      void (async () => {
        try {
          const version = (await fetchFeatureTree(partId)).tree_version;
          try {
            await updatePartAppearances(partId, next, version);
          } catch {
            await updatePartAppearances(
              partId,
              next,
              (await fetchFeatureTree(partId)).tree_version,
            );
          }
          await queryClient.invalidateQueries({ queryKey: ["part", partId] });
          await queryClient.invalidateQueries({
            queryKey: ["features", partId],
          });
        } catch (failure) {
          setError(
            failure instanceof Error
              ? failure.message
              : "The appearance could not be applied.",
          );
        } finally {
          setBusy(false);
        }
      })();
    },
    [appearances, partId, queryClient],
  );

  return {
    open,
    toggle: () => setOpen((value) => !value),
    close: () => setOpen(false),
    appearances,
    busy,
    error,
    apply,
  };
}

export type Appearances = ReturnType<typeof useAppearances>;
