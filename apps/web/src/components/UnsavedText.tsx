/** Typed text that found no cell to go in: shown until the user is done with it. */
import type { UnsavedText } from "../routes/drawing/useCellEditing";

export function UnsavedTextAlert({
  items,
  onDismiss,
}: {
  items: readonly UnsavedText[];
  onDismiss: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <div
      role="alert"
      data-testid="drawing-unsaved-text"
      className="absolute left-1/2 top-3 z-20 w-full max-w-md -translate-x-1/2 border border-flag bg-anvil px-3 py-2 shadow-float"
    >
      <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
        Not saved
      </span>
      <ul className="mt-1 flex max-h-[192px] flex-col gap-2 overflow-y-auto">
        {items.map((item, i) => (
          <li key={i} className="font-body text-xs text-mist">
            {item.reason} {item.label}:
            <span className="mt-0.5 block select-text whitespace-pre-wrap break-words font-data">
              {item.text}
            </span>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={onDismiss}
        className="mt-2 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
      >
        Dismiss
      </button>
    </div>
  );
}
