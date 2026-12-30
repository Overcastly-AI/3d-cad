/**
 * The selected component, at the top of the assembly's right panel. Its verbs
 * are the ones its right-click menu has, bound to the same component.
 */
import {
  readoutUnit,
  Button,
  ExpandIcon,
  FastenerIcon,
  formatMass,
  massUnitFor,
  PanelRow,
  RenameIcon,
  SegmentedControl,
  volumeUnitLabel,
} from "@loft/design";
import { useQuery } from "@tanstack/react-query";

import type {
  EvaluateAssemblyResult,
  InstanceResponse,
  Placement,
} from "../../api/assemblies";
import { fetchMaterials, type MaterialAssignment } from "../../api/materials";
import type { ComponentActions } from "../../assembly/assemblyMenus";
import type { FeatureTreeResponse } from "../../api/parts";
import { componentNumbers } from "../../assembly/componentNumbers";
import { useMadeOf } from "../../assembly/useMadeOf";
import { componentPose } from "../../assembly/sceneInstances";
import { isCustomRow } from "../../features/customFeature";
import { materialName } from "../../features/materials";
import {
  exactExtents,
  exactVec3,
  formatExtents,
  formatVec3,
  formatVolume,
} from "../../lib/format";
import { useReadoutUnits } from "../../units/documentUnit";
import type { VisibilityMode } from "../../viewport/instanceVisibility";
import { BigNumber, CARD_ACTIONS, CARD_NOTE, PanelHead } from "./pieces";
import { SHOW_AS } from "./showAs";

export function ComponentCard({
  instance,
  evaluation,
  subPoses,
  materials,
  tree,
  verbs: { state, actions },
  onClear,
}: {
  instance: InstanceResponse;
  evaluation: EvaluateAssemblyResult | undefined;
  subPoses: ReadonlyMap<string, Placement>;
  /** What its part is made of; it is set in the part. */
  materials: MaterialAssignment | null | undefined;
  /** Its part's features. */
  tree?: Pick<FeatureTreeResponse, "features"> | undefined;
  verbs: {
    state: { visibility: VisibilityMode; busy: boolean };
    actions: ComponentActions;
  };
  onClear: () => void;
}) {
  const { unit, massUnit, places } = useReadoutUnits();
  const { position } = componentPose(instance, evaluation, subPoses);
  const library = useQuery({
    queryKey: ["materials"],
    queryFn: () => fetchMaterials(),
    staleTime: Infinity,
    retry: false,
  });
  const numbers = componentNumbers(instance, evaluation);
  const isPart = instance.ref_document_kind === "part";
  const made = useMadeOf(
    instance.ref_document_id,
    numbers.meshGlbId,
    isPart ? materials : null,
    tree?.features.some(isCustomRow),
  );
  return (
    <div
      data-testid="selected-component"
      className="border-b border-hairline pb-1"
    >
      <PanelHead
        kind={
          actions.editFastener !== undefined
            ? "Fastener"
            : isPart
              ? "Component"
              : "Sub-assembly"
        }
        name={instance.name}
        onClear={onClear}
      />
      {numbers.massG === null ? null : (
        <BigNumber
          label="Mass"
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
      {!isPart || made === null ? null : made.length > 0 ? (
        <PanelRow label="Material" data-testid="selected-material">
          {made.map((key) => materialName(library.data ?? [], key)).join(", ")}
        </PanelRow>
      ) : numbers.volume !== null && numbers.massG === null ? (
        <PanelRow label="Material" data-testid="selected-material">
          None. Set it in the part.
        </PanelRow>
      ) : null}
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
      <PanelRow
        label="Position"
        unit={readoutUnit(unit, places)}
        title={exactVec3(position, unit, places)}
        data-testid="selected-position"
      >
        {formatVec3(position, unit, places)}
      </PanelRow>
      <SegmentedControl<VisibilityMode>
        label="Show as"
        value={state.visibility}
        options={SHOW_AS}
        onChange={actions.setVisibility}
        className="px-3 pt-1"
      />
      <div className={CARD_ACTIONS}>
        {actions.open === undefined ? null : (
          <Button onClick={actions.open} data-testid="selected-open">
            <ExpandIcon size={14} />
            {isPart ? "Open part" : "Open assembly"}
          </Button>
        )}
        {actions.editInPlace === undefined ? null : (
          <Button
            onClick={actions.editInPlace}
            data-testid="selected-edit-in-place"
          >
            <RenameIcon size={14} />
            Edit in place
          </Button>
        )}
        {actions.editFastener === undefined ? null : (
          <Button
            onClick={actions.editFastener}
            disabled={state.busy}
            data-testid="selected-edit-fastener"
          >
            <FastenerIcon size={14} />
            Edit fastener
          </Button>
        )}
      </div>
    </div>
  );
}
