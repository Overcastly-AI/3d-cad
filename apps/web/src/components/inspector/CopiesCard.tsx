/** Several components selected together, at the top of the right panel. */
import { formatMass, massUnitFor, SegmentedControl } from "@loft/design";

import type {
  EvaluateAssemblyResult,
  InstanceResponse,
} from "../../api/assemblies";
import { componentNumbers } from "../../assembly/componentNumbers";
import { partNameOf } from "../../assembly/partFailures";
import { useReadoutUnits } from "../../units/documentUnit";
import {
  sharedMode,
  type VisibilityMode,
  type VisibilityState,
} from "../../viewport/instanceVisibility";
import { BigNumber, PanelHead } from "./pieces";
import { SHOW_AS } from "./showAs";

export function CopiesCard({
  ids,
  instances,
  evaluation,
  visibility,
  onVisibility,
  onClear,
}: {
  ids: readonly string[];
  instances: readonly InstanceResponse[];
  evaluation: EvaluateAssemblyResult | undefined;
  visibility: VisibilityState;
  onVisibility: (ids: readonly string[], mode: VisibilityMode) => void;
  onClear: () => void;
}) {
  const { unit, massUnit, places } = useReadoutUnits();
  const picked = new Set(ids);
  const members = instances.filter((instance) => picked.has(instance.id));
  const names = [...new Set(members.map(({ name }) => partNameOf(name)))];
  // Null as soon as one has no material: a partial sum would look whole.
  const mass = members.reduce<number | null>((sum, member) => {
    const { massG } = componentNumbers(member, evaluation);
    return sum === null || massG === null ? null : sum + massG;
  }, 0);
  return (
    <div
      data-testid="selected-copies"
      className="border-b border-hairline pb-3"
    >
      <PanelHead
        kind={`${members.length} components`}
        name={names.join(", ")}
        onClear={onClear}
      />
      {mass === null || members.length === 0 ? null : (
        <BigNumber
          label="Mass together"
          unit={massUnitFor(unit, mass, massUnit)}
          data-testid="selected-mass"
        >
          {formatMass(mass, unit, {
            massUnit,
            decimalPlaces: places,
            unitSuffix: false,
          })}
        </BigNumber>
      )}
      <SegmentedControl<VisibilityMode>
        label="Show as"
        value={sharedMode(visibility, ids)}
        options={SHOW_AS}
        onChange={(mode) => onVisibility(ids, mode)}
        className="px-3 pt-1"
      />
    </div>
  );
}
