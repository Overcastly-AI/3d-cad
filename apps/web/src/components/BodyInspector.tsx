/**
 * The part's right panel: what is selected, or the whole part when nothing is.
 * Under a selection the whole part stays one click away, and its mass stays in
 * view. Every number is the geometry service's own.
 *
 * THE TITLE IS A CLAIM (materials.md §6.1): the numbers are only called mass
 * properties, and there is only a mass row, once `mass_g` exists.
 */
import {
  readoutUnit,
  areaUnitLabel,
  Disclosure,
  formatMass,
  massUnitFor,
  Panel,
  PanelRow,
  volumeUnitLabel,
} from "@loft/design";
import type { ReactNode } from "react";

import type { ShapeProperties } from "../api/tessellate";
import { massState, propertiesEyebrow } from "../features/materials";
import { usePanelFolds } from "../features/panelFolds";
import { bodyStatusReadout, type PartBuild } from "../features/partBuild";
import {
  exactVec3,
  exactExtents,
  formatArea,
  formatCount,
  formatExtents,
  formatVec3,
  formatVolume,
} from "../lib/format";
import { useReadoutUnits } from "../units/documentUnit";
import { BigNumber, CARD_NOTE, PanelHead } from "./inspector/pieces";
import {
  BodyMaterials,
  type MaterialControls,
  PartMaterial,
} from "./MaterialSection";

export interface BodyInspectorProps {
  name: string;
  /** Properties of the last body that built, or null when there is none. */
  properties: ShapeProperties | null;
  build: PartBuild;
  material: MaterialControls;
  /** The selected thing's card; null when nothing is selected. */
  selected?: ReactNode;
  /** The selection is all there is of the part, so its numbers are the part's
   * and are not folded away. */
  selectedIsWhole?: boolean;
}

const EM = "—";

export function BodyInspector({
  name,
  properties,
  build,
  material,
  selected = null,
  selectedIsWhole = false,
}: BodyInspectorProps) {
  const { unit, massUnit, places } = useReadoutUnits();
  const { open, setOpen } = usePanelFolds();
  const mass = massState(properties?.mass_g, material.rows);
  const whole = (
    <WholePart properties={properties} build={build} material={material} />
  );
  return (
    <aside
      className="flex w-full flex-col"
      aria-label="Body inspector"
      data-testid="body-inspector"
    >
      <Panel>
        {selected ?? <PanelHead kind="Part" name={name} />}
        {selected === null || selectedIsWhole ? (
          whole
        ) : (
          <>
            <Disclosure
              inset
              label="Whole part"
              summary={
                mass.kind === "known"
                  ? formatMass(mass.massG, unit, {
                      massUnit,
                      decimalPlaces: places,
                    })
                  : properties === null
                    ? EM
                    : `${formatVolume(properties.volume, unit, places)} ${volumeUnitLabel(unit)}`
              }
              open={open.whole}
              onOpenChange={(value) => setOpen("whole", value)}
              data-testid="whole-part"
            >
              {/* The closed row reads as its title, so it needs air when open. */}
              <div className="pt-2">{whole}</div>
            </Disclosure>
            {open.whole ? null : <NumbersMissing build={build} />}
          </>
        )}
      </Panel>
    </aside>
  );
}

/** The features the part's numbers are without. */
function NumbersMissing({ build }: Pick<BodyInspectorProps, "build">) {
  if (!build.failed) return null;
  const missing = Math.max(1, build.failures.length) + build.waiting.length;
  return (
    <p className={CARD_NOTE} data-testid="numbers-missing">
      Without the {missing === 1 ? "feature" : `${missing} features`} that did
      not build.
    </p>
  );
}

