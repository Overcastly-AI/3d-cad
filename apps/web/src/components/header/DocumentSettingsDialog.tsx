import {
  Button,
  Kbd,
  LENGTH_UNITS,
  type LengthUnit,
  lengthUnitLabel,
  MASS_UNIT_CHOICES,
  type MassUnitChoice,
  SelectField,
} from "@loft/design";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef } from "react";

import {
  closeDocumentSettings,
  useDocumentSettingsOpen,
} from "../../features/documentSettings";
import { useModalLayer } from "../../lib/modalGate";
import type { DocumentSettingControls } from "../../lib/useDocumentSettings";
import { usePreferencesStore } from "../../settings/preferences";
import { containFocus } from "../dialogKeys";
import { SizeDisplayFields } from "../SizeDisplayFields";

const UNITS = LENGTH_UNITS.map((unit) => ({
  value: unit,
  label: lengthUnitLabel(unit),
}));
const MASS_UNITS = MASS_UNIT_CHOICES.map((unit) => ({
  value: unit,
  label: unit === "auto" ? "Automatic" : unit,
}));

/**
 * What is saved with the document, for everyone who opens it. All of it is
 * display only (docs/design/units.md §U2) and applies as it is chosen, so the
 * dialog has nothing to submit.
 */
export function DocumentSettingsDialog({
  documentName,
  settings: { length, mass, sizes },
  onClose,
}: {
  documentName: string;
  settings: DocumentSettingControls;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const newUnit = usePreferencesStore((state) => state.new_document_unit);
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
            aria-busy={length.busy}
            value={length.value}
            options={UNITS}
            error={length.error}
            onChange={(event) =>
              length.choose(event.target.value as LengthUnit)
            }
          />
          <SizeDisplayFields
            unit={length.value}
            fields={sizes}
            testId="document"
          />
          <SelectField
            label="Mass unit"
            data-testid="document-mass-unit-select"
            aria-busy={mass.busy}
            value={mass.value}
            options={MASS_UNITS}
            error={mass.error}
            onChange={(event) =>
              mass.choose(event.target.value as MassUnitChoice)
            }
          />
          <p
            id="document-settings-note"
            className="font-body text-xs text-gauge"
          >
            This is how values are shown. It never resizes the model or rounds
            what is stored. Everyone who opens this document sees it.
          </p>
          <p className="font-body text-xs text-gauge">
            New documents start in {lengthUnitLabel(newUnit)}.{" "}
            <Link
              to="/settings/units"
              onClick={onClose}
              data-testid="document-settings-new"
              className="text-brass underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
            >
              Change that in Settings
            </Link>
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

/** The open document's settings, wherever they are opened from. */
export function DocumentSettings({
  documentName,
  settings,
}: {
  documentName: string;
  settings: DocumentSettingControls;
}) {
  const open = useDocumentSettingsOpen((state) => state.open);
  useEffect(() => {
    useDocumentSettingsOpen.setState({ offered: true });
    return () =>
      useDocumentSettingsOpen.setState({ offered: false, open: false });
  }, []);
  return open ? (
    <DocumentSettingsDialog
      documentName={documentName}
      settings={settings}
      onClose={closeDocumentSettings}
    />
  ) : null;
}
