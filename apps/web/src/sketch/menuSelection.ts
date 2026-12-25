/**
 * Rule 2 of right-click.md: the thing under a right-click is highlighted, and
 * is what the rows act on, only while the menu is open. This lends it to the
 * store's selection and gives the old one back.
 */
import type { SketchSubject } from "./menuSubject";
import { useSketchStore } from "./store";

/** Point the selection at `subject`; returns the way back. */
export function lendSelection(subject: SketchSubject): () => void {
  const { selection, selectedConstraint } = useSketchStore.getState();
  useSketchStore.setState(
    subject.kind === "picks"
      ? { selection: subject.picks, selectedConstraint: null }
      : {
          selection: [],
          selectedConstraint:
            subject.kind === "constraint" ? subject.index : null,
        },
  );
  return () => useSketchStore.setState({ selection, selectedConstraint });
}
