/**
 * The one conversion seam for document length units (docs/design/units.md §U2).
 *
 * A single React context carries the loaded document's `length_unit` down to
 * every dimension cell and readout. The document editors (part + assembly) wrap
 * their chrome in {@link DocumentUnitProvider} fed by the loaded document; every
 * length input reads {@link useDocumentLengthUnit} to (a) label its cell with the
 * unit and (b) parse/format its value at the mm boundary. Nothing below this
 * seam knows about units — the value that crosses the wire is always canonical
 * mm.
 *
 * Default is `"mm"` so a component rendered outside a provider (a test harness,
 * a legacy surface) behaves exactly as before this slice — canonical mm in, mm
 * out — which keeps the change backward compatible.
 *
 * The document's mass unit and number format come along for READOUTS only
 * ({@link useReadoutUnits}): text in a field that can be edited always shows
 * the value it holds.
 */
import {
  type LengthUnit,
  type MassUnitChoice,
  type NumberFormat,
  numberFormatOf,
  type SizeDisplaySettings,
} from "@loft/design";
import {
  createContext,
  type ReactNode,
  useContext,
  useMemo,
  useState,
} from "react";

export interface ReadoutUnits {
  unit: LengthUnit;
  massUnit: MassUnitChoice;
  /** How sizes are written: decimals, fractions or significant digits. */
  places: NumberFormat;
}

const DEFAULTS: SizeDisplaySettings & { mass_unit: MassUnitChoice } = {
  mass_unit: "auto",
  decimal_places: "auto",
  size_display: "decimals",
  fraction_denominator: 16,
  significant_digits: 4,
};

const DocumentUnitsContext = createContext<
  ReadoutUnits & { settings: typeof DEFAULTS }
>({ unit: "mm", massUnit: "auto", places: "auto", settings: DEFAULTS });

export interface DocumentUnitProviderProps {
  /** The loaded document's display unit; `undefined`/`null` falls back to mm. */
  unit: LengthUnit | null | undefined;
  /** The loaded document, for its other display settings. */
  document?: Partial<typeof DEFAULTS> | undefined;
  children: ReactNode;
}

/** Provide the loaded document's length unit to every dimension cell below. */
export function DocumentUnitProvider({
  unit,
  document,
  children,
}: DocumentUnitProviderProps) {
  const {
    mass_unit = DEFAULTS.mass_unit,
    decimal_places = DEFAULTS.decimal_places,
    size_display = DEFAULTS.size_display,
    fraction_denominator = DEFAULTS.fraction_denominator,
    significant_digits = DEFAULTS.significant_digits,
  } = document ?? DEFAULTS;
  const units = useMemo(() => {
    const settings = {
      mass_unit,
      decimal_places,
      size_display,
      fraction_denominator,
      significant_digits,
    };
    const shown = unit ?? "mm";
    return {
      unit: shown,
      massUnit: mass_unit,
      places: numberFormatOf(settings, shown),
      settings,
    };
  }, [
    unit,
    mass_unit,
    decimal_places,
    size_display,
    fraction_denominator,
    significant_digits,
  ]);
  return (
    <DocumentUnitsContext.Provider value={units}>
      {children}
    </DocumentUnitsContext.Provider>
  );
}

/** The current document's length unit (mm outside a provider). */
export function useDocumentLengthUnit(): LengthUnit {
  return useContext(DocumentUnitsContext).unit;
}

/** How the document shows values: its units and how it writes sizes. */
export function useReadoutUnits(): ReadoutUnits {
  return useContext(DocumentUnitsContext);
}

/**
 * The unit a typed value is read in: the one its editor opened with, for as
 * long as the editor is about the same thing. The document's unit can change
 * under it (its own menu, another window), and "25.4" typed or seeded as
 * millimeters must not be saved as 25.4 in. `about` is what the editor is open
 * on, by identity; null or undefined while nothing is open, which follows the
 * document.
 */
export function useHeldUnit(document: LengthUnit, about: unknown): LengthUnit {
  const open = about ?? null;
  const [held, setHeld] = useState({ about: open, unit: document });
  if (held.about === open && (open !== null || held.unit === document)) {
    return held.unit;
  }
  setHeld({ about: open, unit: document });
  return document;
}

/** {@link useHeldUnit} for every cell and label inside. */
export function HeldUnits({
  about,
  children,
}: {
  about: unknown;
  children: ReactNode;
}) {
  const document = useContext(DocumentUnitsContext);
  const unit = useHeldUnit(document.unit, about);
  return (
    <DocumentUnitProvider unit={unit} document={document.settings}>
      {children}
    </DocumentUnitProvider>
  );
}
