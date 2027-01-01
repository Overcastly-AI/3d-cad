/**
 * THE TIMELINE: the part's features in the order they are built, one icon each,
 * along the bottom of the frame (docs/design/timeline/README.md, direction A).
 * The browser says what is in the part, this says when, so a sketch that sits
 * under its feature in the browser has no mark of its own here either.
 *
 *  · A mark says what its step does; resting on it, a card says the rest.
 *  · The brass stop bounds what is built. Drag it, use its arrow keys, the step
 *    buttons, or `[` and `]`. A long build scrolls under it, never it away.
 *  · A mark moves in the build order as a browser row does: drag it, Alt+Left /
 *    Alt+Right, or its right-click menu, which also rolls back to it.
 *
 * It can be hidden in Settings; every feature's menu in the browser rolls back
 * as well.
 */
import { cx } from "@loft/design";
import {
  Fragment,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type {
  EvaluateTreeResult,
  FeatureResponse,
  FeatureTreeResponse,
} from "../api/parts";
import { linkValues } from "../features/linkValues";
import { timelineRows } from "../features/partBrowser";
import { usePrefetchIntent } from "../features/prefetch";
import { barSlotIndex, rollbackIdForSlot } from "../features/rollback";
import { useForgetMovedShapes, useShapeBefore } from "../features/shapeBefore";
import { stepKind } from "../features/stepWords";
import { editsOnClick } from "../lib/editsOnClick";
import { useGlobalKeys } from "../lib/modalGate";
import { usePreferencesStore } from "../settings/preferences";
import { stepKeyTarget } from "../shortcuts/registry";
import { conflictMessage } from "./featureOrder";
import type { FeatureMoves } from "./partBrowser/PartBrowser";
import { RefusedNote } from "./partBrowser/ReorderNotes";
import {
  type FeatureOrderRefusal,
  moveDelta,
  useRowReorder,
} from "./partBrowser/useRowReorder";
import { openRange } from "./timeline/openRange";
import { StepButtons } from "./timeline/StepButtons";
import { StepCard } from "./timeline/StepCard";
import { markState, TimelineMark } from "./timeline/TimelineMark";
import { TravelStop } from "./timeline/TravelStop";
import { useTravelStop } from "./timeline/useTravelStop";
import { useWayScroll } from "./timeline/useWayScroll";
import { type MenuPlace, useMenuPress } from "./useMenuPress";

export interface TimelineStripProps {
  /** The feature tree; `undefined` while it loads (the strip keeps its frame). */
  tree: FeatureTreeResponse | undefined;
  /** Per-feature evaluate results: the source of the failed marks. */
  evaluation: EvaluateTreeResult | undefined;
  selectedFeatureId: string | null;
  /** The features the OPEN command will act on (the pattern/mirror scope); the
   * browser says so too, but it can be collapsed. */
  scopedFeatureIds?: readonly string[];
  /** One click selects, as in the browser. */
  onSelectFeature: (feature: FeatureResponse) => void;
  /** Double-click, or Enter / Space on the focused mark, opens the editor. */
  onEditFeature?: (feature: FeatureResponse) => void;
  /** Move the stop (null = the end); the workspace re-evaluates. */
  onMoveRollback: (rollbackFeatureId: string | null) => void;
  /** A tree write is in flight: the stop holds until it settles. */
  busy: boolean;
  /**
   * An open edit is showing the body its feature is built on, and `tree` is the
   * DISPLAY of that. The stop holds until the edit closes: moving it would
   * write a stop the user cannot see (FILLET-EDIT-REPICK).
   */
  previewing?: boolean;
  /**
   * No sketch or command is open: `[` and `]` step the stop, and resting on a
   * step may put the part before it in the view.
   */
  stepKeys?: boolean;
  /** The part is being built: nothing is asked of the server for a hover. */
  building?: boolean;
  /** Right-click a mark: the menu its row in the browser has. */
  onChipContextMenu?: (
    feature: FeatureResponse,
    at: MenuPlace,
    moves: FeatureMoves,
  ) => void;
  onReorder?: (order: string[]) => Promise<FeatureOrderRefusal | null>;
  /** A dragged mark, or the stop, stays where it is, and why. */
  onNotMoved?: (message: string) => void;
}

export function TimelineStrip(props: TimelineStripProps) {
  const shown = usePreferencesStore((state) => state.show_timeline);
  return shown ? <Strip {...props} /> : null;
}

const NONE: readonly FeatureResponse[] = [];

function Strip({
  tree,
  evaluation,
  selectedFeatureId,
  scopedFeatureIds,
  onSelectFeature,
  onEditFeature,
  onMoveRollback,
  busy,
  previewing = false,
  stepKeys = false,
  building = false,
  onChipContextMenu,
  onReorder,
  onNotMoved,
}: TimelineStripProps) {
  const held = busy || previewing;
  const features = tree?.features ?? NONE;
  const lastBuilt = barSlotIndex(features, tree?.rollback_feature_id ?? null);
  const rows = useMemo(() => timelineRows(features), [features]);
  const count = rows.length;
  // Rolled back to a sketch under a later feature: before that feature.
  const committed = rows.filter((row) => row.index <= lastBuilt).length - 1;

  const results = useMemo(
    () => new Map(evaluation?.features.map((one) => [one.feature_id, one])),
    [evaluation],
  );
  const isScoped = (id: string) => scopedFeatureIds?.includes(id) ?? false;
  const way = useRef<HTMLDivElement>(null);
  const markRefs = useRef(new Map<string, HTMLButtonElement>());
  const markOf = useCallback((id: string) => markRefs.current.get(id), []);
  const { slot, dragging, travel, stop } = useTravelStop({
    committed,
    rows,
    busy,
    held,
    way,
    markOf,
    onMove: useCallback(
      (to: number) =>
        onMoveRollback(
          rollbackIdForSlot(features, rows[to]?.index ?? features.length),
        ),
      [features, rows, onMoveRollback],
    ),
    onNotMoved,
  });
  const atEnd = slot >= count - 1;

  // Warm the stop the user is heading for (docs/PERF.md PERF-1b). Only going
  // BACK pays a whole rebuild; forward adds features to a body the worker has.
  const heading = rows[dragging ? slot : committed - 1];
  usePrefetchIntent(
    !busy && heading !== undefined && heading.index < lastBuilt
      ? {
          partId: tree?.part_id ?? "",
          featureId: heading.feature.id,
          kind: "travel_stop",
        }
      : null,
    { enabled: heading !== undefined },
  );

  // --- MOVING A FEATURE ------------------------------------------------------

  /** Moved by key: the mark takes the keyboard along. */
  const keyMoved = useRef(false);
  const reorder = useRowReorder({
    features,
    rows,
    lastBuilt,
    treeVersion: tree?.tree_version ?? null,
    selectedFeatureId,
    renaming: false,
    onReorder: held ? undefined : onReorder,
    rowElement: (id) => markOf(id) ?? null,
    onMoved: (id) => {
      if (!keyMoved.current) return;
      keyMoved.current = false;
      requestAnimationFrame(() => markRefs.current.get(id)?.focus());
    },
    onNotMoved,
    axis: "x",
  });
  const { dropping, refused, draggingId } = reorder;
  /** Where the step in hand can go. */
  const open = useMemo(
    () =>
      draggingId === null
        ? null
        : openRange(
            rows,
            rows.findIndex(({ feature }) => feature.id === draggingId),
          ),
    [rows, draggingId],
  );
  /** The gap a dropped mark would land in, or null; -1 is before the first. */
  const aim = dropping ?? refused;
  const aimAt = rows.findIndex((row) => row.feature.id === aim?.targetId);
  const landing =
    aim === null || aimAt === -1 ? null : aim.after ? aimAt : aimAt - 1;
  const landingMark = (side: string) => (
    <span
      aria-hidden
      data-testid="timeline-landing"
      className={cx(
        "pointer-events-none absolute inset-y-0 z-10 w-0.5",
        side,
        aim?.conflict == null ? "bg-brass" : "bg-flag",
      )}
    />
  );

  // --- THE MARKS -------------------------------------------------------------

  const rowOf = (target: EventTarget): number =>
    target instanceof Element
      ? Number(
          target.closest<HTMLElement>("[data-chip]")?.dataset["chip"] ?? NaN,
        )
      : NaN;
  const openMenu = (target: Element, at: MenuPlace): boolean => {
    const row = rows[rowOf(target)];
    if (row === undefined || onChipContextMenu === undefined) return false;
    const { id } = row.feature;
    const move = (delta: -1 | 1) =>
      reorder.canNudge(id, delta) ? () => reorder.nudge(id, delta) : undefined;
    onChipContextMenu(row.feature, at, {
      up: move(-1),
      down: move(1),
      sideways: true,
    });
    if (at.touch === true) setHeldId(id);
    return true;
  };
  const press = useMenuPress(openMenu);

  // The marks are one Tab stop, as the browser is; the arrows go along them.
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const holds = (id: string | null) =>
    rows.findIndex(
      ({ feature, sketches }) =>
        feature.id === id || sketches.some((sketch) => sketch.id === id),
    );
  const selectedAt = holds(selectedFeatureId);
  const focusedAt = holds(focusedId);
  const tabAt =
    focusedAt !== -1 ? focusedAt : selectedAt !== -1 ? selectedAt : count - 1;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = rowOf(event.target);
    const row = rows[at];
    if (row === undefined) return;
    if (
      event.key === "ContextMenu" ||
      (event.key === "F10" && event.shiftKey)
    ) {
      const box = (event.target as Element).getBoundingClientRect();
      if (openMenu(event.target as Element, { x: box.left, y: box.top })) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (event.key === "Escape" && shownId !== null && stepKeys) {
      // The card and its shape go; the focus stays on the mark. With a command
      // open (`stepKeys` off) the key is that command's.
      event.preventDefault();
      event.stopPropagation();
      setShownId(null);
      return;
    }
    const delta = moveDelta(event, "x");
    if (delta !== null) {
      // Alt+Left is also the browser's Back.
      event.preventDefault();
      keyMoved.current = true;
      reorder.nudge(row.feature.id, delta);
      return;
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
      return;
    const to = {
      ArrowLeft: at - 1,
      ArrowRight: at + 1,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    const next = rows[to];
    if (next !== undefined) markRefs.current.get(next.feature.id)?.focus();
  };

  // `[` and `]` from anywhere in the part: the stop is moved while looking at it.
  useGlobalKeys(
    "roll the build back and forward",
    stepKeys && !held && count > 0
      ? (event) => {
          const to = stepKeyTarget(event, slot, count);
          if (to === null) return;
          event.preventDefault();
          travel(to);
        }
      : null,
  );

  // --- THE CARD --------------------------------------------------------------

  const [hoveredId, setHoveredId] = useState<string | null>(null);
  /** The focused mark, where a key put the focus there. */
  const [shownId, setShownId] = useState<string | null>(null);
  const pointedId =
    draggingId !== null || dragging ? null : (hoveredId ?? shownId);
  const pointedAt = rows.findIndex(({ feature }) => feature.id === pointedId);
  // A finger has no hover: the step it holds, until the next touch or key.
  const [heldId, setHeldId] = useState<string | null>(null);
  useEffect(() => {
    if (heldId === null) return;
    const end = () => setHeldId(null);
    window.addEventListener("pointerdown", end, true);
    return () => window.removeEventListener("pointerdown", end, true);
  }, [heldId]);
  useGlobalKeys(
    "end the held step's shape",
    heldId === null ? null : () => setHeldId(null),
    { capture: true, whileTyping: true, claims: () => true },
  );
  const showsShape = usePreferencesStore((state) => state.show_step_shape);
  const shapeOf = rows.find(
    ({ feature }) => feature.id === (heldId ?? pointedId),
  )?.feature;
  const links = useMemo(() => linkValues(features), [features]);
  useForgetMovedShapes(tree?.part_id, links);
  useShapeBefore(
    showsShape && stepKeys && !held && !building && tree && shapeOf
      ? {
          partId: tree.part_id,
          featureId: shapeOf.id,
          version: tree.tree_version,
          links,
          cuts: stepKind(shapeOf.feature, features) === "removes",
        }
      : null,
  );
  const cardAt = dragging && slot !== committed ? slot : pointedAt;
  const cardRow = rows[cardAt];

  const { more, readMore } = useWayScroll(
    way,
    markOf,
    rows[selectedAt]?.feature.id,
    count,
  );

  const stopHere = (
    <TravelStop
      key="stop"
      held={held}
      at={slot}
      count={count}
      className="sticky left-0 right-0"
      {...stop}
      aria-valuemin={Math.min(1, slot + 1)}
      aria-valuemax={count}
      aria-valuenow={slot + 1}
      aria-valuetext={
        atEnd
          ? `Tip — all ${count} features built`
          : slot === -1
            ? `Before ${rows[0]?.feature.name ?? ""} — none of ${count} built`
            : `After ${rows[slot]?.feature.name ?? ""} — ${slot + 1} of ${count} built`
      }
      data-previewing={previewing || undefined}
      data-dragging={dragging || undefined}
      title={busy ? "Moving the travel stop…" : undefined}
    />
  );

  // The reason the stop is held, where it is not plain from the stop.
  const gate = busy
    ? "Moving the stop…"
    : previewing
      ? "Finish the edit first"
      : undefined;
  const landed = landing === null ? undefined : rows[landing];

  return (
    <section
      aria-label="Timeline"
      data-testid="timeline-strip"
      data-busy={busy || undefined}
      aria-busy={busy || undefined}
      className="relative flex h-timeline shrink-0 items-stretch border-t border-hairline bg-anvil [@media(pointer:coarse)]:h-timeline-touch"
    >
      <StepButtons slot={slot} count={count} gate={gate} onTravel={travel} />

      <div className="relative flex min-w-0 grow items-stretch">
        <div
          ref={way}
          role="group"
          aria-label="Build order"
          data-testid="timeline-way"
          {...press}
          onKeyDown={onKeyDown}
          onScroll={readMore}
          // A mouse wheel turns one way only, and the strip runs the other.
          onWheel={(event) => {
            if (event.deltaX === 0 && !event.shiftKey)
              event.currentTarget.scrollLeft += event.deltaY;
          }}
          // The padding keeps a step clear of the stop where that is pinned.
          className="flex min-w-0 grow items-stretch overflow-x-auto px-1 [scroll-padding-inline:5.5rem] [scrollbar-width:none]"
        >
          <div className="flex w-max shrink-0 items-stretch">
            {tree === undefined ? (
              <span className="self-center px-2 font-body text-xs text-gauge">
                Loading…
              </span>
            ) : count === 0 ? (
              <span
                data-testid="timeline-empty"
                className="self-center px-2 font-body text-xs text-gauge"
              >
                No features yet — start with a sketch.
              </span>
            ) : (
              <>
                {slot === -1 ? stopHere : null}
                {rows.map((row, at) => {
                  const { feature } = row;
                  const rolledBack = at > slot;
                  return (
                    <Fragment key={feature.id}>
                      <TimelineMark
                        ref={(element) => {
                          if (element === null)
                            markRefs.current.delete(feature.id);
                          else markRefs.current.set(feature.id, element);
                        }}
                        row={row}
                        at={at}
                        count={count}
                        kind={stepKind(feature.feature, features)}
                        selected={at === selectedAt}
                        scoped={isScoped(feature.id)}
                        rolledBack={rolledBack}
                        dragging={draggingId === feature.id}
                        closed={
                          open !== null && (at < open.first || at > open.last)
                        }
                        state={markState(row, rolledBack, (id) =>
                          results.get(id),
                        )}
                        data-chip={at}
                        tabIndex={at === tabAt ? 0 : -1}
                        onFocus={(event) => {
                          setFocusedId(feature.id);
                          if (event.target.matches(":focus-visible"))
                            setShownId(feature.id);
                        }}
                        onBlur={() => setShownId(null)}
                        onPointerEnter={(event) => {
                          // A finger's tap edits, and holding it names it.
                          if (event.pointerType !== "touch")
                            setHoveredId(feature.id);
                        }}
                        onPointerLeave={() => setHoveredId(null)}
                        onPointerDown={(event) => {
                          keyMoved.current = false;
                          reorder.start(feature.id, event);
                        }}
                        onPointerMove={reorder.move}
                        onPointerUp={reorder.end}
                        onPointerCancel={reorder.cancel}
                        onClick={(event) => {
                          if (reorder.tookClick()) return;
                          if (onEditFeature && editsOnClick(event))
                            onEditFeature(feature);
                          else onSelectFeature(feature);
                        }}
                        onDoubleClick={
                          onEditFeature
                            ? () => onEditFeature(feature)
                            : undefined
                        }
                      >
                        {landing === at ? landingMark("-right-px") : null}
                        {landing === -1 && at === 0
                          ? landingMark("left-0")
                          : null}
                        {/* Where the stop was, while it is in hand. */}
                        {dragging && at === committed && at !== slot ? (
                          <span
                            aria-hidden
                            className="pointer-events-none absolute inset-y-0.5 -right-px border-r-2 border-dashed border-brass"
                          />
                        ) : null}
                      </TimelineMark>
                      {at === slot ? stopHere : null}
                    </Fragment>
                  );
                })}
              </>
            )}
          </div>
        </div>
        {(["left", "right"] as const).map((side) =>
          more[side] ? (
            <span
              key={side}
              aria-hidden
              data-testid={`timeline-more-${side}`}
              className={cx(
                "pointer-events-none absolute inset-y-0 w-4 from-anvil to-transparent",
                side === "left"
                  ? "left-0 bg-gradient-to-r"
                  : "right-0 bg-gradient-to-l",
              )}
            />
          ) : null,
        )}
      </div>

      {cardRow !== undefined ? (
        <StepCard
          row={cardRow}
          at={cardAt}
          count={count}
          kind={stepKind(cardRow.feature.feature, features)}
          state={markState(cardRow, cardAt > slot, (id) => results.get(id))}
          rolledBack={cardAt > slot}
          scoped={isScoped(cardRow.feature.id)}
          over={() =>
            dragging ? stop.ref.current : markOf(cardRow.feature.id)
          }
          {...(dragging
            ? { note: "Let go to build to here. Esc puts it back." }
            : {})}
        />
      ) : null}

      {dropping !== null && dropping.conflict === null ? (
        <div
          data-testid="timeline-landing-note"
          className="pointer-events-none absolute bottom-full left-3 z-band mb-2 border border-brass bg-anvil px-3 py-2 font-body text-xs text-mist"
        >
          {rows.find(({ feature }) => feature.id === draggingId)?.feature.name}
          {landed === undefined
            ? ", to the start"
            : `, after ${landed.feature.name}`}
        </div>
      ) : null}
      {dropping?.conflict != null || refused !== null ? (
        <div
          data-testid="timeline-reorder-note"
          className="absolute bottom-full left-3 z-band mb-2 max-w-sm border border-l-2 border-etch border-l-flag bg-anvil px-3 py-2 font-body text-xs text-flag"
        >
          {dropping?.conflict != null ? (
            conflictMessage(dropping.conflict)
          ) : refused !== null ? (
            <RefusedNote
              refused={refused}
              onRepair={reorder.repair}
              onDismiss={reorder.dismissRefusal}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
