/** Where a dragged row would land, and why a place was refused. */
import { Button, cx } from "@loft/design";

import { conflictMessage, type OrderConflict } from "../featureOrder";
import type { RefusedPlace } from "./useRowReorder";

/** The line the row would land on, with the reason when it cannot. */
export function DropLine({ conflict }: { conflict: OrderConflict | null }) {
  return (
    <li
      className="pl-[38px] pr-3"
      data-testid="reorder-seat"
      data-legal={conflict === null || undefined}
    >
      <span
        className={cx(
          "block h-0.5",
          conflict === null ? "bg-brass" : "bg-flag",
        )}
      />
      {conflict === null ? null : (
        <span className="my-1 block font-body text-xs text-flag">
          {conflictMessage(conflict)}
        </span>
      )}
    </li>
  );
}

/** The reason under a row of the browser. */
export function RefusedMove(props: Parameters<typeof RefusedNote>[0]) {
  return (
    <li className="my-1 ml-[38px] mr-3 border-l-2 border-flag pl-2.5">
      <RefusedNote {...props} />
    </li>
  );
}

/** Kept after the drop, and focusable, so the reason can be read. */
export function RefusedNote({
  refused,
  onRepair,
  onDismiss,
}: {
  refused: RefusedPlace;
  onRepair: () => void;
  onDismiss: () => void;
}) {
  const message = conflictMessage(refused.conflict);
  return (
    <>
      <div
        role="alert"
        tabIndex={0}
        data-testid="reorder-refusal"
        aria-label={`Not moved. ${message}`}
        className="font-body text-xs text-mist focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brass"
      >
        <b className="font-semibold text-flag">Not moved.</b> {message}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {refused.repair === null ? null : (
          <Button
            variant="ghost"
            className="mt-1.5 py-0.5 text-xs"
            data-testid="reorder-repair"
            onClick={onRepair}
          >
            {refused.repair.label}
          </Button>
        )}
        <Button
          variant="ghost"
          className="mt-1.5 py-0.5 text-xs"
          data-testid="reorder-refusal-dismiss"
          onClick={onDismiss}
        >
          Leave it here
        </Button>
      </div>
    </>
  );
}
