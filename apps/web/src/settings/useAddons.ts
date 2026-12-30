/**
 * The signed-in user's add-ons (ADD-ONS), one cache entry for the whole app.
 * Until they are known every add-on reads as off, so a tool never appears and
 * then goes away.
 */
import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { create } from "zustand";

import { type AddonSetting, fetchAddons, setAddon } from "../api/addons";
import { listPhrase } from "../lib/listPhrase";

export const ADDONS_QUERY_KEY = ["addons"] as const;

/**
 * What the last save could not do. Shared, because the surface that asked may
 * have closed by the time the server refuses (the search, for one).
 */
export const useAddonFailure = create<{
  text: string | null;
  say: (text: string | null) => void;
}>((setState) => ({
  text: null,
  say: (text) => setState({ text }),
}));

/** Write one add-on's switch into the cache, leaving the others alone. */
function put(
  queryClient: QueryClient,
  id: string,
  next: Pick<AddonSetting, "enabled" | "chosen">,
): void {
  queryClient.setQueryData<AddonSetting[]>(ADDONS_QUERY_KEY, (addons) =>
    addons?.map((addon) => (addon.id === id ? { ...addon, ...next } : addon)),
  );
}

/** Some of the switches were not saved. */
class NotSaved extends Error {
  constructor(readonly ids: readonly string[]) {
    super("The add-ons were not saved.");
  }
}

export interface Addons {
  addons: AddonSetting[] | undefined;
  /** The list has failed to load and is still not here. */
  loadFailed: boolean;
  loading: boolean;
  retry: () => void;
  /** Flips them at once, and back if the server refuses. */
  set: (ids: readonly string[], enabled: boolean) => void;
  /** Which add-ons could not be saved, in a sentence. */
  saveError: string | null;
  dismissSaveError: () => void;
}

export function useAddons(): Addons {
  const queryClient = useQueryClient();
  const saveError = useAddonFailure((state) => state.text);
  const say = useAddonFailure((state) => state.say);
  const query = useQuery({
    queryKey: ADDONS_QUERY_KEY,
    queryFn: () => fetchAddons(),
    staleTime: 60_000,
  });
  const save = useMutation({
    mutationFn: async ({
      ids,
      enabled,
    }: {
      ids: readonly string[];
      enabled: boolean;
    }) => {
      const failed: string[] = [];
      for (const id of ids) {
        await setAddon(id, enabled).catch(() => failed.push(id));
      }
      if (failed.length > 0) throw new NotSaved(failed);
    },
    // One at a time, so the last flip is also the last write.
    scope: { id: "addons" },
    onMutate: async ({ ids, enabled }) => {
      say(null);
      await queryClient.cancelQueries({ queryKey: ADDONS_QUERY_KEY });
      const before = (
        queryClient.getQueryData<AddonSetting[]>(ADDONS_QUERY_KEY) ?? []
      ).filter((addon) => ids.includes(addon.id));
      for (const id of ids) put(queryClient, id, { enabled, chosen: true });
      return { before };
    },
    onError: (error, { enabled }, context) => {
      const back = (context?.before ?? []).filter(
        ({ id }) => !(error instanceof NotSaved) || error.ids.includes(id),
      );
      for (const addon of back) put(queryClient, addon.id, addon);
      const names = listPhrase(back.map((addon) => addon.title));
      say(
        back.every((addon) => addon.enabled === enabled)
          ? "Your answer could not be saved. Try again."
          : `${names} could not be turned ${enabled ? "on" : "off"}. Try again.`,
      );
    },
  });
  return {
    addons: query.data,
    // Counted, so a retry under way does not take the message away.
    loadFailed: query.data === undefined && query.errorUpdateCount > 0,
    loading: query.isFetching,
    retry: () => void query.refetch(),
    set: (ids, enabled) => save.mutate({ ids, enabled }),
    saveError,
    dismissSaveError: () => say(null),
  };
}
