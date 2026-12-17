import { cx } from "../cx";
import { CloseIcon } from "./icons";

export interface PickChip {
  /** Stable identity of the pick (a signature key). */
  key: string;
  /** What the modeller reads ("Line 20 mm"). */
  label: string;
}

export interface PickChipsProps {
  /** What the chips are, for the list's accessible name ("Picked edges"). */
  label: string;
  /** The picks, in pick order. */
  chips: readonly PickChip[];
  /** A click on a chip removes that pick. */
  onRemove: (key: string) => void;
  /** The chip under the pointer or focus, so the viewport can light it. */
  onHover?: (key: string | null) => void;
  "data-testid"?: string;
}

/**
 * THE SELECTION LIST of a pick command: one chip per pick, as Fusion 360's
 * selection rows and Onshape's query boxes list them. A click on a chip
 * removes that pick, which is the way to drop a pick the camera hides; hover
 * or focus names it back to the viewport. Every chip meets the 24px dense
 * target floor. Renders nothing when there are no picks.
 */
export function PickChips({
  label,
  chips,
  onRemove,
  onHover,
  "data-testid": testId,
}: PickChipsProps) {
  if (chips.length === 0) return null;
  return (
    <ul
      aria-label={label}
      data-testid={testId}
      className="flex max-h-[7rem] flex-wrap gap-1 overflow-y-auto"
    >
      {chips.map((chip, i) => (
        <li key={chip.key}>
          <button
            type="button"
            aria-label={`Remove ${chip.label}`}
            title={`Remove ${chip.label}`}
            data-testid={testId === undefined ? undefined : `${testId}-${i}`}
            onClick={() => onRemove(chip.key)}
            onPointerEnter={() => onHover?.(chip.key)}
            onPointerLeave={() => onHover?.(null)}
            onFocus={() => onHover?.(chip.key)}
            onBlur={() => onHover?.(null)}
            className={cx(
              "group flex min-h-target-dense items-center gap-1.5 rounded-sm border border-brass/60 bg-brass/10 pl-2 pr-1 font-data text-xs text-mist transition-colors duration-fast",
              "hover:border-brass hover:bg-brass/20",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brass",
            )}
          >
            <span>{chip.label}</span>
            <CloseIcon
              size={10}
              aria-hidden
              className="text-gauge group-hover:text-brass"
            />
          </button>
        </li>
      ))}
    </ul>
  );
}
