/**
 * The SECTION VIEW panel (benchmark 2026-12, item 11) — Fusion's Section
 * Analysis dialog, in the inspector rail: the plane (an origin plane, a datum
 * of the part, or a picked planar face), the offset along it, and Flip. Every
 * change is live in the viewport; nothing is written to the part.
 *
 * The offset slider spans the part: its ends are where the plane leaves the
 * body's bounding box, so dragging it sweeps the cut through the whole part,
 * as Fusion's section arrow does. The typed field takes any length, in the
 * document unit (a suffix overrides it).
 */
import { exactLengths } from "../lib/format";
import { carpenterHint } from "../units/length";
import {
  Checkbox,
  formatLength,
  fromMm,
  type LengthUnit,
  lengthUnitLabel,
  NumberField,
  Panel,
  PanelSection,
  parseLength,
  SegmentedControl,
  SelectField,
} from "@loft/design";
import { useEffect, useMemo, useState } from "react";

import { useReadoutUnits } from "../units/documentUnit";
import type { DatumPlaneName, DatumPlaneOption } from "../sketch/plane";
import type { SectionSource } from "../viewport/sectionView";

const ORIGIN_OPTIONS: readonly {
  value: DatumPlaneName;
  label: string;
  hint: string;
}[] = [
  { value: "XY", label: "XY", hint: "Top" },
  { value: "XZ", label: "XZ", hint: "Front" },
  { value: "YZ", label: "YZ", hint: "Right" },
];

const CHIP =
  "inline-flex min-h-target-dense items-center rounded-sm px-1 font-display text-2xs uppercase tracking-[0.14em] text-gauge outline-none transition-colors duration-fast hover:text-brass focus-visible:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass";

export interface SectionPanelProps {
  source: SectionSource;
  offsetMm: number;
  flip: boolean;
  /** The part's datum planes a section can follow. */
  datums: readonly DatumPlaneOption[];
  /** Offsets (mm) where the plane enters and leaves the body, or null. */
  sweepMm: readonly [number, number] | null;
  /** The source no longer resolves (its datum was deleted or rolled back). */
  unresolved: boolean;
  /** A face pick is armed: the next planar face clicked is the plane. */
  pickingFace: boolean;
  /** No planar face can be offered (no body), with the reason. */
  facePickRefusal: string | null;
  documentUnit: LengthUnit;
  onSource: (source: SectionSource) => void;
  onOffset: (offsetMm: number) => void;
  onFlip: (flip: boolean) => void;
  onTogglePickFace: () => void;
  onClose: () => void;
}

