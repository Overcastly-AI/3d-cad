/**
 * WHERE A TYPED VALUE GOES, AND WHAT ENTER DOES, while a command is open.
 *
 * One rule for the whole app (benchmark 2026-12b, gaps 10 and 13):
 *
 *  · **A digit is always a value.** No bare digit is a shortcut anywhere, so a
 *    view key can never change a number and a number can never turn the view.
 *    Views are on Shift+digit, Onshape's chord; SolidWorks uses Ctrl+digit,
 *    which a browser keeps for its tabs, and Fusion has no digit shortcuts.
 *  · **A focused field keeps every key that can be part of a value.** The view
 *    chords still work from a number field, because on most keyboards they type
 *    a character no value contains (`viewChordOf` in `viewport/viewCommands`).
 *  · **A digit typed with no field focused goes to the open command's field**
 *    ({@link useValueTyping}), as in Fusion: pick an edge, type the radius.
 *  · **Enter is the dialog's OK** wherever the MOUSE left focus: on the canvas,
 *    on an option, on a pick row ({@link usePointerFocus}). A button reached
 *    with the keyboard keeps its own Enter.
 */
import { useCallback, useEffect, useRef } from "react";

import { isTypingTarget } from "./isTypingTarget";
import { isPlainEnter, useGlobalKeys } from "./modalGate";

/** Number cells in the design system carry this (`NumberField`, `DimensionTagCell`). */
const VALUE_FIELD = "[data-value-field]";

/** A command's own surface: the editor cards, and strips that are not cards. */
const COMMAND_SURFACE = "[data-editor-card], [data-command-surface]";

/** Is `target` a cell that holds a number or a formula? */
export function isValueField(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.matches(VALUE_FIELD);
}

/** Can this key be a character of a number, a length or a formula? */
export function isValueCharacter(key: string): boolean {
  return key.length === 1 && /[\p{L}\p{N}\s_+\-*/^().,'"=°]/u.test(key);
}

/** The keys that start a value: never a letter, which may be a shortcut. */
const STARTS_A_VALUE = /^[0-9.-]$/;

function usable(node: Element | null): node is HTMLInputElement {
  return (
    node instanceof HTMLInputElement &&
    node.isConnected &&
    !node.disabled &&
    !node.readOnly
  );
}

/** The open command's field a typed number belongs to: `last`, else its first. */
export function openCommandField(
  last: Element | null = null,
): HTMLInputElement | null {
  if (usable(last) && last.closest(COMMAND_SURFACE) !== null) return last;
  for (const surface of document.querySelectorAll(COMMAND_SURFACE)) {
    const fields = [...surface.querySelectorAll(VALUE_FIELD)].filter(usable);
    const primary = fields.find((f) => f.dataset["valueField"] === "primary");
    const field = primary ?? fields[0];
    if (field !== undefined) return field;
  }
  return null;
}

/**
 * Send a number typed with no field focused to the open command's field. The
 * field is focused during `keydown`, so the browser types this same character
 * into it, over the selected old value.
 */
export function useValueTyping(active: boolean): void {
  const last = useRef<Element | null>(null);
  useEffect(() => {
    last.current = null;
    if (!active) return;
    if (isValueField(document.activeElement)) {
      last.current = document.activeElement;
    }
    const onFocus = (event: FocusEvent) => {
      if (isValueField(event.target)) last.current = event.target as Element;
    };
    window.addEventListener("focusin", onFocus, true);
    return () => window.removeEventListener("focusin", onFocus, true);
  }, [active]);
  useGlobalKeys(
    "a value typed into the open command",
    active
      ? (event) => {
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          if (!STARTS_A_VALUE.test(event.key)) return;
          const field = openCommandField(last.current);
          if (field === null) return;
          field.focus();
          field.select();
        }
      : null,
  );
}

/**
 * The control the MOUSE left focus on. Its Enter is the command's: the user
 * clicked it, and has not walked to it with Tab to press it.
 */
export function usePointerFocus(command: string | null): () => Element | null {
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

/** Enter does nothing natively on a tick box; Space ticks it. */
export function isTickBox(control: Element): boolean {
  return control.matches('input[type="checkbox"], input[type="radio"]');
}

/**
 * Enter is `ok` while `command` is open, from anywhere the mouse left focus and
 * from the command's own fields; a field outside it keeps its Enter.
 * `ok` decides whether the command can commit; an Enter it cannot use is still
 * claimed, so it never reaches a workspace shortcut behind the dialog. A HELD
 * Enter commits once: its repeats are swallowed here, before any handler.
 */
export function useCommandEnter(command: string | null, ok: () => void): void {
  const pointerFocus = usePointerFocus(command);
  useGlobalKeys(
    "a held Enter",
    command === null
      ? null
      : (event) => {
          if (event.key !== "Enter" || !event.repeat) return;
          event.preventDefault();
          event.stopImmediatePropagation();
        },
    { capture: true, whileTyping: true, claims: () => true },
  );
  useGlobalKeys(
    "the open command's Enter",
    command === null
      ? null
      : (event) => {
          if (!isPlainEnter(event)) return;
          if (
            isTypingTarget(event.target) &&
            (event.target as Element).closest(COMMAND_SURFACE) === null
          ) {
            return;
          }
          event.preventDefault();
          ok();
        },
    {
      whileTyping: true,
      claims: (control) => isTickBox(control) || control === pointerFocus(),
    },
  );
}
