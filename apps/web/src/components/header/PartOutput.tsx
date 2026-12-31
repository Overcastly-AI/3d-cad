import type { PartExportBinding } from "../../features/partExport";
import { ModelOutput } from "../OutputDrawer";

/**
 * Output of a part. A body that BUILT always exports, however it came to be a
 * prefix (a travel stop, or a feature that failed after it): the button says
 * "partial", the drawer names what is missing, and so does the file name.
 * With nothing built, or an unverified rebuild, it says what to fix (EXPORT-3).
 */
export function PartOutput({
  partExport: { gate, exporter },
  lock = null,
  onRollToEnd,
}: {
  partExport: PartExportBinding;
  /** An open sketch or command, which is in no file yet, or null. */
  lock?: string | null;
  /** Take the travel stop to the end; undefined when it is there. */
  onRollToEnd?: (() => void) | undefined;
}) {
  return (
    <ModelOutput
      testIdPrefix="part-export"
      render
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
      noticeAction={
        lock === null && onRollToEnd !== undefined
          ? { label: "Roll to end", run: onRollToEnd }
          : null
      }
      state={gate.state}
    />
  );
}