export function SectionPanel({
  source,
  offsetMm,
  flip,
  datums,
  sweepMm,
  unresolved,
  pickingFace,
  facePickRefusal,
  documentUnit,
  onSource,
  onOffset,
  onFlip,
  onTogglePickFace,
  onClose,
}: SectionPanelProps) {
  const { places } = useReadoutUnits();
  const span = (mm: number) =>
    places === "auto"
      ? fromMm(mm, documentUnit).toFixed(1)
      : formatLength(mm, documentUnit, {
          decimalPlaces: places,
          unitSuffix: false,
        });
  const unit = lengthUnitLabel(documentUnit);
  const shown = formatLength(offsetMm, documentUnit, { unitSuffix: false });
  const [draft, setDraft] = useState(shown);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setDraft(shown);
    setError(null);
  }, [shown, documentUnit]);

  /** Put the typed offset in force; false when it is not a length. */
  const commit = (): boolean => {
    // Untouched text is a ROUNDED readout: committing it would move the cut.
    if (draft === shown) {
      setError(null);
      return true;
    }
    const mm = parseLength(draft, documentUnit);
    if (mm === null) {
      setError("Type a length");
      return false;
    }
    setError(null);
    onOffset(mm);
    return true;
  };

  const originValue: DatumPlaneName | "" =
    source.kind === "origin" ? source.plane : "";
  const datumOptions = useMemo(
    () => [
      { value: "", label: "Origin plane or face" },
      ...datums.map((d) => ({ value: d.id, label: d.name })),
    ],
    [datums],
  );
  // The slider sweeps the body; a typed offset past either end widens it.
  const [lo, hi] = sweepMm ?? [-50, 50];
  const min = Math.min(lo, offsetMm);
  const max = Math.max(hi, offsetMm);
  const step = Math.max((max - min) / 400, 0.01);

  return (
    <Panel
      aria-label="Section view"
      data-testid="section-panel"
      className="border-0"
    >
      <header className="flex min-h-target-dense items-center gap-2 border-b border-hairline py-1 pl-3 pr-8">
        <h2 className="grow font-display text-2xs uppercase tracking-[0.18em] text-mist">
          Section view
        </h2>
        <span className="font-body text-2xs text-gauge">
          View only, not saved to the part
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Turn off the section view"
          data-testid="section-close"
          className={CHIP}
        >
          Off
        </button>
      </header>
      <PanelSection eyebrow="Plane">
        <div className="flex flex-col gap-1.5 px-3 py-1.5">
          <SegmentedControl<DatumPlaneName | "">
            label="Origin plane"
            hideLabel
            size="dense"
            value={originValue}
            options={ORIGIN_OPTIONS.map((o) => ({
              value: o.value,
              label: o.label,
              "aria-label": `${o.label} plane (${o.hint})`,
              "data-testid": `section-plane-${o.value}`,
            }))}
            onChange={(plane) => {
              if (plane !== "") onSource({ kind: "origin", plane });
            }}
          />
          {datums.length > 0 ? (
            <SelectField
              label="Datum plane"
              layout="inline"
              data-testid="section-datum"
              value={source.kind === "datum" ? source.featureId : ""}
              options={datumOptions}
              onChange={(event) => {
                const datum = datums.find((d) => d.id === event.target.value);
                if (datum !== undefined) {
                  onSource({
                    kind: "datum",
                    featureId: datum.id,
                    label: datum.name,
                  });
                }
              }}
            />
          ) : null}
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="section-pick-face"
              aria-pressed={pickingFace}
              disabled={facePickRefusal !== null}
              title={facePickRefusal ?? undefined}
              onClick={onTogglePickFace}
              className={
                pickingFace
                  ? `${CHIP} text-brass`
                  : `${CHIP} disabled:cursor-not-allowed disabled:opacity-50`
              }
            >
              {pickingFace ? "Click a planar face…" : "Pick a face"}
            </button>
            {source.kind === "face" ? (
              <span
                className="font-body text-xs text-mist"
                data-testid="section-face-label"
              >
                {source.label}
              </span>
            ) : null}
          </div>
          {unresolved ? (
            <p
              role="status"
              data-testid="section-unresolved"
              className="font-body text-xs text-flag"
            >
              That plane is no longer in the part. Pick another.
            </p>
          ) : null}
        </div>
      </PanelSection>
      <PanelSection eyebrow="Offset">
        <div className="flex flex-col gap-1.5 px-3 py-1.5">
          <input
            type="range"
            aria-label="Section offset"
            data-testid="section-offset-slider"
            min={min}
            max={max}
            step={step}
            value={offsetMm}
            onChange={(event) => onOffset(Number(event.target.value))}
            className="w-full accent-brass"
          />
          <div className="flex items-center gap-2">
            <NumberField
              label="Offset"
              layout="inline"
              unit={unit}
              className="grow"
              data-testid="section-offset"
              aria-label={`Section offset (${unit})`}
              error={error}
              value={draft}
              hint={carpenterHint(draft, documentUnit)}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={() => void commit()}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                // This Enter is the offset's, never an open command's OK.
                event.preventDefault();
                // Done typing: the keyboard goes back to the view, so the
                // next shortcut is a shortcut (SECTION-OFFSET-FOCUS).
                if (commit()) event.currentTarget.blur();
              }}
            />
            <Checkbox label="Flip" checked={flip} onChange={onFlip} />
          </div>
          <p
            className="font-data text-2xs text-gauge"
            data-testid="section-readout"
            title={exactLengths([offsetMm], documentUnit, places)}
            data-offset-mm={offsetMm}
            data-flip={flip}
            data-source={source.kind}
          >
            {source.kind === "origin" ? `${source.plane}` : source.label}{" "}
            {offsetMm >= 0 ? "+" : "−"}
            {formatLength(Math.abs(offsetMm), documentUnit, {
              decimalPlaces: places,
            })}
            {flip ? " · flipped" : ""}
            {sweepMm === null ? "" : ` · body spans ${span(lo)} to ${span(hi)}`}
          </p>
        </div>
      </PanelSection>
    </Panel>
  );
}
