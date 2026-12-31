/** The part's materials whose originals have changed since. The part keeps what
 * it has; taking the new one is the user's to say, and one step to undo. */
import { Notice } from "@loft/design";

import type { MaterialAssignment } from "../api/materials";
import type { UserMaterial } from "../api/ownMaterials";
import { outdated, updated, updateText } from "../features/ownMaterials";

export function MaterialUpdates({
  assignment,
  mine,
  busy,
  assign,
}: {
  assignment: MaterialAssignment;
  mine: readonly UserMaterial[];
  busy: boolean;
  assign: (
    change: (now: MaterialAssignment) => MaterialAssignment,
  ) => Promise<boolean>;
}) {
  return outdated(assignment, mine).map((one) => (
    <Notice
      key={one.held.id}
      role="status"
      label="Material changed"
      tone="gauge"
      layout="stacked"
      className="mx-3 mb-2 border border-l-2 border-hairline"
      data-testid="material-update"
      action={{
        label: busy ? "Updating…" : "Update",
        onClick: () => {
          if (!busy) void assign((now) => updated(now, one.now));
        },
        testId: "material-update-apply",
      }}
    >
      {updateText(one)}
    </Notice>
  ));
}
