/**
 * Moving a feature in the build order (`PUT …/features/order`): drag its row,
 * Alt+Up / Alt+Down, or Move up / Move down in its menu. The timeline does the
 * same sideways: drag a mark, Alt+Left / Alt+Right, or its menu. A feature takes the
 * sketches under it along.
 *
 * Nothing in the list moves until the server accepts, so Escape restores the
 * order by construction. A refused place keeps its reason where the drop was
 * aimed until the user does something else.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

import type { FeatureResponse } from "../../api/parts";
import {
  featureRows,
  movableRows,
  movedRowOrder,
  type FeatureRowPlace,
} from "../../features/partBrowser";
import { useCancelKey, useGlobalKeys } from "../../lib/modalGate";
import {
  KEY_REORDER_EARLIER,
  KEY_REORDER_LATER,
  KEY_TIMELINE_EARLIER,
  KEY_TIMELINE_LATER,
} from "../../shortcuts/registry";
import { firstOrderConflict, type OrderConflict } from "../featureOrder";

/** The pair a `reference_not_earlier` refusal named, as ids. */
export interface FeatureOrderRefusal {
  readonly featureId: string;
  readonly referencesFeatureId: string;
}

export interface RefusedPlace {
  /** The feature that was moved, and the one it was dropped on. */
  readonly featureId: string;
  readonly targetId: string;
  readonly after: boolean;
  readonly conflict: OrderConflict;
  /** The nearest place the tree would take, or null when there is none. */
  readonly repair: { readonly to: number; readonly label: string } | null;
}

/** Movement (px) that turns a press into a drag. */
const DRAG_THRESHOLD = 4;

interface Drag {
  readonly featureId: string;
  readonly from: number;
  readonly to: number;
}

