import {
  Button,
  Kbd,
  LENGTH_UNITS,
  type LengthUnit,
  lengthUnitLabel,
  SelectField,
} from "@loft/design";
import { useCallback, useEffect, useRef } from "react";

import { useModalLayer } from "../../lib/modalGate";
import { containFocus } from "../dialogKeys";

const UNITS = LENGTH_UNITS.map((unit) => ({
  value: unit,
  label: lengthUnitLabel(unit),
}));

/** The unit and its save (`useLatestSave`). */
export interface UnitSetting {
  /** The unit chosen, before it is stored. */
  value: LengthUnit;
  busy: boolean;
  /** Why the last choice was not saved. */
  error: string | null;
  choose: (unit: LengthUnit) => void;
}

/**
 * What is saved with the document, for everyone who opens it. A unit change is
 * display only (docs/design/units.md §U2) and applies as it is chosen, so the
 * dialog has nothing to submit.
 */
export function DocumentSettingsDialog({
  documentName,
  unit,
  onClose,
}: {
  documentName: string;
  unit: UnitSetting;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    panelRef.current?.querySelector("select")?.focus();
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  const onKeyDown = useCallback(
    (event: KeyboardEvent, insidePanel: boolean) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      containFocus(panelRef.current, event, insidePanel);
    },
    [onClose],
  );
  useModalLayer("document settings", panelRef, onKeyDown);
  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-menu flex items-center justify-center bg-carbide/85 p-4"
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="document-settings-title"
        aria-describedby="document-settings-note"
        tabIndex={-1}
        data-testid="document-settings-dialog"
        onClick={(event) => event.stopPropagation()}
        className="w-full max-w-md border border-etch bg-anvil text-mist shadow-float outline-none"
      >
        <header className="flex items-baseline gap-x-4 border-b border-hairline bg-carbide px-4 py-2.5">
          <h2
            id="document-settings-title"
            className="shrink-0 font-display text-2xs uppercase tracking-[0.2em] text-gauge"
          >
            Document settings
          </h2>
          <span className="grow" />
          <span className="min-w-0 truncate font-data text-xs text-brass">
            {documentName}
          </span>
        </header>
        <div className="flex flex-col gap-3 px-4 py-3">
          <SelectField
            label="Length unit"
            data-testid="document-unit-select"
            aria-busy={unit.busy}
            value={unit.value}
            options={UNITS}
            error={unit.error}
            onChange={(event) => unit.choose(event.target.value as LengthUnit)}
          />
          <p
            id="document-settings-note"
            className="font-body text-xs text-gauge"
          >
            Changing the unit relabels values. It never resizes the model.
            Everyone who opens this document sees it.
          </p>
        </div>
        <footer className="flex justify-end border-t border-hairline px-4 py-2.5">
          <Button
            onClick={onClose}
            data-testid="document-settings-close"
            className="gap-2"
          >
            Close
            <Kbd aria-hidden="true">Esc</Kbd>
          </Button>
        </footer>
      </div>
    </div>
  );
}

/** The unit, always in sight; it opens the settings it belongs to. */
export function DocumentUnitButton({
  unit,
  onOpen,
}: {
  unit: LengthUnit;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      title="Document settings"
      data-testid="document-unit"
      onClick={onOpen}
      className="inline-flex min-h-target shrink-0 items-center gap-2 rounded-sm border border-etch bg-carbide px-2.5 font-body text-sm text-gauge transition-colors duration-fast hover:border-gauge focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
    >
      Units{" "}
      <span
        data-testid="document-unit-value"
        className="font-semibold text-mist"
      >
        {lengthUnitLabel(unit)}
      </span>
    </button>
  );
}
