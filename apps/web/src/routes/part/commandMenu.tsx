/**
 * What a right-click offers while a command is open (right-click.md, "While a
 * command is open"): finish it, cancel it, drop its picks. No Repeat, and the
 * same menu wherever the pointer is, because the click is about the command.
 *
 * Every row runs the same action as its button or key. Esc is printed only
 * when pressing it at that moment does what the row says.
 */
import {
  CheckIcon,
  CloseIcon,
  type ContextMenuItem,
  LineIcon,
  UndoIcon,
  VerbGlyph,
  ViewFitIcon,
} from "@loft/design";
import type { ReactNode } from "react";

import { DRAW_TOOLS, MODIFY_TOOLS } from "../../components/sketchTools";
import { useCommandActionStore } from "../../features/commandActions";
import { useEdgePickStore } from "../../features/edgePickStore";
import { useFacePickStore } from "../../features/facePickStore";
import { useMeasureStore } from "../../measure/store";
import { commandRow } from "../../shortcuts/commandRow";
import type { CommandEntry } from "../../shortcuts/commandSearch";
import { SKETCH_COMMANDS } from "../../shortcuts/commands";
import { KEY_MEASURE } from "../../shortcuts/registry";
import { canUndoLastPoint, undoLastPoint } from "../../sketch/placeExactly";
import { type SketchState, useSketchStore } from "../../sketch/store";
import { viewShortcut } from "../../viewport/viewCommands";
import { filled, type PartMenu } from "./viewportMenu";

const row = (
  key: string,
  label: string,
  icon: ReactNode,
  onSelect: () => void,
  shortcut?: string | false,
): ContextMenuItem => ({
  key,
  label,
  icon,
  onSelect,
  "data-testid": `ctx-command-${key}`,
  ...(shortcut === undefined || shortcut === false ? {} : { shortcut }),
});

const cancelRow = (
  onSelect: () => void,
  escCancels: boolean,
  label = "Cancel",
) => row("cancel", label, <CloseIcon />, onSelect, escCancels && "Esc");

const clearRow = (onSelect: () => void) =>
  row("clear-picks", "Clear picks", <CloseIcon />, onSelect);

const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** "Fillet, 3 edges". */
const headed = (label: string, picks: string | null): { label: string } => ({
  label: picks === null ? label : `${label}, ${picks}`,
});

function fitRow(commands: readonly CommandEntry[]): ContextMenuItem[] {
  const fit = commands.find((command) => command.id === "view-fit");
  return fit === undefined
    ? []
    : [
        commandRow(fit, {
          label: "Fit",
          icon: <ViewFitIcon />,
          testId: "ctx-view-fit",
        }),
      ];
}

/** A feature's editor is open. */
export function editorMenu({
  label,
  commands,
  cancel,
  escCancels,
}: {
  /** The command, as the band names it: "Fillet". */
  label: string;
  /** The view commands, which run with an editor open. */
  commands: readonly CommandEntry[];
  cancel: () => void;
  /** False while a pick inside the editor takes Escape first. */
  escCancels: boolean;
}): PartMenu {
  const { okReady, requestSubmit } = useCommandActionStore.getState();
  const edges = useEdgePickStore.getState();
  const faces = useFacePickStore.getState();
  const picks = [
    ...(edges.active && edges.picked.length > 0
      ? [{ words: counted(edges.picked.length, "edge"), ...edges }]
      : []),
    ...(faces.active && faces.picked.length > 0
      ? [{ words: counted(faces.picked.length, "face"), ...faces }]
      : []),
  ];
  const ok = row("ok", "OK", <CheckIcon />, requestSubmit, "Enter");
  return {
    heading: headed(
      label,
      picks.length === 0 ? null : picks.map(({ words }) => words).join(", "),
    ),
    sections: filled([
      {
        key: "command",
        items: [
          okReady
            ? ok
            : {
                ...ok,
                disabled: true,
                disabledReason: "Not everything it needs is filled in",
              },
          cancelRow(cancel, escCancels),
          ...(picks.length === 0
            ? []
            : [
                clearRow(() => picks.forEach(({ clearPicks }) => clearPicks())),
              ]),
        ],
      },
      { key: "view", items: fitRow(commands) },
    ]),
  };
}

