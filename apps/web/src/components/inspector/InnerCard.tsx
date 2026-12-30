/**
 * A component picked inside a sub-assembly, at the top of the assembly's right
 * panel: which assembly it belongs to, its numbers, and the way there.
 */
import {
  AssemblyIcon,
  Button,
  ExpandIcon,
  PanelRow,
  RenameIcon,
  SegmentedControl,
} from "@loft/design";

import type { InnerActions } from "../../assembly/assemblyMenus";
import { innerNumbers } from "../../assembly/componentNumbers";
import type { InnerPart, InnerParts } from "../../assembly/innerParts";
import type { VisibilityMode } from "../../viewport/instanceVisibility";
import { MassRow, SizeRows } from "./numbers";
import { CARD_ACTIONS, PanelHead } from "./pieces";
import { SHOW_AS } from "./showAs";

const KIND: Record<InnerPart["kind"], string> = {
  part: "Component",
  "sub-assembly": "Sub-assembly",
  fastener: "Fastener",
};

export function InnerCard({
  part,
  inner,
  view: { visibility, actions },
  onClear,
}: {
  part: InnerPart;
  inner: InnerParts;
  view: { visibility: VisibilityMode; actions: InnerActions };
  onClear: () => void;
}) {
  const numbers = innerNumbers(inner.rows(part.path), {
    single: part.kind !== "sub-assembly",
  });
  return (
    <div data-testid="selected-inner" className="border-b border-hairline pb-1">
      <PanelHead kind={KIND[part.kind]} name={part.name} onClear={onClear} />
      <PanelRow label="In" data-testid="selected-inner-owner">
        {part.owner.fullName}
      </PanelRow>
      <MassRow numbers={numbers} />
      <SizeRows numbers={numbers} />
      <SegmentedControl<VisibilityMode>
        label="Show as"
        value={visibility}
        options={SHOW_AS}
        onChange={actions.setVisibility}
        className="px-3 pt-1"
      />
      <div className={CARD_ACTIONS}>
        {actions.open === null ? null : (
          <Button onClick={actions.open} data-testid="selected-open">
            <ExpandIcon size={14} />
            {part.kind === "sub-assembly" ? "Open assembly" : "Open part"}
          </Button>
        )}
        {actions.editInPlace === null ? null : (
          <Button
            onClick={actions.editInPlace}
            data-testid="selected-edit-in-place"
          >
            <RenameIcon size={14} />
            Edit in place
          </Button>
        )}
        <Button onClick={actions.openOwner} data-testid="selected-open-owner">
          <AssemblyIcon size={14} />
          {`Open ${part.owner.name}`}
        </Button>
      </div>
    </div>
  );
}
