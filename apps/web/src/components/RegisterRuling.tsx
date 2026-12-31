/** The blank lines of the document register. */

/**
 * The unfiled lines of the drawer, ruled at the row rhythm and running to the
 * bottom of the frame. A log book's blank lines: it is the register's ground,
 * not a control, so it is `aria-hidden` and never focusable — the same standing
 * the sheet grid behind the page has. It exists because a register that stops
 * a third of the way down the frame reads as a card on a web page, and one that
 * runs to the edge reads as the drawer it is.
 */
export function RuledRemainder({ gutter }: { gutter: string }) {
  return (
    // `basis-0 min-h-0`: the blank lines fill what the filed rows LEAVE and
    // nothing more. Before REGISTER-2 they were 24 real lines at the end of the
    // page scroll, so a full drawer paid ~960 px of empty ruling for a flourish
    // that only exists to keep a SHORT drawer from reading as a card in a void.
    <div
      className="flex min-h-0 shrink grow basis-0 overflow-hidden"
      aria-hidden="true"
      data-testid="register-ruled-remainder"
    >
      {/* The scribed margin runs the whole height of the drawer, not just past
          the filed rows — one straight left rule from header to frame edge. */}
      <div
        className={`${gutter} shrink-0 border-l-2 border-transparent bg-carbide`}
      />
      <RuledLines />
    </div>
  );
}

/**
 * Enough blank lines to reach the bottom of a tall frame; the container clips
 * the rest, so this is a ceiling rather than a layout constant to keep in sync.
 */
const RULED_LINES = 24;

/** The blank lines themselves, at the filed rows' exact 41px rhythm. */
export function RuledLines() {
  return (
    <div className="grow overflow-hidden" aria-hidden="true">
      {Array.from({ length: RULED_LINES }, (_, index) => (
        <div key={index} className="h-10 border-b border-hairline/40" />
      ))}
    </div>
  );
}
