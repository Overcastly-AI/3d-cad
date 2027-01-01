/**
 * The hole editor's depth rows (HOLE-DRILL-POINT): how deep the hole goes
 * (through all, a typed depth, or up to a picked face, plane or vertex) and, when
 * it has a bottom, whether that is flat or a drill point. As in Fusion 360 and
 * SolidWorks the depth is to the shoulder, and the point goes past it.
 */
import {
  FieldRow,
  type LengthUnit,
  SegmentedControl,
  type SegmentOption,
} from "@loft/design";

import {
  type DatumFaceSlot,
  type DatumRef,
  EMPTY_MIDPLANE_SIDE,
  midplaneSideOptions,
  refMidplaneSide,
} from "../features/datum";
import { depthError } from "../features/hole";
import {
  type HoleBottom,
  type HoleDepthMode,
  type HoleEndForm,
  includedAngleError,
  vertexPosition,
} from "../features/holeEnd";
import { formatVec3Mm } from "../measure/geometry";
import { FacePickButton, MidplaneSideField } from "./DatumEditor";
import { ValueField } from "./ValueField";

const DEPTH_OPTIONS: ReadonlyArray<SegmentOption<HoleDepthMode>> = [
  {
    value: "through_all",
    label: "Through all",
    "data-testid": "hole-depth-through",
    "aria-label": "Depth: through all",
  },
  {
    value: "blind",
    label: "Blind",
    "data-testid": "hole-depth-blind",
    "aria-label": "Depth: blind pocket",
  },
  {
    value: "to",
    label: "To",
    "data-testid": "hole-depth-to",
    "aria-label": "Depth: to a picked face, plane or vertex",
  },
];

const BOTTOM_OPTIONS: ReadonlyArray<SegmentOption<HoleBottom>> = [
  {
    value: "flat",
    label: "Flat",
    "data-testid": "hole-bottom-flat",
    "aria-label": "Bottom: flat",
  },
  {
    value: "angled",
    label: "Angled",
    "data-testid": "hole-bottom-angled",
    "aria-label": "Bottom: angled drill point",
  },
];

/** The picks a "To" hole's target is made with. */
export interface HoleTargetPicking {
  /** The earlier datum planes it can end at. */
  datumRefs: readonly DatumRef[];
  canPick: boolean;
  facePickArmed: boolean;
  onToggleFacePick: (slot: DatumFaceSlot) => void;
  vertexPickArmed: boolean;
  onToggleVertexPick: () => void;
  /** Why the last face pick was refused, or null. */
  error: string | null;
}

export function HoleEndFields({
  form,
  unit,
  picking,
  onChange,
}: {
  form: HoleEndForm;
  unit: LengthUnit;
  picking: HoleTargetPicking;
  onChange: (change: Partial<HoleEndForm>) => void;
}) {
  const { target } = form;
  const vertex = target.source === "vertex" ? target.vertex : null;
  return (
    <>
      <FieldRow label="Depth">
        <SegmentedControl
          label="Depth"
          hideLabel
          value={form.depthMode}
          options={DEPTH_OPTIONS}
          onChange={(depthMode) => onChange({ depthMode })}
        />
      </FieldRow>
      {form.depthMode === "blind" ? (
        <ValueField
          label="Blind depth"
          layout="inline"
          unit={unit}
          kind="length"
          pointer="/depth/depth_mm"
          data-testid="hole-blind-depth"
          gauge="hole-depth-gauge"
          value={form.depthInput}
          error={depthError(form.depthInput, unit)}
          onValueChange={(depthInput) => onChange({ depthInput })}
          onFocus={(e) => e.currentTarget.select()}
        />
      ) : null}
      {form.depthMode === "to" ? (
        <div className="flex flex-col gap-1 px-3 pb-1">
          <MidplaneSideField
            slot="hole-to-face"
            label="Ends at"
            testIdBase="hole-to"
            side={target.source === "vertex" ? EMPTY_MIDPLANE_SIDE : target}
            refOptions={midplaneSideOptions(picking.datumRefs).map((option) =>
              option.value === ""
                ? {
                    ...option,
                    label:
                      vertex === null
                        ? "Choose a plane…"
                        : `Vertex at ${formatVec3Mm(vertexPosition(vertex))} mm`,
                  }
                : option,
            )}
            armed={picking.facePickArmed}
            canPickFace={picking.canPick}
            autoFocus={false}
            selectAriaLabel="Drill to this plane"
            onSelectRef={(value) =>
              onChange({ target: refMidplaneSide(value) })
            }
            onClearFace={() => onChange({ target: EMPTY_MIDPLANE_SIDE })}
            onToggleFacePick={picking.onToggleFacePick}
          />
          {picking.canPick ? (
            <FacePickButton
              armed={picking.vertexPickArmed}
              testId="hole-to-vertex-pick"
              label={vertex === null ? "Pick a vertex" : "Pick another vertex"}
              armedLabel="Picking… (click a vertex)"
              ariaLabel="Pick a model vertex for the hole to end at"
              onClick={picking.onToggleVertexPick}
            />
          ) : null}
          {picking.error !== null ? (
            <p
              role="alert"
              className="pt-1 font-body text-xs text-flag"
              data-testid="hole-to-error"
            >
              {picking.error}
            </p>
          ) : null}
        </div>
      ) : null}
      {form.depthMode === "through_all" ? null : (
        <>
          <FieldRow label="Bottom">
            <SegmentedControl
              label="Bottom"
              hideLabel
              value={form.bottom}
              options={BOTTOM_OPTIONS}
              onChange={(bottom) => onChange({ bottom })}
            />
          </FieldRow>
          {form.bottom === "angled" ? (
            <ValueField
              label="Tip angle"
              layout="inline"
              unit="°"
              kind="angle"
              pointer="/depth/tip_angle_deg"
              data-testid="hole-tip-angle"
              aria-label="Drill point included angle (degrees)"
              value={form.tipAngleInput}
              error={includedAngleError(form.tipAngleInput)}
              onValueChange={(tipAngleInput) => onChange({ tipAngleInput })}
              onFocus={(e) => e.currentTarget.select()}
            />
          ) : null}
        </>
      )}
    </>
  );
}