/** The Measure tool is in hand. */
export function measureMenu(commands: readonly CommandEntry[]): PartMenu {
  const { picks, reset, deactivate } = useMeasureStore.getState();
  return {
    heading: {
      ...headed(
        "Measure",
        picks.length === 0 ? null : counted(picks.length, "pick"),
      ),
      icon: <VerbGlyph verb="measure" />,
    },
    sections: filled([
      {
        key: "command",
        items: [
          ...(picks.length === 0 ? [] : [clearRow(reset)]),
          row(
            "stop",
            "Stop measuring",
            <CloseIcon />,
            deactivate,
            KEY_MEASURE.toUpperCase(),
          ),
        ],
      },
      { key: "view", items: fitRow(commands) },
    ]),
  };
}

/** A new sketch is waiting for its plane. */
export function planePickMenu(
  cancel: () => void,
  escCancels: boolean,
): PartMenu {
  return {
    heading: { label: "Sketch", icon: <VerbGlyph verb="sketch" /> },
    sections: [{ key: "command", items: [cancelRow(cancel, escCancels)] }],
  };
}

const toolIcon = (tool: string): ReactNode =>
  [...DRAW_TOOLS, ...MODIFY_TOOLS].find((entry) => entry.tool === tool)?.icon;

/** What the open sketch command is called, or null when none is part-way. */
function openSketchCommand(state: SketchState): string | null {
  if (state.dimensionPick === "radius") return "Radius";
  if (state.dimensionPick !== null || state.dimensionPlace !== null) {
    return "Dimension";
  }
  const partWay =
    state.pending.length > 0 ||
    state.offsetDraft !== null ||
    (state.mirror !== null &&
      (state.mirror.phase === "axis" || state.mirror.targets.length > 0)) ||
    (state.corner !== null && state.corner.picks.length > 0);
  return partWay ? SKETCH_COMMANDS[`tool-${state.tool}`].label : null;
}

/**
 * A sketch command is part-way: a line is being drawn, Mirror has picks,
 * Dimension waits for one. Null when nothing is, and then a right-click is
 * about what is under the pointer.
 */
export function sketchCommandMenu(
  state: SketchState,
  fit: (() => void) | null,
): PartMenu | null {
  const label = openSketchCommand(state);
  if (label === null) return null;
  const { escape, setTool } = state;
  const { mirror, corner } = state;
  const picks = mirror?.targets.length ?? corner?.picks.length ?? 0;

  const items: ContextMenuItem[] = [];
  if (state.tool === "line" && state.pending.length > 0) {
    // Ends the command; Cancel only drops the open segment and leaves the
    // tool in hand, as Escape does.
    items.push(
      row("end-line", "End line", <CheckIcon />, () => setTool("select")),
      cancelRow(escape, true),
    );
    if (canUndoLastPoint()) {
      items.push(
        row("undo-point", "Undo last point", <UndoIcon />, undoLastPoint),
      );
    }
  } else if (picks > 0) {
    // Here Escape goes back a step and does not cancel, so it is not printed.
    if (mirror?.phase === "targets") {
      items.push(
        row(
          "mirror-axis",
          "Choose the mirror line",
          <LineIcon />,
          state.advanceMirror,
          "Enter",
        ),
      );
    }
    items.push(
      cancelRow(() => setTool("select"), false),
      clearRow(() => setTool(state.tool)),
    );
  } else {
    if (state.tool === "spline" && state.pending.length >= 2) {
      items.push(
        row(
          "finish-spline",
          "Finish spline",
          <CheckIcon />,
          state.finishPlacement,
          "Enter",
        ),
      );
    }
    items.push(cancelRow(escape, true));
  }
  return {
    heading: {
      ...headed(label, picks === 0 ? null : counted(picks, "pick")),
      icon: toolIcon(state.tool),
    },
    sections: filled([
      { key: "command", items },
      {
        key: "view",
        items:
          fit === null
            ? []
            : [
                {
                  key: "view-fit",
                  label: "Fit",
                  icon: <ViewFitIcon />,
                  shortcut: viewShortcut("fit"),
                  onSelect: fit,
                  "data-testid": "ctx-view-fit",
                },
              ],
      },
    ]),
  };
}

/** Puts down a tool that is in hand with nothing started. */
export function stopToolRow(state: SketchState): ContextMenuItem[] {
  if (state.tool === "select") return [];
  const { label } = SKETCH_COMMANDS[`tool-${state.tool}`];
  return [
    row(
      "stop-tool",
      `Stop ${label}`,
      <CloseIcon />,
      () => useSketchStore.getState().setTool("select"),
      "Esc",
    ),
  ];
}