function WholePart({
  properties: props,
  build,
  material,
}: Pick<BodyInspectorProps, "properties" | "build" | "material">) {
  // Stored values are millimeters and grams; they convert here, and the mass
  // unit follows the document's length unit (materials.md §5).
  const { unit, massUnit, places } = useReadoutUnits();
  const length = readoutUnit(unit, places);
  const exact = (at: Parameters<typeof exactVec3>[0]) =>
    exactVec3(at, unit, places);
  const { open, setOpen } = usePanelFolds();
  const mass = massState(props?.mass_g, material.rows);
  const centerOfMass = props?.center_of_mass ?? null;
  return (
    <>
      <div data-testid="material-controls">
        <PartMaterial {...material} state={mass} />
      </div>
      <div role="group" aria-label={propertiesEyebrow(mass)} className="pb-1">
        {mass.kind === "known" ? (
          <BigNumber
            label="Mass"
            unit={massUnitFor(unit, mass.massG, massUnit)}
            data-testid="prop-mass"
          >
            {formatMass(mass.massG, unit, {
              massUnit,
              decimalPlaces: places,
              unitSuffix: false,
            })}
          </BigNumber>
        ) : null}
        <NumbersMissing build={build} />
        <PanelRow
          label="Size"
          unit={length}
          title={
            props ? exactExtents(props.bounding_box, unit, places) : undefined
          }
          data-testid="prop-extents"
        >
          {props
            ? formatExtents(
                props.bounding_box.min,
                props.bounding_box.max,
                unit,
                places,
              )
            : EM}
        </PanelRow>
        <PanelRow
          label="Volume"
          unit={volumeUnitLabel(unit)}
          data-testid="prop-volume"
        >
          {props ? formatVolume(props.volume, unit, places) : EM}
        </PanelRow>
        <PanelRow
          label="Surface area"
          unit={areaUnitLabel(unit)}
          data-testid="prop-area"
        >
          {props ? formatArea(props.surface_area, unit, places) : EM}
        </PanelRow>
      </div>
      <Disclosure
        inset
        label="Details"
        summary=""
        open={open.details}
        onOpenChange={(value) => setOpen("details", value)}
        data-testid="part-details"
      >
        {/* Two different points: the center of mass is mass-weighted, the
            centroid is the volume's center. They differ once the bodies are
            made of different materials. */}
        {centerOfMass !== null ? (
          <PanelRow
            label="Center of mass"
            unit={length}
            title={exact(centerOfMass)}
            data-testid="prop-center-of-mass"
          >
            {formatVec3(centerOfMass, unit, places)}
          </PanelRow>
        ) : null}
        <PanelRow
          label="Centroid"
          unit={length}
          title={props ? exact(props.centroid) : undefined}
          data-testid="prop-centroid"
        >
          {props ? formatVec3(props.centroid, unit, places) : EM}
        </PanelRow>
        <PanelRow
          label="Min corner"
          unit={length}
          title={props ? exact(props.bounding_box.min) : undefined}
          data-testid="prop-bbox-min"
        >
          {props ? formatVec3(props.bounding_box.min, unit, places) : EM}
        </PanelRow>
        <PanelRow
          label="Max corner"
          unit={length}
          title={props ? exact(props.bounding_box.max) : undefined}
          data-testid="prop-bbox-max"
        >
          {props ? formatVec3(props.bounding_box.max, unit, places) : EM}
        </PanelRow>
        <PanelRow label="Faces" data-testid="prop-faces">
          {props ? formatCount(props.topology.faces) : EM}
        </PanelRow>
        <PanelRow label="Edges" data-testid="prop-edges">
          {props ? formatCount(props.topology.edges) : EM}
        </PanelRow>
        <PanelRow label="Shells" data-testid="prop-shells">
          {props ? formatCount(props.topology.shells) : EM}
        </PanelRow>
      </Disclosure>
      <BodyMaterials
        {...material}
        formatBodyMass={(grams) =>
          formatMass(grams, unit, { massUnit, decimalPlaces: places })
        }
      />
    </>
  );
}

/**
 * Which state of the part the numbers are for. Pinned under the panel, so it
 * is in view whatever is selected and however long the panel is. It reads the
 * same `build` as the browser and the Output drawer, so they cannot disagree.
 */
export function BodyStatus({ build }: Pick<BodyInspectorProps, "build">) {
  const readout = bodyStatusReadout(build);
  return (
    <div
      // Up to date is what is expected: said to a screen reader, not shown.
      className={
        readout.status === "up-to-date"
          ? "sr-only"
          : "flex min-h-target-dense flex-wrap items-center gap-x-2 border border-t-0 border-hairline bg-anvil px-3 py-0.5"
      }
      data-testid="body-titleblock-footer"
    >
      <span className="sr-only">Status</span>
      <span
        className={`font-data text-xs ${
          readout.tone === "flag" ? "text-flag" : "text-mist"
        }`}
        data-testid="body-status"
        data-body-status={readout.status}
        aria-live="polite"
      >
        {readout.label}
      </span>
      {readout.detail !== null ? (
        <span
          className="font-body text-xs text-gauge"
          data-testid="body-status-detail"
        >
          {readout.detail}
        </span>
      ) : null}
    </div>
  );
}
