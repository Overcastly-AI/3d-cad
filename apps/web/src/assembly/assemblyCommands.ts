/**
 * ONE COMMAND AT A TIME in the assembly workspace, as in part modelling
 * (ASM-TWO-COMMANDS): Joint and the mates, Add part, Move, Pattern, Mirror and
 * Insert fastener share the viewport and the dialog's seat.
 *
 * Starting one, from the band, a key, the tree or a double-click, cancels
 * whichever was open. Enter is OK and Esc backs out of the open one wherever
 * focus was left by the mouse: on the canvas after a pick, on an option just
 * clicked, on the band's own button. A control reached with the KEYBOARD keeps
 * its Enter, and a text field outside the dialog keeps its keys.
 */
import { useLayoutEffect, useRef } from "react";

import { isTickBox, usePointerFocus, useValueTyping } from "../lib/commandKeys";
import { isTypingTarget } from "../lib/isTypingTarget";
import { isPlainEnter, useGlobalKeys } from "../lib/modalGate";

export interface AssemblyCommand {
  name: string;
  open: boolean;
  /** Drop it, keeping nothing. */
  cancel: () => void;
  /** One Esc: a pick in progress first, else the command. Default `cancel`. */
  back?: () => void;
  /** OK. Absent when the command has none (Add part, a one-click mate). */
  ok?: () => void;
}

/** The commands to cancel so that at most one stays: the newest. */
export function supersededCommands(
  commands: readonly AssemblyCommand[],
  wasOpen: ReadonlySet<string>,
): AssemblyCommand[] {
  const open = commands.filter((c) => c.open);
  if (open.length < 2) return [];
  const newest = open.find((c) => !wasOpen.has(c.name)) ?? open[0];
  return open.filter((c) => c !== newest);
}

/** Keep one command open and give it Enter and Esc. Returns the open one. */
export function useOneCommand(
  commands: readonly AssemblyCommand[],
): AssemblyCommand | null {
  const wasOpen = useRef<ReadonlySet<string>>(new Set());
  useLayoutEffect(() => {
    const superseded = supersededCommands(commands, wasOpen.current);
    wasOpen.current = new Set(
      commands.filter((c) => c.open).map((c) => c.name),
    );
    for (const command of superseded) command.cancel();
  });

  const current = commands.find((c) => c.open) ?? null;
  const pointerFocus = usePointerFocus(current?.name ?? null);
  useValueTyping(current !== null);
  useGlobalKeys(
    "the open assembly command",
    current === null
      ? null
      : (event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            (current.back ?? current.cancel)();
            return;
          }
          if (!isPlainEnter(event) || event.repeat) return;
          if (
            isTypingTarget(event.target) &&
            (event.target as Element).closest("[data-editor-card]") === null
          ) {
            return;
          }
          if (current.ok === undefined) return;
          event.preventDefault();
          current.ok();
        },
    {
      whileTyping: true,
      claims: (control) =>
        current?.ok !== undefined &&
        (isTickBox(control) || control === pointerFocus()),
    },
  );
  return current;
}
