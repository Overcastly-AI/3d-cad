/**
 * Dimension authoring and editing on the sheet: the pick state machine, the
 * place stage (pointer, typed offset, grab-to-move), delete and the
 * re-anchor heal. Split out of `DrawingPage.tsx` (SPLIT-DRAWINGPAGE);
 * behaviour unchanged.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { drawing } from "@loft/design";

import {
  type DimensionParams,
  createDimension,
  deleteDimension,
} from "../../api/drawings";
import { onlyOwnSince } from "../../api/ownWrites";
import {
  type DimensionGrabEvent,
  type EdgePickEvent,
  type EndpointPickEvent,
  edgeKey,
  vertexKey,
} from "../../components/DrawingSheet";
import { type CentrePickEvent, centreKey } from "../../components/CentreMarks";
import {
  IDLE,
  type AuthoringState,
  type DimensionAction,
  armCentre,
  armPair,
  armedSignatures,
  beginPlacement,
  beginReplacement,
  buildDimension,
  commitParams,
  menuActions,
  menuAnchor,
  movePlacement,
  pickCentre,
  pickEdge,
  pickEndpoint,
  pickHint,
  placementMoved,
  placementOffsetMm,
  placementReplaces,
  placementTarget,
  selectedCentres,
  selectedEndpoints,
  setPlacementOffset,
  withPlacement,
} from "../../drawing/authoring";
import { centrePlacementFromComposed } from "../../drawing/centres";
import {
  healDimensionParams,
  reanchoredAnchor,
} from "../../drawing/anchorHeal";
import {
  type PlacementGhost,
  ghostFor,
  offsetPlacementFromComposed,
  textPlacementFromComposed,
} from "../../drawing/placement";
import { dimensionRemoval } from "../../drawing/editOf";
import { newDimension } from "../../drawing/newIn";
import { sameValue } from "../../lib/saveEdit";
import { basisOf, ChangedElsewhereError } from "../../lib/saveOver";
import { changeDimension } from "./saveDimension";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";
import type { DrawingWrite } from "./useDrawingWrites";

/** A dimension put down on a sheet that does not print it yet. */
interface PlacedDimension {
  ghost: PlacementGhost;
  /** The dimension it moved, whose old ink is no longer true. */
  replaces: string | null;
  version: number;
  sheetId: string | null;
}

/** Where a dimension stands on the paper, and which way it measures. */
const placeOf = (params: DimensionParams) => [
  params.placement,
  params.type === "linear" && "orientation" in params.measurement
    ? params.measurement.orientation
    : null,
];

/** What a dimension measures, without how it is written or where it stands. */
const measuredOf = (params: DimensionParams) => {
  const { placement, precision, prefix, suffix, tolerance, ...measured } =
    params;
  void [placement, precision, prefix, suffix, tolerance];
  return measured;
};

/** A press on a dimension that travels less than this on the paper (mm, about four
 * pixels) is a click: the dimension stays where it is. */
const CLICK_SLOP_MM = 1;

