import type { PartExportBinding } from "../../features/partExport";
import { ModelExportMenu } from "./ExportMenu";

/**
 * Export for a part. A body that BUILT always exports, however it came to be a
 * prefix (a travel stop, or a feature that failed after it): the button says
 * "Export partial", the menu names what is missing, and so does the file name.
 * With nothing built, or an unverified rebuild, it says what to fix (EXPORT-3).
 */
export function PartExportMenu({
  partExport: { gate, exporter },
  lock = null,
}: {
  partExport: PartExportBinding;
  /** An open sketch or command, which is in no file yet, or null. */
  lock?: string | null;
}) {
  return (
    <ModelExportMenu
      testIdPrefix="part-export"
      exporter={exporter}
      blockedReason={lock ?? gate.blockedReason}
      partial={gate.partial}
      statusLabel={gate.partial ? "Partial" : undefined}
      notice={
        lock !== null || gate.notice === null
          ? null
          : {
              text: gate.notice,
              tone: gate.state === "feature-error" ? "flag" : "quiet",
            }
      }
      state={gate.state}
    />
  );
}
