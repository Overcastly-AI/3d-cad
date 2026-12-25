/**
 * Which part command ran last. Read off what the workspace OPENED rather than
 * off a button, so the toolbar, a shortcut, the search and a right-click are
 * all heard, and a new way to start a command cannot be forgotten.
 */
import { useEffect } from "react";

import type { PartCommandId } from "../../shortcuts/commands";
import { useLastCommandStore } from "../../shortcuts/lastCommand";
import type { SketchMode } from "../../sketch/store";
import type { OpenEditor } from "./openEditor";

/** Each editor's command. A plugin's is its own id (`partCommands`). */
const EDITOR_COMMAND: Record<
  Exclude<OpenEditor["kind"], "custom">,
  PartCommandId
> = {
  extrude: "extrude",
  revolve: "revolve",
  sweep: "sweep",
  pipe: "pipe",
  rib: "rib",
  sketch3d: "sketch-3d",
  loft: "loft",
  pattern: "pattern",
  fillet: "fillet",
  chamfer: "chamfer",
  shell: "shell",
  draft: "draft",
  hole: "hole",
  mirror: "mirror",
  datum: "plane",
  baseFlange: "base-flange",
  edgeFlange: "edge-flange",
  hem: "hem",
  cornerRelief: "corner-relief",
  combine: "combine",
};

/** The command an open editor is, or null when it edits an existing feature. */
export function editorCommand(editor: OpenEditor | null): string | null {
  if (editor === null || editor.mode !== "create") return null;
  if (editor.kind === "custom") return `plugin-${editor.pluginId}`;
  return EDITOR_COMMAND[editor.kind];
}

export function useNoteLastPartCommand({
  mode,
  editor,
  measuring,
  sectioning,
}: {
  mode: SketchMode;
  editor: OpenEditor | null;
  measuring: boolean;
  sectioning: boolean;
}): void {
  const note = useLastCommandStore((state) => state.note);
  const opened = editorCommand(editor);
  useEffect(() => {
    if (opened !== null) note("part", opened);
  }, [opened, note]);
  // Picking a plane is a NEW sketch; re-opening one goes straight to drawing.
  useEffect(() => {
    if (mode === "plane") note("part", "sketch");
  }, [mode, note]);
  useEffect(() => {
    if (measuring) note("part", "measure");
  }, [measuring, note]);
  useEffect(() => {
    if (sectioning) note("part", "section");
  }, [sectioning, note]);
}
