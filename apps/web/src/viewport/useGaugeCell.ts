/**
 * The open cell on a gauge's tag: which one, its text, and the panel field it
 * types into (`features/gaugeFields`). Nothing here reads or limits a value;
 * the panel does.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

import {
  gaugeField,
  setGaugeTyping,
  useGaugeFieldStore,
} from "../features/gaugeFields";
import { armCancelKey } from "../lib/modalGate";
import type { GaugeCell } from "./gaugeText";

interface TypingState {
  /** 0 = the primary cell, 1 = the companion. */
  cell: 0 | 1;
  text: string;
  /** The field's text when the cell opened, formula and all: for Escape. */
  from: string;
}

export function useGaugeCell(
  gaugeId: string,
  cells: readonly GaugeCell[],
  gripRef: RefObject<HTMLDivElement | null>,
) {
  const [typing, setTyping] = useState<TypingState | null>(null);
  /**
   * The same thing, readable SYNCHRONOUSLY.
   *
   * Two digits pressed in quick succession arrive as two separate events before
   * React has committed the first one's state, so a window listener gated on
   * `typing` fires TWICE and the second `openCell` replaces the first
   * character: MEASURED as `18` typed and `8` in the cell — the newest half of
   * the input winning and the oldest silently discarded. Exactly the lost
   * update the ask-queue exists for, one layer up, and it fails the same way:
   * intermittently, and only when somebody types at a normal speed.
   */
  const typingRef = useRef<TypingState | null>(null);
  const cellRefs = useRef<(HTMLInputElement | null)[]>([]);
  /**
   * FOCUS THE CELL FROM ITS OWN REF CALLBACK, NOT FROM AN EFFECT HERE.
   *
   * MEASURED, and it is a trap worth knowing for anything imperative inside a
   * drei `Html`: **`Html` renders its children into a SEPARATE React root**
   * (`ReactDOM.createRoot(el)` in `@react-three/drei/web/Html.js`), so that
   * root's commit is not ordered against this component's effects. A
   * `useEffect` here that reads `cellRefs.current[cell]` therefore runs BEFORE
   * the input exists and reads `undefined` — which it did: the cell opened with
   * the right value, in the right place, and never took the caret, so the
   * second digit went to whatever had focus before. Nothing throws and the DOM
   * looks perfect.
   *
   * The ref callback runs in the CHILD root's own commit, which is by
   * definition the moment the node exists. The pending flag makes it fire once
   * per OPEN rather than on every re-render — a bare `node?.focus()` in a ref
   * would reset the caret to the end on every keystroke, which is the same
   * class of defect one layer down.
   */
  const focusPending = useRef(false);
  const disarm = useRef<(() => void) | null>(null);
  const revert = useRef<() => boolean>(() => false);

  const fieldOf = useCallback(
    (cell: 0 | 1) => gaugeField(cells[cell]?.field ?? ""),
    [cells],
  );
  const setOpen = useCallback(
    (next: TypingState | null) => {
      typingRef.current = next;
      setTyping(next);
      setGaugeTyping(gaugeId, next !== null);
      // Escape is the cell's from this key on, not from the next render, which
      // can come after the Escape and let it close the whole command.
      if (next === null) {
        disarm.current?.();
        disarm.current = null;
      } else {
        disarm.current ??= armCancelKey("drag", () => revert.current(), {
          whileTyping: true,
        });
      }
    },
    [gaugeId],
  );
  useEffect(
    () => () => {
      disarm.current?.();
      disarm.current = null;
      setGaugeTyping(gaugeId, false);
    },
    [gaugeId],
  );

  /**
   * Open a cell on the field's own text. The NUMBER DOES NOT MOVE ON SCREEN:
   * `DimensionTagCell` renders readout and input at the same place in the same
   * face, so this reads as "the readout became typeable" rather than as a field
   * appearing, and that is the whole point of reusing the cell.
   */
  const openCell = useCallback(
    (cell: 0 | 1) => {
      if (typingRef.current?.cell === cell) {
        cellRefs.current[cell]?.focus();
        return true;
      }
      const field = fieldOf(cell);
      if (field === undefined) return false;
      focusPending.current = true;
      setOpen({ cell, text: field.text, from: field.text });
      return true;
    },
    [fieldOf, setOpen],
  );

  const closeCell = useCallback(
    (focusGrip: boolean) => {
      setOpen(null);
      if (focusGrip) gripRef.current?.focus();
    },
    [gripRef, setOpen],
  );

  const typeInCell = useCallback(
    (text: string, cell: 0 | 1) => {
      setOpen({ cell, text, from: typingRef.current?.from ?? text });
      fieldOf(cell)?.write(text);
    },
    [fieldOf, setOpen],
  );

  /** Close the cell and put the field back as it was, a formula too. */
  const revertCell = useCallback(() => {
    const open = typingRef.current;
    if (open === null) return false;
    if (open.text !== open.from) fieldOf(open.cell)?.write(open.from);
    closeCell(true);
    return true;
  }, [closeCell, fieldOf]);
  useLayoutEffect(() => {
    revert.current = revertCell;
  });

  /** Whether the open cell holds no value: the panel refuses it, or nothing. */
  const refused = useCallback(() => {
    const open = typingRef.current;
    if (open === null) return false;
    const field = fieldOf(open.cell);
    return (
      field !== undefined && (field.error !== null || field.text.trim() === "")
    );
  }, [fieldOf]);

  /** Each commit of cell *i*: its text, and the keyboard if it was just opened. */
  const attachCell = useCallback((node: HTMLInputElement | null, i: 0 | 1) => {
    cellRefs.current[i] = node;
    const want = typingRef.current;
    // Tab opens the other cell before this one is gone. A commit of this one
    // meanwhile used to take the keyboard meant for that, and both closed.
    if (node === null || want?.cell !== i) return;
    const caretToEnd = () =>
      node.setSelectionRange(node.value.length, node.value.length);
    if (node.value !== want.text) {
      node.value = want.text;
      caretToEnd();
    }
    if (!focusPending.current) return;
    focusPending.current = false;
    node.focus();
    // Caret AFTER what was typed, so the character that opened the cell is the
    // first one in it rather than the one you overtype.
    caretToEnd();
  }, []);
  /** The keyboard left cell *i*: close it, unless the other one is open now. */
  const leaveCell = useCallback(
    (i: 0 | 1) => {
      if (typingRef.current?.cell === i && !refused()) closeCell(false);
    },
    [closeCell, refused],
  );

  const typedField = useGaugeFieldStore((state) =>
    typing === null ? undefined : state.fields[cells[typing.cell]?.field ?? ""],
  );
  // A refused cell stays, marked, when the keyboard leaves it (for OK, say),
  // until the panel's field is put right.
  useEffect(() => {
    const open = typingRef.current;
    if (open === null || focusPending.current) return;
    if (cellRefs.current[open.cell] === document.activeElement) return;
    if (refused() && typedField?.text.trim() === open.text.trim()) return;
    closeCell(false);
  }, [closeCell, refused, typedField]);

  return {
    typing,
    typingRef,
    typedField,
    focusPending,
    attachCell,
    leaveCell,
    openCell,
    closeCell,
    typeInCell,
    revertCell,
    refused,
  };
}
