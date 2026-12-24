/**
 * "Wheel <1>: 1 joint unresolved — Open sub-assembly", on the component row and
 * under the parent's solve status (ASM-SUB-MATE-ERRORS). The fix is made in the
 * sub-assembly, so the line links to it.
 */
import { Link } from "@tanstack/react-router";

import type { SubFaultNote } from "../assembly/subFaults";

export function SubFaultNotes({
  notes,
  testId,
  className,
}: {
  notes: readonly SubFaultNote[];
  testId: string;
  className: string;
}) {
  if (notes.length === 0) return null;
  return (
    <ul data-testid={testId} className={className}>
      {notes.map((note) => (
        <li key={note.key} role="note" className="font-body text-xs text-flag">
          <span aria-hidden>⚠ </span>
          {note.name}: {note.summary}
          {note.assemblyId !== null ? (
            <>
              {" — "}
              <Link
                to="/assemblies/$assemblyId"
                params={{ assemblyId: note.assemblyId }}
                className="text-brass underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
              >
                Open sub-assembly
              </Link>
            </>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
