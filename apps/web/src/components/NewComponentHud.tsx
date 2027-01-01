/**
 * New component's prompt: a flat face to start on, or the origin. SolidWorks
 * asks the same when a part is made inside an assembly.
 */
import { Button } from "@loft/design";

import { RailDock } from "./ChromeRail";

export function NewComponentHud({
  making,
  onOrigin,
  onCancel,
}: {
  /** It is being made: nothing more can be picked. */
  making: boolean;
  onOrigin: () => void;
  onCancel: () => void;
}) {
  return (
    <RailDock side="left">
      <div
        role="status"
        data-testid="new-component-hud"
        data-command-surface=""
        className="border border-brass bg-anvil px-3 py-2"
      >
        <span className="block font-display text-2xs uppercase tracking-[0.18em] text-brass">
          New component
        </span>
        <span className="mt-1 block font-body text-xs text-mist">
          {making
            ? "Making the component…"
            : "Click a flat face to start on. The new component is held there."}
        </span>
        <div className="mt-2 flex gap-2">
          <Button
            onClick={onOrigin}
            disabled={making}
            data-testid="new-component-origin"
          >
            Start at the origin
          </Button>
          <Button
            variant="ghost"
            onClick={onCancel}
            disabled={making}
            data-testid="new-component-cancel"
          >
            Cancel
          </Button>
        </div>
      </div>
    </RailDock>
  );
}
