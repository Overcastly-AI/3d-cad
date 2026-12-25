/** The `/` search while a sketch is being drawn (`sketch/sketchCommands`). */
import { useMemo } from "react";

import { lastFirst, useLastCommandStore } from "../shortcuts/lastCommand";
import { sketchCommands } from "../sketch/sketchCommands";
import { useSketchStore } from "../sketch/store";
import { CommandSearchHost } from "./CommandSearch";

export function SketchCommandSearch({ onFinish }: { onFinish: () => void }) {
  const drawing = useSketchStore((s) => s.mode === "draw");
  const hasSelection = useSketchStore((s) => s.selection.length > 0);
  const canUndo = useSketchStore((s) => s.past.length > 0);
  const canRedo = useSketchStore((s) => s.future.length > 0);
  const commands = useMemo(
    () =>
      drawing
        ? sketchCommands({ hasSelection, canUndo, canRedo, finish: onFinish })
        : null,
    [drawing, hasSelection, canUndo, canRedo, onFinish],
  );
  const last = useLastCommandStore((s) => s.sketch);
  return (
    <CommandSearchHost
      commands={commands === null ? null : lastFirst(commands, last)}
    />
  );
}
