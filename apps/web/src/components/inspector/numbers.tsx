/** A component's mass, size and volume, on every card that has them. */
import {
  formatMass,
  lengthUnitLabel,
  massUnitFor,
  PanelRow,
  volumeUnitLabel,
} from "@loft/design";

import type { ComponentNumbers } from "../../assembly/componentNumbers";
import { formatExtents, formatVolume } from "../../lib/format";
import { useDocumentLengthUnit } from "../../units/documentUnit";
import { BigNumber, CARD_NOTE } from "./pieces";

export function MassRow({
  numbers,
  label = "Mass",
}: {
  numbers: ComponentNumbers;
  label?: string;
}) {
  const unit = useDocumentLengthUnit();
  return (
    <>
      {numbers.massG === null ? null : (
        <BigNumber
          label={label}
          unit={massUnitFor(unit, numbers.massG)}
          data-testid="selected-mass"
        >
          {formatMass(numbers.massG, unit, { unitSuffix: false })}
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
  const unit = useDocumentLengthUnit();
  return (
    <>
      {numbers.box === null ? null : (
        <PanelRow
          label="Size"
          unit={lengthUnitLabel(unit)}
          data-testid="selected-size"
        >
          {formatExtents(numbers.box.min, numbers.box.max, unit)}
        </PanelRow>
      )}
      {numbers.volume === null ? null : (
        <PanelRow
          label="Volume"
          unit={volumeUnitLabel(unit)}
          data-testid="selected-volume"
        >
          {formatVolume(numbers.volume, unit)}
        </PanelRow>
      )}
    </>
  );
}
