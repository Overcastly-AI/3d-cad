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
import type { InnerParts, InnerRow } from "../../assembly/innerParts";
import type { VisibilityMode } from "../../viewport/instanceVisibility";
import { MassRow, SizeRows } from "./numbers";
import { CARD_ACTIONS, PanelHead } from "./pieces";
import { SHOW_AS } from "./showAs";

const KIND: Record<Exclude<InnerRow["kind"], "copies">, string> = {
  part: "Component",
  "sub-assembly": "Sub-assembly",
  fastener: "Fastener",
  fasteners: "Fasteners",
  pattern: "Pattern copies",
  mirror: "Mirror copies",
};

export function InnerCard({
  row,
  inner,
  view: { visibility, actions },
  onClear,
}: {
  row: InnerRow;
  inner: InnerParts;
  view: { visibility: VisibilityMode; actions: InnerActions };
  onClear: () => void;
}) {
  const numbers = innerNumbers(inner.solved(row), {
    single: row.is === "part" && row.kind !== "sub-assembly",
  });
  return (
    <div data-testid="selected-inner" className="border-b border-hairline pb-1">
      <PanelHead
        kind={
          row.kind === "copies"
            ? `${row.parts.length} components`
            : KIND[row.kind]
        }
        name={row.name}
        onClear={onClear}
      />
      <PanelRow label="In" data-testid="selected-inner-owner">
        {row.owner.fullName}
      </PanelRow>
      <MassRow
        numbers={numbers}
        label={row.is === "set" ? "Mass together" : "Mass"}
      />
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
          <Button onClick={actions.open.run} data-testid="selected-open">
            <ExpandIcon size={14} />
            {actions.open.kind === "sub-assembly"
              ? "Open assembly"
              : "Open part"}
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
          {`Open ${row.owner.name}`}
        </Button>
      </div>
    </div>
  );
}
