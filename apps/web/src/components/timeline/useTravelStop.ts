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

import type { FeatureResponse } from "../../api/parts";
import type { FeatureRowPlace } from "../../features/partBrowser";
import { nearestSlotIndex } from "../../features/rollback";
import { useReducedMotion } from "../../lib/useReducedMotion";

/** A drag this close to an end of the way scrolls it. */
const EDGE = 28;

export function useTravelStop({
  committed,
  rows,
  busy,
  held,
  way,
  onMove,
  onNotMoved,
}: {
  committed: number;
  rows: readonly FeatureRowPlace[];
  /** A write is in flight. */
  busy: boolean;
  /** The stop cannot be moved just now. */
  held: boolean;
  way: RefObject<HTMLElement | null>;
  onMove: (slot: number) => void;
  /** The feature the stop was dropped after is gone: tell the user. */
  onNotMoved: ((message: string) => void) | undefined;
}) {
  const count = rows.length;
  // The stop the USER is holding: a drag in progress, or a move whose write
  // hasn't landed yet. Mirrored in a ref so the pointer-up handler can read it
  // without a side effect inside a state updater. It is the FEATURE the stop is
  // after, not a place: the part can be read again in mid-drag, and every place
  // may move.
  const [pending, setPendingState] = useState<FeatureResponse | null>(null);
  const pendingRef = useRef<FeatureResponse | null>(null);
  const setPending = useCallback((value: FeatureResponse | null) => {
    pendingRef.current = value;
    setPendingState(value);
  }, []);
  const slotAfter = useCallback(
    (id: string) => rows.findIndex((row) => row.feature.id === id),
    [rows],
  );
  const [dragging, setDragging] = useState(false);
  const stopRef = useRef<HTMLButtonElement | null>(null);
  const slotRefs = useRef<(HTMLDivElement | null)[]>([]);
  const refocus = useRef(false);
  const wasBusy = useRef(busy);
  const reducedMotion = useReducedMotion();
  const pendingAt = pending === null ? -1 : slotAfter(pending.id);
  const slot = pendingAt === -1 ? committed : pendingAt;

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
      setPending(rows[target]?.feature ?? null);
      onMove(target);
    },
    [held, count, rows, committed, onMove, setPending],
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
      const after = rows[next];
      if (after !== undefined) setPending(after.feature);
    };
    const end = () => {
      setDragging(false);
      const landed = pendingRef.current;
      const at = landed === null ? -1 : slotAfter(landed.id);
      if (at !== -1 && at !== committed) {
        onMove(at);
        return;
      }
      setPending(null);
      if (landed !== null && at === -1)
        onNotMoved?.(
          `The stop was not moved. ${landed.name}, where you dropped it, is no longer there.`,
        );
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
  }, [
    dragging,
    committed,
    count,
    rows,
    slotAfter,
    way,
    onMove,
    onNotMoved,
    setPending,
  ]);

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
