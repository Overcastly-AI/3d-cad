/**
 * The Appearance panel's faces (APPEARANCE-PER-FACE): which are picked, and
 * what became of the stored face colours the part no longer shows.
 */
import { PanelSection } from "@loft/design";

import { winningEntries } from "../features/faceAppearances";
import type { FaceAppearances } from "../routes/part/useAppearances";

const TEXT = "font-body text-xs text-gauge";
const LINK =
  "inline-flex min-h-target-dense shrink-0 items-center rounded-sm px-1 font-body text-xs text-mist underline outline-none hover:text-brass focus-visible:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:cursor-not-allowed disabled:opacity-50";

/** The picked faces, or how to pick some. */
export function AppearanceFaceTarget({ faces }: { faces: FaceAppearances }) {
  const count = faces.picked.length;
  return (
    <div
      className="flex min-h-target items-center gap-2 px-3 py-1"
      data-testid="appearance-faces"
      data-count={count}
    >
      <p className={count === 0 ? TEXT : "font-body text-xs text-mist"}>
        {count === 0
          ? "Click the faces to colour. Click one again to let it go."
          : count === 1
            ? "1 face selected"
            : `${count} faces selected`}
      </p>
      {count > 0 ? (
        <button
          type="button"
          data-testid="appearance-faces-clear"
          onClick={faces.clearPicked}
          className={`${LINK} ml-auto`}
        >
          Deselect
        </button>
      ) : null}
    </div>
  );
}

/** Face colours to know about: those over a body's, and those not shown. */
export function FaceColourNotes({
  faces,
  busy,
}: {
  faces: FaceAppearances;
  busy: boolean;
}) {
  const shown = winningEntries(faces.entries).size;
  const overBodies = faces.scope === "bodies" && shown > 0;
  if (
    !overBodies &&
    faces.hidden.length === 0 &&
    faces.failure === null &&
    faces.notice === null
  ) {
    return null;
  }
  return (
    <PanelSection eyebrow="Face colours">
      <ul
        className="flex flex-col gap-1.5 px-3 py-1.5"
        role="list"
        data-testid="appearance-face-notes"
      >
        {overBodies ? (
          <li className="flex items-center gap-2">
            <span className={TEXT}>
              {shown === 1
                ? "1 face keeps its own colour over its body's."
                : `${shown} faces keep their own colour over their body's.`}
            </span>
            <button
              type="button"
              disabled={busy}
              data-testid="appearance-faces-reset"
              onClick={() =>
                faces.drop(
                  faces.entries.flatMap((entry, index) =>
                    entry.state === "shown" ? [index] : [],
                  ),
                )
              }
              className={`${LINK} ml-auto`}
            >
              Clear
            </button>
          </li>
        ) : null}
        {faces.hidden.map((note) => (
          <li key={note.text} className="flex items-center gap-2">
            <span className={TEXT} data-testid="appearance-face-hidden">
              {note.text}
            </span>
            <button
              type="button"
              disabled={busy}
              aria-label={`Remove: ${note.text}`}
              onClick={() => faces.drop(note.indices)}
              className={`${LINK} ml-auto`}
            >
              Remove
            </button>
          </li>
        ))}
        {faces.notice !== null ? (
          <li role="status" className={TEXT}>
            {faces.notice}
          </li>
        ) : null}
        {faces.failure !== null ? (
          <li role="alert" className="font-body text-xs text-flag">
            {faces.failure}
          </li>
        ) : null}
      </ul>
    </PanelSection>
  );
}