export function useDimensionAuthoring(
  {
    activeSheetId,
    shownVersion,
    dimensions,
    shownDimensions,
    docVersion,
    composed,
    measuredById,
  }: Pick<
    DrawingData,
    | "activeSheetId"
    | "shownVersion"
    | "dimensions"
    | "shownDimensions"
    | "docVersion"
    | "composed"
    | "measuredById"
  >,
  { drawingId, write }: DrawingActionContext,
  /** A dimension's value was clicked, not dragged: show its properties. */
  onOpenDimension: (dimensionId: string) => void,
) {
  // ---------------------------------------------------------------------
  // Dimension authoring: pick sheet geometry → choose a valid type → persist it
  // (CRUD) → the re-evaluate measures + renders it model-true. Most types take
  // one pick; angular and edge-to-edge take two straight edges and point-to-point
  // two endpoints, staged through the pure `authoring` state machine (§3.1/§3.3).
  // ---------------------------------------------------------------------
  const [authoring, setAuthoring] = useState<AuthoringState>(IDLE);
  const [dimBusy, setDimBusy] = useState(false);

  // Highlight sets the sheet reads: the single selected edge, all armed edges,
  // and the selected endpoint handles for the in-progress pick.
  const armed = armedSignatures(authoring);
  const selectedEdgeKey = armed[0]
    ? edgeKey(armed[0].projection, armed[0].sourceEdge)
    : null;
  const armedEdgeKeys = armed.map((a) => edgeKey(a.projection, a.sourceEdge));
  const selectedVertexKeys = selectedEndpoints(authoring).map((e) =>
    vertexKey(e.projection, e.sourceEdge, e.endpoint),
  );
  // The hole-centre marks in the current pick (QA-DRAWING-CENTRE-MARKS).
  const selectedCentreKeys = selectedCentres(authoring).map((c) =>
    centreKey(c.projection, c.sourceEdge),
  );
  // A point-to-point pick is in progress — reveal every endpoint handle (and put
  // it in the tab order) so the second vertex is reachable on any edge; at rest
  // handles only appear on their edge's hover/focus (frontend-QA P2).
  const endpointPickActive =
    authoring.kind === "one-endpoint" || authoring.kind === "p2p-ready";
  const menuActionList = menuActions(authoring);
  const anchor = menuAnchor(authoring);
  const hint = pickHint(authoring);
  // The live placement: the ghost the sheet draws and the offset it reads out.
  const placingGhost =
    authoring.kind === "placing" ? ghostFor(authoring.target) : null;
  const placingOffsetMm = placementOffsetMm(authoring);

  const handlePickEdge = useCallback((event: EdgePickEvent) => {
    setAuthoring((state) =>
      pickEdge(state, {
        projection: event.projection,
        viewId: event.viewId,
        sourceEdge: event.sourceEdge,
        primitive: event.primitive,
        holeRim: event.holeRim,
        roundWall: event.roundWall,
        clientX: event.clientX,
        clientY: event.clientY,
        geometry: event.geometry,
      }),
    );
  }, []);

  const handlePickEndpoint = useCallback((event: EndpointPickEvent) => {
    setAuthoring((state) =>
      pickEndpoint(state, {
        projection: event.projection,
        viewId: event.viewId,
        sourceEdge: event.sourceEdge,
        endpoint: event.endpoint,
        clientX: event.clientX,
        clientY: event.clientY,
        at: event.at,
        viewAnchor: event.viewAnchor,
      }),
    );
  }, []);

  // A centre mark picked as a dimension anchor: waits for a second centre or a
  // straight edge (either order), then offers the hole-position dimension.
  const handlePickCentre = useCallback((event: CentrePickEvent) => {
    setAuthoring((state) => pickCentre(state, { ...event }));
  }, []);

  // Dimensions put down but not yet drawn on the sheet: each keeps its ghost, and a
  // moved one its old ink hidden, until the sheet that prints it is swapped in.
  const [placed, setPlaced] = useState<readonly PlacedDimension[]>([]);
  const waiting = placed.filter(
    (dim) =>
      dim.sheetId === activeSheetId &&
      dim.version > shownVersion &&
      (dim.replaces === null || dim.replaces !== placementReplaces(authoring)),
  );

  /** Save the dimension the gesture in `from` made, and put the gesture down. */
  const saveDimension = useCallback(
    (from: AuthoringState, ...edit: Parameters<DrawingWrite>) => {
      const [send, ...rest] = edit;
      let theirs = false;
      const noting: typeof send = async (now) => {
        try {
          return await send(now);
        } catch (error) {
          theirs = error instanceof ChangedElsewhereError;
          throw error;
        }
      };
      setDimBusy(true);
      void write(noting, ...rest).then((version) => {
        setDimBusy(false);
        if (version === null) {
          // Put down, to be picked up again from where the other window has it.
          // After any other failure it stays in hand, to be dropped again.
          if (theirs) setAuthoring((state) => (state === from ? IDLE : state));
          return;
        }
        const ghost = from.kind === "placing" ? ghostFor(from.target) : null;
        if (ghost !== null) {
          const replaces = placementReplaces(from);
          setPlaced((dims) => [
            // Moved again before the sheet caught up: only the last place counts.
            ...dims
              .slice(-4)
              .filter((d) => d.replaces === null || d.replaces !== replaces),
            { ghost, replaces, version, sheetId: activeSheetId },
          ]);
        }
        // A pick made while it was being saved is the next dimension's.
        setAuthoring((state) =>
          state === from || state.kind === "placing" ? IDLE : state,
        );
      });
    },
    [write, activeSheetId],
  );

  /** POST the authored dimension (with whatever placement it carries) + refresh. */
  const persistDimension = useCallback(
    (viewId: string, params: DimensionParams) =>
      saveDimension(
        authoring,
        ({ version }) =>
          createDimension(drawingId, viewId, {
            dimension: params,
            expected_version: version,
          }),
        "The dimension could not be added.",
        newDimension(viewId, params),
      ),
    [authoring, saveDimension, drawingId],
  );

  const handleChooseAction = useCallback(
    (action: DimensionAction) => {
      if (dimBusy) return;
      // "Angle" / "Distance to edge" arm a second-edge pick rather than
      // authoring immediately; the intent orders the menu that follows.
      if (action === "start_angular" || action === "start_edge_to_edge") {
        const intent = action === "start_angular" ? "angular" : "edge_to_edge";
        setAuthoring((state) => armPair(state, intent));
        return;
      }
      // "Distance to centre" arms a centre-mark pick (QA-DRAWING-CENTRE-MARKS).
      if (action === "start_edge_to_centre") {
        setAuthoring(armCentre);
        return;
      }
      const built = buildDimension(authoring, action);
      if (built === null) return;
      // The measurement is settled — now say WHERE it goes. The ghost tracks the
      // pointer from the auto-placement default, so the user is adjusting a real
      // proposal (REACH-3). A pick that carried no composed geometry has nothing
      // to place against and authors straight away, exactly as it always did.
      const target = placementTarget(authoring, action);
      if (target !== null) {
        setAuthoring((state) =>
          beginPlacement(state, built.viewId, built.params, target),
        );
        return;
      }
      persistDimension(built.viewId, built.params);
    },
    [authoring, dimBusy, persistDimension],
  );

  /** The press on a dimension's value that is still down, and how far it has gone:
   * one that goes nowhere is a click, which opens the dimension's properties. */
  const sheetGrab = useRef<{
    from: { x: number; y: number } | null;
    travelMm: number;
  } | null>(null);

  /** Track the pointer across the paper while a placement is live. */
  const handlePlacePointer = useCallback(
    (at: { x: number; y: number }) => {
      // Put down: it is being saved where it was dropped.
      if (dimBusy) return;
      // A hand is never perfectly still. Until the pointer has really left the
      // point the dimension was pressed at, the dimension has not been moved.
      const grab = sheetGrab.current;
      if (grab !== null) {
        grab.from ??= at;
        const { from } = grab;
        grab.travelMm = Math.max(
          grab.travelMm,
          Math.hypot(at.x - from.x, at.y - from.y),
        );
        if (grab.travelMm < CLICK_SLOP_MM) return;
      }
      setAuthoring((state) => movePlacement(state, at));
    },
    [dimBusy],
  );

  /** Set when a grab begins from the sheet — see {@link handlePlaceClick}. */
  const grabClickGuard = useRef(false);

  /**
   * MOVE a dimension already on the paper: re-enter the same PLACE stage it was
   * born in (REACH-3's own commit named "not afterwards" as the defect and
   * fixed only the first half — frontend-QA P1-E).
   *
   * The placement is recovered from the COMPOSED annotation rather than from
   * the stored params, because most dimensions on a sheet have no stored
   * placement at all — the composer auto-placed them, and it is exactly those
   * the user most often wants to nudge out of the way.
   */
  const handleGrabDimension = useCallback(
    (event: DimensionGrabEvent) => {
      if (dimBusy) return;
      const row = dimensions.find((d) => d.id === event.dimensionId);
      if (row === undefined) return;
      const params = row.dimension;
      // A horizontal / vertical dimension between two points witnesses square to
      // its axis, not to the span, so it is read back by its own rule.
      const along =
        params.type === "linear" &&
        (params.measurement.mode === "centre_to_centre" ||
          params.measurement.mode === "point_to_point") &&
        params.measurement.orientation !== undefined &&
        params.measurement.orientation !== "aligned"
          ? params.measurement.orientation
          : null;
      const target =
        along !== null
          ? centrePlacementFromComposed(
              event.dim.lines,
              event.viewAnchor,
              along,
              drawing.dimensionGapMm,
              event.dim.offset_anchor,
            )
          : event.dim.dimension_type === "linear" ||
              // A diameter across a sectioned bore has a dimension line too.
              (params.type === "diameter" && params.edge.curve === "line")
            ? offsetPlacementFromComposed(
                event.dim.lines,
                event.viewAnchor,
                event.dim.offset_anchor,
              )
            : textPlacementFromComposed(
                event.dim.lines,
                event.dim.text,
                event.dim.text_anchor,
              );
      if (target === null) return;
      // Another window's move may have been read and not be on the paper yet.
      const seen = onlyOwnSince(drawingId, shownVersion, docVersion)
        ? row
        : shownDimensions.find((d) => d.id === row.id);
      setAuthoring(
        beginReplacement(
          row.id,
          row.view_id,
          row.dimension,
          target,
          seen?.dimension,
        ),
      );
    },
    [dimBusy, dimensions, shownDimensions, drawingId, shownVersion, docVersion],
  );

  /**
   * Commit the live placement — the click that puts the dimension down.
   *
   * Safe to read `authoring` from the closure ONLY because the sheet reports the
   * pointer on `pointerdown` as well as on `pointermove`: a discrete event
   * flushes before the click that follows it, so this sees the placement the
   * user is looking at. See the `onPointerDown` note on the place surface for
   * what went wrong when it did not.
   */
  const handlePlaceCommit = useCallback(() => {
    if (dimBusy) return;
    const replaces = placementReplaces(authoring);
    const commit = commitParams(authoring);
    if (commit === null || authoring.kind !== "placing") {
      // A re-placement that never moved: nothing to write, and leaving the
      // ghost up would be a dead end. Put the dimension back and stand down.
      if (replaces !== null) setAuthoring(IDLE);
      return;
    }
    if (replaces === null) {
      persistDimension(commit.viewId, commit.params);
      return;
    }
    saveDimension(
      authoring,
      changeDimension(drawingId, replaces, {
        basis: basisOf(authoring.stored ?? authoring.base),
        // Only its place is this gesture's.
        edit: (now) => withPlacement(now, authoring.target),
        changed: (opened, now) => !sameValue(placeOf(opened), placeOf(now)),
      }),
      "The dimension could not be moved.",
    );
  }, [authoring, dimBusy, persistDimension, saveDimension, drawingId]);

  /** The end of a press-drag. One that never left the value (a hand is never quite
   * still) puts the dimension back and opens its properties. */
  const handlePlaceRelease = useCallback(() => {
    const grab = sheetGrab.current;
    sheetGrab.current = null;
    const grabbed = placementReplaces(authoring);
    if (grab !== null && grab.travelMm < CLICK_SLOP_MM && grabbed !== null) {
      setAuthoring(IDLE);
      onOpenDimension(grabbed);
      return;
    }
    if (placementMoved(authoring)) handlePlaceCommit();
  }, [authoring, handlePlaceCommit, onOpenDimension]);

  /**
   * A CLICK on the paper drops the placement — with one exception.
   *
   * THE TAIL OF THE GRAB PRESS IS NOT A DROP. Pressing a placed dimension
   * opens the stage on `pointerdown`, and the release that ends that same
   * press produces a `click` — which Chrome retargets onto the place surface,
   * because the grab the press started on has just been unmounted (the
   * dimension is drawn as the ghost while it moves). Acting on it would make a
   * bare click on a dimension a no-op that opens and shuts the stage in one
   * frame. Exactly one click is swallowed per grab; every click after it drops
   * the dimension normally, and the guard is on the CLICK path only so a
   * press-drag still commits on release.
   */
  const handlePlaceClick = useCallback(() => {
    if (grabClickGuard.current) {
      grabClickGuard.current = false;
      return;
    }
    handlePlaceCommit();
  }, [handlePlaceCommit]);

  /** The sheet's grab route — the only one that arms the click guard, because
   * it is the only one whose gesture ends in a click on the paper. */
  const handleGrabFromSheet = useCallback(
    (event: DimensionGrabEvent) => {
      if (dimBusy) return;
      grabClickGuard.current = true;
      sheetGrab.current = { from: event.press ?? null, travelMm: 0 };
      handleGrabDimension(event);
    },
    [dimBusy, handleGrabDimension],
  );

  /**
   * A finger held on a value opens its menu: put the dimension back where the
   * press picked it up. Answers with its id, or null when no press is down.
   */
  const dropGrab = useCallback((): string | null => {
    const held = sheetGrab.current;
    sheetGrab.current = null;
    if (held === null) return null;
    grabClickGuard.current = false;
    setAuthoring(IDLE);
    return placementReplaces(authoring);
  }, [authoring]);

  // A press the browser takes away (a second finger pans the page, a call comes
  // in) has no release: the dimension goes back, and the drag is over. The grab
  // that was pressed is gone by then, so nobody but the window can tell.
  useEffect(() => {
    if (authoring.kind !== "placing") return;
    const onCancel = () => void dropGrab();
    window.addEventListener("pointercancel", onCancel, true);
    return () => window.removeEventListener("pointercancel", onCancel, true);
  }, [authoring.kind, dropGrab]);

  /** The panel's Move — the same grab, found by id instead of by pointer. */
  const handleMoveFromPanel = useCallback(
    (dimensionId: string) => {
      const row = dimensions.find((d) => d.id === dimensionId);
      if (row === undefined || composed === undefined) return;
      for (const view of composed.views ?? []) {
        for (const dim of view.dimensions ?? []) {
          if (dim.kind !== "measured" || dim.dimension_id !== dimensionId) {
            continue;
          }
          handleGrabDimension({
            dimensionId,
            viewId: row.view_id,
            projection: view.projection,
            dim,
            viewAnchor: { x: view.anchor.x_mm, y: view.anchor.y_mm },
          });
          return;
        }
      }
    },
    [composed, dimensions, handleGrabDimension],
  );

  // --- the typed route to the offset (P1-D) -------------------------------
  // The offset field is CONTROLLED by the placement (the pointer moves it at
  // pointer rate) except while the user has it focused, when the text is
  // theirs: a controlled field rewritten mid-keystroke eats characters. A
  // non-null draft means "the user is typing; leave their text alone".
  const [offsetDraft, setOffsetDraft] = useState<string | null>(null);
  const offsetFieldRef = useRef<HTMLInputElement | null>(null);
  const offsetText =
    offsetDraft ?? (placingOffsetMm !== null ? placingOffsetMm.toFixed(2) : "");
  useEffect(() => {
    if (authoring.kind !== "placing") {
      setOffsetDraft(null);
      // Never leak a swallowed click into a later gesture.
      grabClickGuard.current = false;
      sheetGrab.current = null;
    }
  }, [authoring.kind]);

  const handleOffsetTyped = useCallback((text: string) => {
    setOffsetDraft(text);
    const value = Number(text);
    // A half-typed "-" or "1." parses to NaN; hold the placement where it is
    // and let the digits arrive rather than snapping the ghost to nothing.
    if (text.trim() !== "" && Number.isFinite(value)) {
      setAuthoring((state) => setPlacementOffset(state, value));
    }
  }, []);

  // The window key handler below must see the CURRENT placement without being
  // re-registered on every pointer move (a placement changes state at pointer
  // rate), so the two things it needs live in refs.
  const placingRef = useRef(false);
  const commitPlacementRef = useRef(handlePlaceCommit);
  useEffect(() => {
    placingRef.current = authoring.kind === "placing";
    commitPlacementRef.current = handlePlaceCommit;
  }, [authoring, handlePlaceCommit]);

  const handleDeleteDimension = useCallback(
    (dimensionId: string) => {
      if (dimBusy) return;
      setDimBusy(true);
      void write(
        ({ version }) => deleteDimension(drawingId, dimensionId, version),
        "The dimension could not be deleted.",
        dimensionRemoval(dimensionId),
      ).then(() => setDimBusy(false));
    },
    [dimBusy, drawingId, write],
  );

  // Confirm a re-anchored reference (topological-naming §11 / audit N1): the
  // part changed, the stored stage-1 signature no longer matched verbatim, and
  // geometry re-anchored the dimension on its rebuild invariant — reporting
  // `tier: "durable"` plus the signature of the edge it landed on. One click
  // stores that signature, so the reference stops being a re-derived guess.
  const handleHealDimension = useCallback(
    (dimensionId: string) => {
      if (dimBusy) return;
      const dim = dimensions.find((d) => d.id === dimensionId);
      const anchor = reanchoredAnchor(measuredById.get(dimensionId));
      if (dim === undefined || anchor === null) return;
      if (healDimensionParams(dim.dimension, anchor) === null) return;
      setDimBusy(true);
      void write(
        changeDimension(drawingId, dim.id, {
          basis: basisOf(dim.dimension),
          edit: (now) => healDimensionParams(now, anchor) ?? now,
          changed: (opened, now) =>
            !sameValue(measuredOf(opened), measuredOf(now)),
        }),
        "The reference could not be confirmed.",
      ).then(() => setDimBusy(false));
    },
    [dimBusy, dimensions, measuredById, drawingId, write],
  );

  return {
    authoring,
    setAuthoring,
    dimBusy,
    selectedEdgeKey,
    armedEdgeKeys,
    selectedVertexKeys,
    selectedCentreKeys,
    endpointPickActive,
    menuActionList,
    anchor,
    hint,
    placingGhost,
    placedGhosts: waiting.map((dim) => dim.ghost),
    movedIds: waiting.flatMap((dim) => dim.replaces ?? []),
    placingOffsetMm,
    handlePickEdge,
    handlePickEndpoint,
    handlePickCentre,
    handleChooseAction,
    handlePlacePointer,
    handlePlaceClick,
    handlePlaceRelease,
    handleGrabFromSheet,
    handlePlaceCommit,
    dropGrab,
    handleMoveFromPanel,
    setOffsetDraft,
    offsetFieldRef,
    offsetText,
    handleOffsetTyped,
    placingRef,
    commitPlacementRef,
    handleDeleteDimension,
    handleHealDimension,
  };
}
