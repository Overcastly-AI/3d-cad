/**
 * What was asked of a component inside a sub-assembly is done in that
 * sub-assembly, where every use of it changes. Nothing was done here, so this
 * says where, with the way there.
 */
import { Button } from "@loft/design";

import type { InnerRow } from "../assembly/innerParts";
import {
  type AskedInside,
  useAssemblyBrowserStore,
} from "../features/assemblyBrowserStore";

export function ElsewhereNotice({
  row,
  openOwner,
}: {
  /** The picked one, or null when none is. */
  row: InnerRow | null;
  openOwner: (row: InnerRow) => void;
}) {
  const asked: AskedInside | null = useAssemblyBrowserStore((s) => s.elsewhere);
  const ask = useAssemblyBrowserStore((s) => s.askElsewhere);
  if (row === null || asked === null) return null;
  return (
    <div
      role="status"
      data-testid="done-elsewhere"
      className="absolute bottom-3 left-1/2 z-10 flex max-w-md -translate-x-1/2 flex-wrap items-center gap-2 rounded-sm border border-hairline bg-anvil px-3 py-2 font-body text-xs text-mist"
    >
      <span>
        {row.is === "part"
          ? `${row.name} is part of ${row.owner.name}. Open ${row.owner.name} to ${asked} it.`
          : `These ${row.parts.length} are part of ${row.owner.name}. Open ${row.owner.name} to ${asked} them.`}
      </span>
      <Button onClick={() => openOwner(row)} data-testid="done-elsewhere-open">
        {`Open ${row.owner.name}`}
      </Button>
      <Button onClick={() => ask(null)} data-testid="done-elsewhere-dismiss">
        Dismiss
      </Button>
    </div>
  );
}
