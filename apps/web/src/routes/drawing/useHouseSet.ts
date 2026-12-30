/**
 * Whether the empty sheet offers House set (ADD-ONS): it comes with the
 * Construction add-on, and a part that already holds a construction feature
 * has it whatever the switch says. Hidden, it leaves one row in the band's
 * Sheet menu that says where it went.
 */
import { useQuery } from "@tanstack/react-query";

import { fetchFeatureTree } from "../../api/parts";
import { ADDONS_NOT_LOADED } from "../../components/AddonLoadLine";
import {
  addonsUsed,
  CONSTRUCTION_ADDON,
  isAddonOn,
} from "../../features/addons";
import { useAddons } from "../../settings/useAddons";
import { usePluginCatalog } from "../part/usePluginCatalog";

export interface HouseSet {
  offered: boolean;
  /** Where it is while it is not offered, and the way back. */
  elsewhere: { label: string; onSelect: () => void } | null;
  saveError: string | null;
  dismissSaveError: () => void;
}

export function useHouseSet(partId: string | null): HouseSet {
  const { addons, loadFailed, retry, set, saveError, dismissSaveError } =
    useAddons();
  const { catalog } = usePluginCatalog();
  const on = isAddonOn(addons, CONSTRUCTION_ADDON);
  const tree = useQuery({
    queryKey: ["drawing-part-tree", partId],
    enabled: partId !== null && !on && (addons !== undefined || loadFailed),
    queryFn: () => fetchFeatureTree(partId as string),
    staleTime: 30_000,
  });
  const offered =
    on ||
    addonsUsed(tree.data?.features ?? [], catalog).has(CONSTRUCTION_ADDON);
  const construction = addons?.find((addon) => addon.id === CONSTRUCTION_ADDON);
  const hidden = partId !== null && !offered && !tree.isLoading;
  return {
    offered,
    elsewhere: !hidden
      ? null
      : loadFailed
        ? { label: `${ADDONS_NOT_LOADED} Try again`, onSelect: retry }
        : construction === undefined
          ? null
          : {
              label: `House set is in ${construction.title}. Turn on`,
              onSelect: () => set([construction.id], true),
            },
    saveError,
    dismissSaveError,
  };
}
