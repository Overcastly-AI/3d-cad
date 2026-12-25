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

import { type AddonSetting, fetchAddons, setAddon } from "../api/addons";

export const ADDONS_QUERY_KEY = ["addons"] as const;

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

export function useAddons(): {
  addons: AddonSetting[] | undefined;
  loadError: Error | null;
  /** Flips at once, and back if the server refuses. */
  set: (id: string, enabled: boolean) => void;
  saveError: Error | null;
} {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ADDONS_QUERY_KEY,
    queryFn: () => fetchAddons(),
    staleTime: 60_000,
  });
  const save = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      setAddon(id, enabled),
    // One at a time, so the last flip is also the last write.
    scope: { id: "addons" },
    onMutate: async ({ id, enabled }) => {
      await queryClient.cancelQueries({ queryKey: ADDONS_QUERY_KEY });
      const before = queryClient
        .getQueryData<AddonSetting[]>(ADDONS_QUERY_KEY)
        ?.find((addon) => addon.id === id);
      put(queryClient, id, { enabled, chosen: true });
      return { before };
    },
    onError: (_error, { id }, context) => {
      if (context?.before !== undefined) put(queryClient, id, context.before);
    },
  });
  return {
    addons: query.data,
    loadError: query.error,
    set: (id, enabled) => save.mutate({ id, enabled }),
    saveError: save.error,
  };
}
