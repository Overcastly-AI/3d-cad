import { useCallback, useState } from "react";

import { type LengthUnit, updateAssemblyUnit } from "../api/assemblies";

// Document-unit change (docs/design/units.md §U2): a pure re-label under the
// doc_version OCC. No stored mm value changes, so the assembly never
// re-solves — every dimension echo simply re-formats on the next render.
export function useAssemblyUnit(
  assemblyId: string,
  lengthUnit: LengthUnit,
  docVersion: number,
  refreshGraph: () => Promise<unknown>,
) {
  const [unitBusy, setUnitBusy] = useState(false);
  const changeUnit = useCallback(
    (next: LengthUnit) => {
      if (next === lengthUnit || unitBusy) return;
      setUnitBusy(true);
      void (async () => {
        try {
          await updateAssemblyUnit(assemblyId, next, docVersion);
          await refreshGraph();
        } catch {
          // A stale-version race (422) or transient failure leaves the unit as
          // it was; nothing stored changed and the user can retry.
        } finally {
          setUnitBusy(false);
        }
      })();
    },
    [lengthUnit, unitBusy, assemblyId, docVersion, refreshGraph],
  );
  return { unitBusy, changeUnit };
}
