/** What a material's key is called; the key itself until the library is read. */
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";

import { fetchMaterials } from "../api/materials";

export function useMaterialName(): (key: string) => string {
  const { data } = useQuery({
    queryKey: ["materials"],
    queryFn: () => fetchMaterials(),
    staleTime: Infinity,
    retry: false,
  });
  return useCallback(
    (key: string) =>
      data?.find((material) => material.key === key)?.name ?? key,
    [data],
  );
}
