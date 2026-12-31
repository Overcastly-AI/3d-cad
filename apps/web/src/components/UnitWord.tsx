/**
 * The document's unit, the last word of the view bar: what every size on screen
 * is in, and the way to change it. A readout and its control in one, like the
 * projection beside it. Not in capitals, since a unit is written one way only.
 */
import { lengthUnitLabel, ToolButton } from "@loft/design";

import {
  openDocumentSettings,
  useDocumentSettingsOpen,
} from "../features/documentSettings";
import { useDocumentLengthUnit } from "../units/documentUnit";

export function UnitWord() {
  const offered = useDocumentSettingsOpen((state) => state.offered);
  const unit = useDocumentLengthUnit();
  if (!offered) return null;
  return (
    <>
      <span aria-hidden className="my-1 w-px bg-hairline" />
      <ToolButton
        icon={
          <span data-testid="document-unit-value" className="font-data text-xs">
            {lengthUnitLabel(unit)}
          </span>
        }
        label="Units"
        caption="Change how sizes are shown"
        tooltipSide="top"
        aria-haspopup="dialog"
        aria-label={`Units: ${lengthUnitLabel(unit)}`}
        data-testid="document-unit"
        onClick={openDocumentSettings}
      />
    </>
  );
}
