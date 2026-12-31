/**
 * THE TIMELINE: the part's features in the order they are built, one mark each,
 * along the bottom of the frame. The browser says what is in the part, this says
 * when (docs/design/workspace-redesign/README.md), so a sketch that sits under
 * its feature in the browser has no mark of its own here either.
 *
 *  · The marks carry their names while they fit, and are icons when they do not.
 *  · The brass stop bounds what is built. Drag it, use its arrow keys, or press
 *    a gap. Past it the way and the marks are dashed: not present.
 *  · A mark moves in the build order as a browser row does: drag it, Alt+Left /
 *    Alt+Right, or its right-click menu.
 *
 * It can be hidden in Settings; every feature's menu in the browser rolls back
 * as well.
 */
import { BandActionCell, cx } from "@loft/design";
import {
  Fragment,
  type KeyboardEvent,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";

import type {
  EvaluateTreeResult,
  FeatureResponse,
  FeatureTreeResponse,
} from "../api/parts";
import { featureRows, movableRows } from "../features/partBrowser";
import { usePrefetchIntent } from "../features/prefetch";
import { barSlotIndex, rollbackIdForSlot } from "../features/rollback";
import { editsOnClick } from "../lib/editsOnClick";
import { usePreferencesStore } from "../settings/preferences";
import { conflictMessage } from "./featureOrder";
import type { FeatureMoves } from "./partBrowser/PartBrowser";
import { RefusedNote } from "./partBrowser/ReorderNotes";
import {
  type FeatureOrderRefusal,
  moveDelta,
  useRowReorder,
} from "./partBrowser/useRowReorder";
import { markState, TimelineMark } from "./timeline/TimelineMark";
import { TravelStop } from "./timeline/TravelStop";
import { useNamesFit } from "./timeline/useNamesFit";
import { useTravelStop } from "./timeline/useTravelStop";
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

/** One half of the way in a gap: solid where built, dashed where not. */
const halfWay = (built: boolean) =>
  built ? "h-px grow bg-etch" : "h-0 grow border-t border-dashed border-etch";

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
  onChipContextMenu,
  onReorder,
  onNotMoved,
}: TimelineStripProps) {
  const held = busy || previewing;
  const features = tree?.features ?? NONE;
  const lastBuilt = barSlotIndex(features, tree?.rollback_feature_id ?? null);
  // Nested as if all were built, so rolling back never adds or takes a mark.
  const rows = useMemo(
    () => movableRows(featureRows(features, features.length - 1)),
    [features],
  );
  const count = rows.length;
  // Rolled back to a sketch under a later feature: before that feature.
  const committed = rows.filter((row) => row.index <= lastBuilt).length - 1;

  const results = useMemo(
    () => new Map(evaluation?.features.map((one) => [one.feature_id, one])),
    [evaluation],
  );
  const isScoped = (id: string) => scopedFeatureIds?.includes(id) ?? false;
  const names = useNamesFit(
    rows
      .map(
        ({ feature }) =>
          `${feature.name}${isScoped(feature.id) ? "\u0001" : ""}`,
      )
      .join("\u0000"),
  );
  const { slot, dragging, travel, slotRef, stop } = useTravelStop({
    committed,
    rows,
    busy,
    held,
    way: names.way,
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

  const markRefs = useRef(new Map<string, HTMLButtonElement>());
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
    rowElement: (id) => markRefs.current.get(id) ?? null,
    onMoved: (id) => {
      if (!keyMoved.current) return;
      keyMoved.current = false;
      requestAnimationFrame(() => markRefs.current.get(id)?.focus());
    },
    onNotMoved,
    axis: "x",
  });
  const { dropping, refused } = reorder;
  /** The gap a dropped mark would land in, or null; -1 is before the first. */
  const aim = dropping ?? refused;
  const aimAt = rows.findIndex((row) => row.feature.id === aim?.targetId);
  const landing =
    aim === null || aimAt === -1 ? null : aim.after ? aimAt : aimAt - 1;
  const landingMark = (
    <span
      aria-hidden
      data-testid="timeline-landing"
      className={cx(
        "pointer-events-none absolute inset-y-1 left-1/2 w-0.5 -translate-x-1/2",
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

  const stopHere = (
    <TravelStop
      held={held}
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

  // The reason the cell is gated, where it is not plain from the stop.
  const gate = busy
    ? "Moving the stop…"
    : previewing
      ? "Finish the edit first"
      : undefined;

  return (
    <section
      aria-label="Timeline"
      data-testid="timeline-strip"
      data-names={names.fit}
      data-busy={busy || undefined}
      aria-busy={busy || undefined}
      className="relative flex h-timeline shrink-0 items-stretch border-t border-hairline bg-anvil"
    >
      <div className="flex shrink-0 flex-col justify-center gap-1 border-r border-hairline px-3">
        <span className="font-display text-2xs uppercase leading-none tracking-[0.18em] text-gauge">
          Timeline
        </span>
        <span
          className="font-data text-xs leading-none tabular-nums text-mist"
          data-testid="timeline-position"
        >
          {count === 0 ? "—" : `${slot + 1} of ${count}`}
        </span>
      </div>

      <div
        ref={names.way}
        role="group"
        aria-label="Build order"
        data-testid="timeline-way"
        {...press}
        onKeyDown={onKeyDown}
        className="flex min-w-0 grow items-stretch overflow-x-auto"
      >
        <div ref={names.marks} className="flex w-max shrink-0 items-center">
          {tree === undefined ? (
            <span className="px-3 font-body text-xs text-gauge">Loading…</span>
          ) : count === 0 ? (
            <span
              data-testid="timeline-empty"
              className="px-3 font-body text-xs text-gauge"
            >
              No features yet — start with a sketch.
            </span>
          ) : (
            <>
              <div className="relative w-6 shrink-0 self-stretch">
                {landing === -1 ? landingMark : null}
                {slot === -1 ? stopHere : null}
              </div>
              {rows.map((row, at) => {
                const { feature } = row;
                const rolledBack = at > slot;
                const active = at === slot;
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
                      named={names.fit}
                      selected={at === selectedAt}
                      scoped={isScoped(feature.id)}
                      rolledBack={rolledBack}
                      dragging={reorder.draggingId === feature.id}
                      state={markState(row, rolledBack, (id) =>
                        results.get(id),
                      )}
                      data-chip={at}
                      tabIndex={at === tabAt ? 0 : -1}
                      onFocus={() => setFocusedId(feature.id)}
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
                        onEditFeature ? () => onEditFeature(feature) : undefined
                      }
                    />
                    {/* The solid and dashed halves meet under the stop. */}
                    <div
                      ref={slotRef(at)}
                      className={cx(
                        "relative flex shrink-0 items-center self-stretch",
                        names.fit || active ? "w-6" : "w-2",
                      )}
                    >
                      <span aria-hidden className={halfWay(at <= slot)} />
                      <span
                        aria-hidden
                        className={cx(
                          halfWay(at < slot),
                          at === count - 1 && "invisible",
                        )}
                      />
                      {/* Between icons a gap is too narrow to press; the stop
                          and the mark's menu roll back there. */}
                      {names.fit ? (
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-disabled={held || active || undefined}
                          data-testid={`rollback-slot-${row.index}`}
                          data-active={active || undefined}
                          aria-label={
                            busy
                              ? "Moving the travel stop — one move at a time"
                              : previewing
                                ? "The stop shows the feature being edited; finish the edit to move it"
                                : at >= count - 1
                                  ? "Roll forward to the tip (include all features)"
                                  : `Roll back to after ${feature.name}`
                          }
                          onClick={() => {
                            if (!held && !active) travel(at);
                          }}
                          className={cx(
                            "absolute inset-0 rounded-none",
                            held
                              ? "cursor-progress"
                              : active
                                ? "cursor-default"
                                : "hover:bg-brass/10",
                          )}
                        />
                      ) : null}
                      {landing === at ? landingMark : null}
                      {active ? stopHere : null}
                    </div>
                  </Fragment>
                );
              })}
            </>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-stretch border-l border-hairline">
        <BandActionCell
          label="Roll to end"
          // One width whatever it says, or the names would come and go.
          className="w-[8rem]"
          {...(gate === undefined ? {} : { caption: gate })}
          data-testid="timeline-to-tip"
          aria-label="Roll forward to the tip (include all features)"
          title={atEnd ? "Everything is built" : undefined}
          disabled={held || count === 0 || atEnd}
          onClick={() => travel(count - 1)}
        />
      </div>

      {dropping?.conflict != null || refused !== null ? (
        <div
          data-testid="timeline-reorder-note"
          className="absolute bottom-full left-3 z-10 mb-2 max-w-sm border border-l-2 border-etch border-l-flag bg-anvil px-3 py-2 font-body text-xs text-flag"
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
