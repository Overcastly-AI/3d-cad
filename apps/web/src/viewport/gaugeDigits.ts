/**
 * The gauge's digit handoff gate: which key presses a live `ParametricGauge`
 * takes as the first character of its tag's cell.
 */

/** The character that opens the tag's cell: a digit or a decimal point. */
const VALUE_CHARACTER = /^[0-9.]$/;

/**
 * Claim `event` for the gauge whose grip is `grip`, or leave it untouched.
 * True means the key is the gauge's and has been prevented and stopped.
 * Once a cell is open its keys are `useGaugeCell`'s `keyWhileOpening`.
 */
export function claimGaugeDigit(
  event: KeyboardEvent,
  grip: HTMLElement | null,
): boolean {
  if (event.altKey || event.ctrlKey || event.metaKey) return false;
  if (!VALUE_CHARACTER.test(event.key)) return false;
  // ONLY WHEN THE USER HAS ADDRESSED THE GAUGE (benchmark 2026-12,
  // item 10, shaft note 6): its grip has the keyboard, because it was
  // grabbed, clicked, tabbed to or arrowed. A digit typed with focus
  // anywhere else is not this gauge's: `4` pressed for the isometric
  // view used to set a Revolve's on-canvas angle to 4 while the form
  // still said 360. Fusion and SolidWorks put view keys on the canvas
  // and a value in the on-canvas box only once it has been clicked.
  if (
    grip === null ||
    !(event.target instanceof Node) ||
    !grip.contains(event.target)
  ) {
    return false;
  }
  event.preventDefault();
  // STOP IT HERE. The digit is this gauge's alone: the open command's own field
  // (`useValueTyping` in `lib/commandKeys`) must not take it as well.
  event.stopPropagation();
  return true;
}
