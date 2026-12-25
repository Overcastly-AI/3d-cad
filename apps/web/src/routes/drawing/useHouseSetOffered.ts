/**
 * Whether the empty sheet offers House set (ADD-ONS): it comes with the
 * Construction add-on, and a part that already holds a construction feature
 * has it whatever the switch says.
 */
import { useQuery } from "@tanstack/react-query";

import { fetchFeatureTree } from "../../api/parts";
import {
  addonsUsed,
  CONSTRUCTION_ADDON,
  isAddonOn,
} from "../../features/addons";
import { useAddons } from "../../settings/useAddons";
import { usePluginCatalog } from "../part/usePluginCatalog";

export function useHouseSetOffered(partId: string | null): boolean {
  const { addons } = useAddons();
  const { catalog } = usePluginCatalog();
  const on = isAddonOn(addons, CONSTRUCTION_ADDON);
  const tree = useQuery({
    queryKey: ["drawing-part-tree", partId],
    enabled: partId !== null && addons !== undefined && !on,
    queryFn: () => fetchFeatureTree(partId as string),
    staleTime: 30_000,
  });
  return (
    on || addonsUsed(tree.data?.features ?? [], catalog).has(CONSTRUCTION_ADDON)
  );
}
