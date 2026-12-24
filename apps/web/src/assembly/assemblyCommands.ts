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
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";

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

/**
 * The control the MOUSE left focus on. Its Enter is the command's: the user
 * clicked it, and has not walked to it with Tab to press it.
 */
function usePointerFocus(command: string | null): () => Element | null {
  const held = useRef<Element | null>(null);
  useEffect(() => {
    // What had focus when the command opened is what opened it.
    held.current = command === null ? null : document.activeElement;
    if (command === null) return;
    let pressed: EventTarget | null = null;
    const onPress = (event: Event) => {
      pressed = event.target;
    };
    const onFocus = (event: FocusEvent) => {
      const focused = event.target instanceof Element ? event.target : null;
      held.current =
        pressed instanceof Node && focused?.contains(pressed) ? focused : null;
      pressed = null;
    };
    const onClick = (event: MouseEvent) => {
      // A press on the control that already had focus moves no focus.
      const focused = document.activeElement;
      if (
        event.detail > 0 &&
        event.target instanceof Node &&
        focused?.contains(event.target) &&
        focused !== document.body
      ) {
        held.current = focused;
      }
    };
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("focusin", onFocus, true);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("focusin", onFocus, true);
      window.removeEventListener("click", onClick, true);
    };
  }, [command]);
  return useCallback(() => held.current, []);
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
        // Enter does nothing natively on a tick box; Space ticks it.
        (control.matches('input[type="checkbox"], input[type="radio"]') ||
          control === pointerFocus()),
    },
  );
  return current;
}
