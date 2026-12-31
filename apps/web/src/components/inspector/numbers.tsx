/** A component's mass, size and volume, on every card that has them. */
import {
  formatMass,
  massUnitFor,
  PanelRow,
  readoutUnit,
  volumeUnitLabel,
} from "@loft/design";

import type { ComponentNumbers } from "../../assembly/componentNumbers";
import { exactExtents, formatExtents, formatVolume } from "../../lib/format";
import { useReadoutUnits } from "../../units/documentUnit";
import { BigNumber, CARD_NOTE } from "./pieces";

export function MassRow({
  numbers,
  label = "Mass",
}: {
  numbers: ComponentNumbers;
  label?: string;
}) {
  const { unit, massUnit, places } = useReadoutUnits();
  return (
    <>
      {numbers.massG === null ? null : (
        <BigNumber
          label={label}
          unit={massUnitFor(unit, numbers.massG, massUnit)}
          data-testid="selected-mass"
        >
          {formatMass(numbers.massG, unit, {
            massUnit,
            decimalPlaces: places,
            unitSuffix: false,
          })}
        </BigNumber>
      )}
      {numbers.without === null ? null : (
        <p className={CARD_NOTE} data-testid="selected-without">
          {numbers.without}
        </p>
      )}
    </>
  );
}

export function SizeRows({ numbers }: { numbers: ComponentNumbers }) {
  const { unit, places } = useReadoutUnits();
  return (
    <>
      {numbers.box === null ? null : (
        <PanelRow
          label="Size"
          unit={readoutUnit(unit, places)}
          title={exactExtents(numbers.box, unit, places)}
          data-testid="selected-size"
        >
          {formatExtents(numbers.box.min, numbers.box.max, unit, places)}
        </PanelRow>
      )}
      {numbers.volume === null ? null : (
        <PanelRow
          label="Volume"
          unit={volumeUnitLabel(unit)}
          data-testid="selected-volume"
        >
          {formatVolume(numbers.volume, unit, places)}
        </PanelRow>
      )}
    </>
  );
}