export function useRowReorder({
  features,
  rows,
  lastBuilt,
  treeVersion,
  selectedFeatureId,
  renaming,
  onReorder,
  rowElement,
  onMoved,
  axis = "y",
}: {
  features: readonly FeatureResponse[];
  rows: readonly FeatureRowPlace[];
  lastBuilt: number;
  treeVersion: number | null;
  selectedFeatureId: string | null;
  renaming: boolean;
  onReorder:
    ((order: string[]) => Promise<FeatureOrderRefusal | null>) | undefined;
  rowElement: (featureId: string) => HTMLElement | null;
  /** The tree took the move: keep the keyboard on the row that moved. */
  onMoved: (featureId: string) => void;
  /** Which way the build order runs: down the browser, along the timeline. */
  axis?: "x" | "y";
}) {
  const seats = useMemo(() => movableRows(rows), [rows]);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [refused, setRefused] = useState<RefusedPlace | null>(null);
  const [busy, setBusy] = useState(false);
  /** A press that has not moved far enough to be a drag. */
  const press = useRef<{ from: number; at: number } | null>(null);
  /** The click that ends a drag is not a selection. */
  const dragged = useRef(false);
  const enabled = onReorder !== undefined && seats.length > 1;

  // A refusal is about one place in one tree.
  useEffect(() => {
    setRefused(null);
  }, [selectedFeatureId, treeVersion]);

  const conflictAt = useCallback(
    (from: number, to: number) =>
      from === to
        ? null
        : firstOrderConflict(movedRowOrder(features, seats, from, to)),
    [features, seats],
  );

  const attempt = useCallback(
    (from: number, to: number) => {
      const moved = seats[from];
      const target = seats[to];
      if (onReorder === undefined || busy) return;
      if (moved === undefined || target === undefined || from === to) return;
      const refuse = (
        conflict: OrderConflict,
        repair: RefusedPlace["repair"],
      ) =>
        setRefused({
          featureId: moved.feature.id,
          targetId: target.feature.id,
          after: to > from,
          conflict,
          repair,
        });
      const next = movedRowOrder(features, seats, from, to);
      const conflict = firstOrderConflict(next);
      if (conflict !== null) {
        // Walk back towards where it started for a place the tree would take.
        const step = to > from ? -1 : 1;
        let legal = to;
        while (legal !== from && conflictAt(from, legal) !== null) {
          legal += step;
        }
        refuse(
          conflict,
          legal === from
            ? null
            : {
                to: legal,
                label: repairText(
                  movedRowOrder(features, seats, from, legal),
                  lastBuilt,
                  moved.feature,
                ),
              },
        );
        return;
      }
      setRefused(null);
      setBusy(true);
      void onReorder(next.map((feature) => feature.id))
        .then((refusal) => {
          if (refusal === null) {
            onMoved(moved.feature.id);
            return;
          }
          // The server knows an edge this list did not (another client changed
          // the tree). It says the same sentence.
          const nameOf = (id: string, fallback: string) =>
            features.find((f) => f.id === id)?.name ?? fallback;
          refuse(
            {
              dependentId: refusal.featureId,
              dependentName: nameOf(refusal.featureId, "This feature"),
              referenceId: refusal.referencesFeatureId,
              referenceName: nameOf(
                refusal.referencesFeatureId,
                "the feature it is built on",
              ),
            },
            null,
          );
        })
        .finally(() => setBusy(false));
    },
    [seats, onReorder, busy, features, conflictAt, lastBuilt, onMoved],
  );

  const seatOf = useCallback(
    (featureId: string) =>
      seats.findIndex((row) => row.feature.id === featureId),
    [seats],
  );

  /** One place up or down. A sketch under a feature moves with it, so not. */
  const nudge = useCallback(
    (featureId: string, delta: -1 | 1) => {
      const from = seatOf(featureId);
      if (from !== -1) attempt(from, from + delta);
    },
    [seatOf, attempt],
  );

  // The chord works while an editor has the keyboard (selecting a feature and
  // typing in its form is when an order is noticed), but not in a list box,
  // where Alt+Down opens the list, and not while a row is being renamed.
  useGlobalKeys(
    "move the selected feature in the build order",
    axis === "y" && enabled && selectedFeatureId !== null && !renaming
      ? (event) => {
          const delta = moveDelta(event);
          if (delta === null) return;
          const target = event.target;
          if (
            target instanceof HTMLElement &&
            (target.tagName === "SELECT" || target.isContentEditable)
          ) {
            return;
          }
          event.preventDefault();
          nudge(selectedFeatureId, delta);
        }
      : null,
    { whileTyping: true },
  );

  useCancelKey(
    "drag",
    drag === null
      ? null
      : () => {
          press.current = null;
          setDrag(null);
          setRefused(null);
        },
    { whileTyping: true },
  );

  const along = (event: ReactPointerEvent) =>
    axis === "y" ? event.clientY : event.clientX;

  /** The row under the pointer, or the nearest one. */
  const seatAt = (at: number, fallback: number): number => {
    let best = fallback;
    let bestDistance = Number.POSITIVE_INFINITY;
    seats.forEach((row, index) => {
      const box = rowElement(row.feature.id)?.getBoundingClientRect();
      if (box === undefined || box.height === 0) return;
      const [near, far] =
        axis === "y" ? [box.top, box.bottom] : [box.left, box.right];
      const distance = Math.max(near - at, at - far, 0);
      if (distance < bestDistance) {
        best = index;
        bestDistance = distance;
      }
    });
    return best;
  };

  const start = (featureId: string, event: ReactPointerEvent<HTMLElement>) => {
    dragged.current = false;
    // A finger scrolls the list; the menu moves the row on a tablet.
    if (!enabled || event.button !== 0 || event.pointerType === "touch") return;
    // A mark of the timeline is itself a button; a row only has some on it.
    if (
      axis === "y" &&
      (event.target as Element).closest("button, input") !== null
    )
      return;
    const from = seatOf(featureId);
    if (from === -1) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    press.current = { from, at: along(event) };
  };
  const move = (event: ReactPointerEvent<HTMLElement>) => {
    if (press.current === null) return;
    const { from, at } = press.current;
    if (drag === null && Math.abs(along(event) - at) < DRAG_THRESHOLD) return;
    dragged.current = true;
    const to = seatAt(along(event), from);
    const featureId = seats[from]?.feature.id;
    if (featureId !== undefined && drag?.to !== to) {
      setRefused(null);
      setDrag({ featureId, from, to });
    }
  };
  const end = () => {
    press.current = null;
    if (drag === null) return;
    setDrag(null);
    attempt(drag.from, drag.to);
  };
  const cancel = () => {
    press.current = null;
    setDrag(null);
  };

  const dropping =
    drag === null || drag.from === drag.to
      ? null
      : {
          targetId: seats[drag.to]?.feature.id ?? "",
          after: drag.to > drag.from,
          conflict: conflictAt(drag.from, drag.to),
        };

  return {
    enabled,
    draggingId: drag?.featureId ?? null,
    dropping,
    refused,
    dismissRefusal: () => setRefused(null),
    repair: () => {
      const place = refused;
      setRefused(null);
      if (place?.repair != null) {
        attempt(seatOf(place.featureId), place.repair.to);
      }
    },
    nudge,
    /** Can this feature go one place that way? */
    canNudge: (featureId: string, delta: -1 | 1) => {
      const from = seatOf(featureId);
      return enabled && from !== -1 && seats[from + delta] !== undefined;
    },
    start,
    move,
    end,
    cancel,
    /** True once for the click that ended a drag. */
    tookClick: () => {
      const took = dragged.current;
      dragged.current = false;
      return took;
    },
  };
}

/** Alt+Up / Alt+Down as a step (Left / Right along the timeline), or null. */
export function moveDelta(
  event: {
    key: string;
    altKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
  },
  axis: "x" | "y" = "y",
): -1 | 1 | null {
  if (!event.altKey || event.ctrlKey || event.metaKey) return null;
  const [earlier, later] =
    axis === "y"
      ? [KEY_REORDER_EARLIER, KEY_REORDER_LATER]
      : [KEY_TIMELINE_EARLIER, KEY_TIMELINE_LATER];
  if (event.key === earlier) return -1;
  return event.key === later ? 1 : null;
}

/** "Move Hole1 after Extrude1": named by the row it would land under. */
function repairText(
  order: readonly FeatureResponse[],
  lastBuilt: number,
  moved: FeatureResponse,
): string {
  const after = movableRows(featureRows(order, lastBuilt));
  const at = after.findIndex((row) => row.feature.id === moved.id);
  const above = after[at - 1];
  return above === undefined
    ? `Move ${moved.name} to the top`
    : `Move ${moved.name} after ${above.feature.name}`;
}
