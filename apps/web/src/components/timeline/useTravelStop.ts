/**
 * The stop's position and how it moves: dragged, by key, or by pressing a gap.
 * A position is the index of the last mark that is built, -1 before the first.
 */
import {
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { nearestSlotIndex } from "../../features/rollback";
import { useReducedMotion } from "../../lib/useReducedMotion";

/** A drag this close to an end of the way scrolls it. */
const EDGE = 28;

export function useTravelStop({
  committed,
  count,
  busy,
  held,
  way,
  onMove,
}: {
  committed: number;
  count: number;
  /** A write is in flight. */
  busy: boolean;
  /** The stop cannot be moved just now. */
  held: boolean;
  way: RefObject<HTMLElement | null>;
  onMove: (slot: number) => void;
}) {
  // The stop the USER is holding: a drag in progress, or a move whose write
  // hasn't landed yet. Mirrored in a ref so the pointer-up handler can read it
  // without a side effect inside a state updater.
  const [pending, setPendingState] = useState<number | null>(null);
  const pendingRef = useRef<number | null>(null);
  const setPending = useCallback((value: number | null) => {
    pendingRef.current = value;
    setPendingState(value);
  }, []);
  const [dragging, setDragging] = useState(false);
  const stopRef = useRef<HTMLButtonElement | null>(null);
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const refocus = useRef(false);
  const wasBusy = useRef(busy);
  const reducedMotion = useReducedMotion();
  const slot = pending ?? committed;

  // Release the held position when the write SETTLES, not when the server
  // agrees: a refused move must snap back to the truth.
  useEffect(() => {
    if (wasBusy.current && !busy) setPending(null);
    wasBusy.current = busy;
  }, [busy, setPending]);

  // Moving the stop remounts it in another gap; give it the keyboard back.
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    stopRef.current?.focus();
  }, [slot]);

  // A long build scrolls: keep the stop in reach, and start at the end, where
  // the work happens.
  useEffect(() => {
    stopRef.current?.scrollIntoView?.({
      block: "nearest",
      inline: "center",
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [committed, reducedMotion]);

  const travel = useCallback(
    (next: number) => {
      if (held || count === 0) return;
      const target = Math.min(Math.max(next, 0), count - 1);
      if (target === committed) {
        setPending(null);
        return;
      }
      setPending(target);
      onMove(target);
    },
    [held, count, committed, onMove, setPending],
  );

  // On the WINDOW, because moving the stop remounts it, and a captured node
  // that unmounts drops the rest of the drag.
  useEffect(() => {
    if (!dragging) return;
    const move = (event: PointerEvent) => {
      const box = way.current?.getBoundingClientRect();
      if (box !== undefined && way.current !== null) {
        if (event.clientX < box.left + EDGE) way.current.scrollLeft -= EDGE;
        if (event.clientX > box.right - EDGE) way.current.scrollLeft += EDGE;
      }
      // Measured on every move: the way may have scrolled. A gap that was never
      // laid out is NaN, which is never the nearest.
      const next = nearestSlotIndex(
        Array.from({ length: count }, (_, index) => {
          const rect = slotRefs.current[index]?.getBoundingClientRect();
          return rect === undefined ? Number.NaN : rect.left + rect.width / 2;
        }),
        event.clientX,
      );
      if (next >= 0) setPending(next);
    };
    const end = () => {
      setDragging(false);
      const landed = pendingRef.current;
      if (landed !== null && landed !== committed) onMove(landed);
      else setPending(null);
    };
    const drop = () => {
      setDragging(false);
      setPending(null);
    };
    // Escape puts it back, and nothing is written.
    const abort = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      drop();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", drop);
    window.addEventListener("keydown", abort);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", drop);
      window.removeEventListener("keydown", abort);
    };
  }, [dragging, committed, count, way, onMove, setPending]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const to = {
      ArrowLeft: slot - 1,
      ArrowRight: slot + 1,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (to !== undefined && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      refocus.current = true;
      travel(to);
      return;
    }
    // A slider does not activate; Space must not scroll the page either.
    if (event.key === " ") event.preventDefault();
  };

  return {
    slot,
    dragging,
    travel,
    slotRef: (index: number) => (element: HTMLDivElement | null) => {
      slotRefs.current[index] = element;
    },
    stop: {
      ref: stopRef,
      onKeyDown,
      onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => {
        if (!held && event.button === 0) setDragging(true);
      },
    },
  };
}
