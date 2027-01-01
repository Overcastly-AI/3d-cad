/**
 * The selected component, at the top of the assembly's right panel. Its verbs
 * are the ones its right-click menu has, bound to the same component.
 */
import {
  readoutUnit,
  Button,
  ExpandIcon,
  ExportIcon,
  FastenerIcon,
  FixedIcon,
  NewComponentIcon,
  PanelRow,
  RenameIcon,
  SegmentedControl,
} from "@loft/design";
import { useQuery } from "@tanstack/react-query";

import type {
  EvaluateAssemblyResult,
  InstanceResponse,
  Placement,
} from "../../api/assemblies";
import { fetchMaterials, type MaterialAssignment } from "../../api/materials";
import {
  type ComponentActions,
  copyHereLabel,
  SAVE_OUT,
} from "../../assembly/assemblyMenus";
import type { FeatureTreeResponse } from "../../api/parts";
import { heldOn, holdOf } from "../../assembly/componentHolds";
import { componentNumbers } from "../../assembly/componentNumbers";
import { useMadeOf } from "../../assembly/useMadeOf";
import { componentPose } from "../../assembly/sceneInstances";
import { isCustomRow } from "../../features/customFeature";
import { materialName } from "../../features/materials";
import { knownMaterials } from "../../features/ownMaterials";
import { exactVec3, formatVec3 } from "../../lib/format";
import { useReadoutUnits } from "../../units/documentUnit";
import type { VisibilityMode } from "../../viewport/instanceVisibility";
import { MassRow, SizeRows } from "./numbers";
import { CARD_ACTIONS, PanelHead } from "./pieces";
import { SHOW_AS } from "./showAs";

export function ComponentCard({
  instance,
  evaluation,
  nameOf,
  subPoses,
  materials,
  tree,
  verbs: { state, actions },
  onClear,
}: {
  instance: InstanceResponse;
  evaluation: EvaluateAssemblyResult | undefined;
  nameOf: (occurrenceId: string) => string;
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
  const { unit, places } = useReadoutUnits();
  const { position } = componentPose(instance, evaluation, subPoses);
  const library = useQuery({
    queryKey: ["materials"],
    queryFn: () => fetchMaterials(),
    staleTime: Infinity,
    retry: false,
  });
  const known = knownMaterials(library.data ?? [], materials);
  const numbers = componentNumbers(instance, evaluation);
  const held = heldOn(instance, nameOf);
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
      <MassRow numbers={numbers} />
      {!isPart || made === null ? null : made.length > 0 ? (
        <PanelRow label="Material" data-testid="selected-material">
          {made.map((key) => materialName(known, key)).join(", ")}
        </PanelRow>
      ) : numbers.volume !== null && numbers.massG === null ? (
        <PanelRow label="Material" data-testid="selected-material">
          None. Set it in the part.
        </PanelRow>
      ) : null}
      <SizeRows numbers={numbers} />
      <PanelRow
        label="Position"
        unit={readoutUnit(unit, places)}
        title={exactVec3(position, unit, places)}
        data-testid="selected-position"
      >
        {formatVec3(position, unit, places)}
      </PanelRow>
      {held === null ? null : (
        <PanelRow label="Held on" data-testid="selected-held-on">
          {held}
          {holdOf(evaluation, instance.id)?.state === "error"
            ? ", face lost"
            : ""}
        </PanelRow>
      )}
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
        {actions.release === undefined ? null : (
          <Button
            onClick={actions.release}
            disabled={state.busy}
            data-testid="selected-release"
          >
            <FixedIcon size={14} />
            Release from face
          </Button>
        )}
        {actions.partFile?.saveOut === undefined ? null : (
          <Button
            onClick={actions.partFile.saveOut}
            disabled={state.busy}
            data-testid="selected-save-out"
          >
            <ExportIcon size={14} />
            {SAVE_OUT}
          </Button>
        )}
        {actions.partFile?.copyHere === undefined ? null : (
          <Button
            onClick={actions.partFile.copyHere}
            disabled={state.busy}
            data-testid="selected-copy-here"
          >
            <NewComponentIcon size={14} />
            {copyHereLabel(actions.partFile.count)}
          </Button>
        )}
      </div>
    </div>
  );
}
