/**
 * DIMENSION WHILE YOU DRAW (FB-16) — the size cells hung on the shape being
 * made. Split out of `SketchScene.tsx` (FILE-SIZE-RATCHET) when the cells
 * learned formulas (QA-RECT-BOX-NAMES). Three states, deliberately continuous:
 *
 *  · **live**, while the pointer still owns the size: a read-only strip showing
 *    the width/height (or length, or diameter) the rubber band currently has.
 *    Pointer-inert, so it can never eat the click that finishes the shape.
 *  · **typing**, a rectangle or circle still being dragged once a value key is
 *    pressed: the strip's cells take the keys, as Fusion's boxes do mid-drag.
 *    Enter places the shape at the typed size, in the direction of the drag.
 *  · **armed**, the moment the shape commits: the same numbers in the same
 *    place become cells you type into. Tab walks them (and wraps — a dimension
 *    pair is a loop), Enter applies, Escape hands the canvas back with the
 *    shape kept.
 *
 * EVERY CELL TAKES A NUMBER OR A FORMULA (`<ValueField>`, PART-PARAMETERS):
 * `80`, `W`, `W/2 + 5`, with the part's parameters and this sketch's named
 * dimensions offered as a name is typed. A formula becomes the dimension's own
 * `expression`, so the shape follows the parameter, exactly as the dimension
 * box's does. A name nothing defines is flagged on its cell and the strip
 * says why; Enter applies nothing until it is fixed (the QA defect was `W`
 * Enter applying nothing and saying so nowhere).
 *
 * KEYS. With the strip armed, typing a DIGIT anywhere puts it in the first
 * cell; other letters still reach the canvas (`r`, `l`), unless a value has
 * begun, when the rest of it is the value's. Mid-drag the size box owns the
 * keyboard outright: `W` is the parameter, never the Point tool. Keys the
 * strip takes stop at the window (capture phase), so no tool shortcut also
 * fires on them.
 *
 * EXCEPT AFTER A TYPED SHAPE (TYPED-COORD-HIJACK). When the shape's last point
 * came from the typed X / Y cells its size is already exact, and the user is
 * typing points: the strip arms for a click but takes no keys.
 *
 * A LINE HAS TWO CELLS, LENGTH AND ANGLE (SKETCH-LINE-ANGLE), as Fusion's
 * Line box does: `450 Tab 73 Enter` makes the line 450 long at 73° and
 * records both as dimensions. The angle reads in degrees, from the sketch X
 * axis or, for a segment that continues a chain, from the segment before it
 * (`chainAngleReference`); an empty cell leaves that value free.
 *
 * WHY VALUES APPLY ON ENTER, NOT PER KEYSTROKE: each applied value is a
 * revision — a solve and a debounced save. Applying per keystroke would rebuild
 * the sketch at "5" on the way to "50", and would make Escape unable to
 * abandon anything.
 */
import {
  readoutUnit,
  DimensionTag,
  DimensionTagCell,
  formatAngle,
  lengthUnitLabel,
} from "@loft/design";
import { Html } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";

import { ValueField } from "../components/ValueField";
import { useGlobalKeys } from "../lib/modalGate";
import {
  drawShapeOf,
  liveSize,
  type DrawDimensionField,
  type DrawDimensionKey,
} from "../sketch/drawDimensions";
import {
  drawCellsOk,
  oneValueMessage,
  resolveDrawCells,
  secondValueTyped,
} from "../sketch/drawEntry";
import { enteredFormula } from "../sketch/formulaUnits";
import { chainAngleReference } from "../sketch/lineChain";
import { placeSized } from "../sketch/placeSized";
import { planeToWorld, type PlaneBasis, type Point2D } from "../sketch/plane";
import { useSketchStore, type SketchState } from "../sketch/store";
import { useHeldUnit, useReadoutUnits } from "../units/documentUnit";
import { AngleCallout, angleReferenceName } from "./AngleCallout";
import {
  bufferDrawKey,
  bufferedText,
  startsAFormula,
  startsAName,
  startsANumber,
  type DrawKeyBuffer,
} from "./drawDimensionKeys";
import {
  DIMENSION_TAG_Z_RANGE,
  replayText,
  sizeText,
  useDrawNames,
} from "./drawTag";

/** Cells nobody has typed in. */
const NO_TEXTS: CellTexts = { draft: "", byKey: {} };

/**
 * WHICH CORNER THE TAG HANGS FROM. The rail is anchored at the gesture's second
 * point and pushed into the quadrant the drag was heading, so it hangs OFF the
 * shape rather than over it, clear of the snap mark's word
 * (docs/design/pre-selection.md §2 — one aim, one indicator).
 */
function tagTransform(from: Point2D, to: Point2D): string {
  const gap = 10;
  // Plane +y is up on screen, so a drag in +y hangs the rail upward.
  const x = to.x >= from.x ? `${gap}px` : `calc(-100% - ${gap}px)`;
  const y = to.y >= from.y ? `calc(-100% - ${gap}px)` : `${gap}px`;
  return `translate(${x}, ${y})`;
}

/**
 * The gesture whose size box takes typing MID-DRAG, as an identity, or null:
 * a rectangle, circle or line with its first point down, or a slot with its
 * first (the center line) or its second (the width).
 *
 * The LINE is one of these at EVERY segment (BENCH-12 shaft note 1): the
 * rubber band's L / ∠ cells take `10 Tab 90 Enter` for the first segment and
 * for each one the chain continues with, so a typed profile is typed in one
 * vocabulary, as in Fusion. Only the chain's first point is an X / Y.
 */
function dragSizing(
  state: Pick<
    SketchState,
    "mode" | "tool" | "pending" | "pointEntry" | "dimensionEdit"
  >,
): string | null {
  if (state.mode !== "draw" || state.pointEntry !== null) return null;
  if (state.dimensionEdit !== null) return null;
  if (liveSize(state.tool, state.pending, null) === null) return null;
  const points = state.pending.map(({ x, y }) => `${x},${y}`);
  return `live:${drawShapeOf(state.tool)}:${points.join(":")}`;
}

/** The size box's typed text, put in force; null when nothing is typed. */
let typedSize: (() => "placed" | "sized" | "refused" | null) | null = null;

/**
 * A canvas click that places a point, with a size typed and no Enter yet: the
 * typed size is applied first, as in Fusion, never dropped. Mid-shape it IS the
 * placement (the click only says which way); a size that does not read holds
 * the click and says why.
 */
export function placeDrawn(point: Point2D, chain?: boolean): void {
  const typed = typedSize?.() ?? null;
  if (typed === null || typed === "sized") {
    useSketchStore.getState().placeAt(point, chain);
  }
}

interface TagState {
  from: Point2D;
  to: Point2D;
  /** Where the rail hangs, pushed away from `off`; absent: at `to`. */
  hang?: { off: Point2D; at: Point2D };
  fields: DrawDimensionField[];
  /** Armed = the shape is drawn and the cells take typing. */
  armed: boolean;
}

/** The cells' text, and the draft it was typed for. */
interface CellTexts {
  draft: string;
  byKey: Partial<Record<DrawDimensionKey, string>>;
}

type CellErrors = Partial<Record<DrawDimensionKey, string>>;

export function DrawDimensionTag({ basis }: { basis: PlaneBasis }) {
  const draft = useSketchStore((state) => state.drawDimension);
  const typingPoint = useSketchStore((state) => state.pointEntry !== null);
  const tool = useSketchStore((state) => state.tool);
  const pending = useSketchStore((state) => state.pending);
  const cursor = useSketchStore((state) => state.cursor);
  const chainStart = useSketchStore((state) => state.chainStart);
  const snapAnchors = useSketchStore((state) => state.snapAnchors);
  const entities = useSketchStore((state) => state.entities);
  // The live line's angle reads from what its cell will (SKETCH-LINE-ANGLE).
  const angleFrom = useMemo(
    () => chainAngleReference(tool, pending, chainStart, snapAnchors, entities),
    [tool, pending, chainStart, snapAnchors, entities],
  );
  const sizingId = useSketchStore(dragSizing);
  const commit = useSketchStore((state) => state.commitDrawDimensions);
  const dismiss = useSketchStore((state) => state.dismissDrawDimensions);
  const focusCell = useSketchStore((state) => state.focusDrawDimension);
  const { dimensions, names } = useDrawNames();
  const invalidate = useThree((state) => state.invalidate);
  const inputs = useRef(new Map<DrawDimensionKey, HTMLInputElement>());
  /**
   * The draft the cells in `inputs` belong to, or null once they are spent.
   * The DOM lags the store: right after a commit (or a new shape) the old
   * cells are still attached, and a key routed to them would be typed into a
   * shape that is finished.
   */
  const cellsDraft = useRef<string | null>(null);
  /** Keys typed before the cells existed, waiting for a commit to land in. */
  const buffered = useRef<DrawKeyBuffer | null>(null);
  /**
   * A one-cell box's text when Tab was pressed in it, for its draft
   * (LINE-LENGTH-TAB): a number typed after it is a second value.
   */
  const tabbed = useRef<{ draft: string; text: string } | null>(null);
  /** What each cell held when it was last refused. */
  const refused = useRef<string[]>([]);
  /** The drag whose size box has begun taking keys (`dragSizing`). */
  const [typingIn, setTypingIn] = useState<string | null>(null);
  /** Each cell's text as React last saw it: it drives the `fx` mark and hint. */
  const [texts, setTexts] = useState<CellTexts>(NO_TEXTS);
  /** Why a cell refused its text, for the draft it was typed in. */
  const [errors, setErrors] = useState<{ draft: string; byKey: CellErrors }>({
    draft: "",
    byKey: {},
  });

  const typingLive =
    draft === null && sizingId !== null && typingIn === sizingId;

  const state: TagState | null = useMemo(() => {
    if (draft !== null) {
      return {
        from: draft.from,
        to: draft.to,
        ...(draft.at === undefined
          ? {}
          : {
              hang: {
                off: {
                  x: (draft.from.x + draft.to.x) / 2,
                  y: (draft.from.y + draft.to.y) / 2,
                },
                at: draft.at,
              },
            }),
        fields: draft.fields,
        armed: true,
      };
    }
    // Typed X / Y cells own the next point (G2): the live size of a rubber
    // band that is about to be REPLACED by a typed point is not news.
    if (typingPoint) return null;
    if (cursor === null) return null;
    const live = liveSize(tool, pending, cursor, angleFrom);
    if (live === null) return null;
    // Nothing to say about a zero-size rubber band, unless it is being typed.
    if (!typingLive && live.fields.every((field) => field.measured === 0)) {
      return null;
    }
    return { ...live, armed: false };
  }, [draft, typingPoint, tool, pending, cursor, typingLive, angleFrom]);

  const armed = state?.armed === true;
  const editable = armed || typingLive;
  // One identity per drawn shape (or per drag being typed): it re-keys the
  // cells, so a new rectangle never inherits the numbers typed into the last.
  const draftKey =
    draft !== null ? draft.ids.join(",") : typingLive ? sizingId : "live";
  const { unit: partUnit, places } = useReadoutUnits();
  const unit = useHeldUnit(partUnit, draftKey === "live" ? null : draftKey);

  /** The live draft's identity, read from the STORE (it leads the render). */
  const liveDraftKey = (): string | null => {
    const store = useSketchStore.getState();
    if (store.drawDimension !== null) return store.drawDimension.ids.join(",");
    return dragSizing(store);
  };

  /**
   * TYPING DIES WITH ITS GESTURE. A drag is named by its tool and first point,
   * so a second rectangle from the same point has the first one's name, and
   * would open its boxes with the first one's numbers in them. (`applyTexts`
   * and Escape spend theirs themselves; this is a drag given up any other way.)
   */
  useLayoutEffect(() => {
    if (sizingId === null) return;
    return () => {
      setTypingIn((id) => (id === sizingId ? null : id));
      setTexts((prev) => (prev.draft === sizingId ? NO_TEXTS : prev));
      setErrors((prev) =>
        prev.draft === sizingId ? { draft: "", byKey: {} } : prev,
      );
      if (tabbed.current?.draft === sizingId) tabbed.current = null;
      if (buffered.current?.draftId === sizingId) buffered.current = null;
    };
  }, [sizingId]);

  /**
   * Apply the cells' texts: commit an armed shape's sizes, or place the shape
   * being dragged at them. A cell that does not resolve holds everything back
   * and says why on itself. True when it applied.
   */
  const applyTexts = useCallback(
    (
      key: string,
      fields: readonly DrawDimensionField[],
      textOf: (index: number) => string,
    ): boolean => {
      const only = fields.length === 1 ? fields[0] : undefined;
      const at = tabbed.current?.draft === key ? tabbed.current.text : "";
      if (only !== undefined && secondValueTyped(at, textOf(0))) {
        // Two values typed into a one-value box: neither is applied.
        setErrors({ draft: key, byKey: { [only.key]: oneValueMessage(only) } });
        invalidate();
        return false;
      }
      const cells = resolveDrawCells(fields, textOf, unit, names, (formula) =>
        enteredFormula(formula, "length", unit, partUnit, dimensions),
      );
      if (!drawCellsOk(cells)) {
        refused.current = fields.map((_, index) => textOf(index));
        setErrors({ draft: key, byKey: cells.errors });
        invalidate();
        return false;
      }
      setErrors({ draft: "", byKey: {} });
      buffered.current = null;
      tabbed.current = null;
      cellsDraft.current = null;
      setTexts(NO_TEXTS);
      if (useSketchStore.getState().drawDimension !== null) {
        commit(cells.values, cells.expressions);
      } else {
        placeSized(cells.values, cells.expressions);
        setTypingIn(null);
      }
      invalidate();
      return true;
    },
    [commit, dimensions, invalidate, names, partUnit, unit],
  );

  /**
   * Tab in a ONE-cell box (LINE-LENGTH-TAB): there is no next cell, so the
   * keyboard stays and the box says what it takes. What was typed so far is
   * remembered, so a second number typed after it is refused, not glued on.
   */
  const noteOneCellTab = (
    key: string,
    fields: readonly DrawDimensionField[],
    text: string,
  ) => {
    const only = fields[0];
    if (fields.length !== 1 || only === undefined) return;
    tabbed.current = { draft: key, text };
    setErrors({ draft: key, byKey: { [only.key]: oneValueMessage(only) } });
    invalidate();
  };

  /** The DOM's text for each cell (the browser owns it; see `ValueField`). */
  const readCells = useCallback(
    (fields: readonly DrawDimensionField[]) => (index: number) => {
      const field = fields[index];
      return field === undefined
        ? ""
        : (inputs.current.get(field.key)?.value ?? "");
    },
    [],
  );

  /**
   * Type anywhere to start dimensioning (FLOW-A1 for why this listens for the
   * whole session and reads the STORE rather than the render, and
   * `drawDimensionKeys.ts` for which keys are ours). Capture phase, so a key
   * the strip takes is stopped before any tool shortcut hears it.
   */
  useGlobalKeys(
    "sketch draw sizes",
    (event) => {
      // `useGlobalKeys` has already left a typing target's keys to it.
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const store = useSketchStore.getState();
      const live = store.drawDimension;
      // A TYPED shape's cells do not take the keyboard: the next keystrokes
      // are the next point's (TYPED-COORD-HIJACK). A click still reaches them.
      if (live?.typed === true) {
        buffered.current = null;
        return;
      }
      const sizing = live === null ? dragSizing(store) : null;
      if (live === null && sizing === null) {
        buffered.current = null;
        return;
      }
      const draftId = live !== null ? live.ids.join(",") : (sizing as string);
      const fields =
        live !== null
          ? live.fields
          : (liveSize(store.tool, store.pending, store.cursor)?.fields ?? []);
      const firstKey = fields[0]?.key;
      if (firstKey === undefined) return;
      // Cells in the DOM that belong to an EARLIER draft (the render has not
      // caught up with the shape just placed) are not this draft's cells.
      const cell =
        cellsDraft.current === draftId
          ? inputs.current.get(firstKey)
          : undefined;
      if (cell === undefined) {
        // Mid-drag, Enter with nothing typed is not ours: it means nothing.
        if (
          live === null &&
          event.key === "Enter" &&
          buffered.current?.draftId !== draftId
        ) {
          return;
        }
        // THE CELLS ARE NOT IN THE DOM YET. Hold the keys against this draft
        // and replay them in the commit that creates the cells.
        const outcome = bufferDrawKey(buffered.current, event.key, {
          draftId,
          fieldCount: fields.length,
          shiftKey: event.shiftKey,
          // A line's next segment does NOT own the keyboard outright: the
          // chain is open for as long as the tool is, and `r`, `c`, `d` must
          // still switch tools mid-chain. A digit or a capital starts its value.
          formula:
            (live === null && store.tool !== "line") || startsAName(event)
              ? "always"
              : "started",
        });
        if (outcome.kind === "ignored") return;
        event.preventDefault();
        event.stopPropagation();
        // The typing takes the keyboard: a toolbar button left focused by a
        // click would otherwise claim the Enter that applies it.
        const active = document.activeElement;
        if (active instanceof HTMLElement && active !== document.body) {
          active.blur();
        }
        if (live === null) setTypingIn(draftId);
        if (event.key === "Tab" && outcome.buffer.tabbedAt !== undefined) {
          noteOneCellTab(draftId, fields, outcome.buffer.tabbedAt);
        }
        if (outcome.buffer.apply) {
          // Enter applies IN THIS KEYDOWN, from the keys themselves, not when
          // the cells mount: the next keystroke must meet a store that has
          // already moved on (TYPED-POINT-RACE).
          const { buffer } = outcome;
          const applied = applyTexts(draftId, fields, (index) =>
            bufferedText(buffer, index),
          );
          // Refused: keep the text (not the Enter) for the cells to show.
          buffered.current = applied ? null : { ...buffer, apply: false };
          return;
        }
        buffered.current = outcome.buffer;
        return;
      }
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        applyTexts(draftId, fields, readCells(fields));
        return;
      }
      const opens =
        live === null && store.tool !== "line"
          ? startsAFormula(event.key)
          : startsANumber(event.key) || startsAName(event);
      if (!opens && event.key !== "Tab") return;
      // Focus DURING keydown and let the BROWSER deliver the character to the
      // newly-focused cell; inserting it by hand is what loses it (DIM-1).
      event.stopPropagation();
      if (event.key === "Tab") event.preventDefault();
      cell.focus();
    },
    { capture: true },
  );

  // Read by `placeDrawn` at the click, so it always sees the latest text.
  useEffect(() => {
    if (state === null || draftKey === null) return;
    typedSize = () => {
      if (liveDraftKey() !== draftKey) return null;
      const held = buffered.current;
      const read =
        cellsDraft.current === draftKey
          ? readCells(state.fields)
          : (index: number) =>
              held?.draftId === draftKey ? bufferedText(held, index) : "";
      if (state.fields.every((_, i) => read(i).trim() === "")) return null;
      if (!applyTexts(draftKey, state.fields, read)) return "refused";
      return state.armed ? "sized" : "placed";
    };
    return () => {
      typedSize = null;
    };
  });

  if (state === null) return null;

  const { from, to, fields } = state;
  const { off, at } = state.hang ?? { off: from, at: to };
  const cellErrors = errors.draft === draftKey ? errors.byKey : {};
  const firstError = fields
    .map((field) => cellErrors[field.key])
    .find((message) => message !== undefined);

  /**
   * Register a cell's node and, if keys were typed before it existed, put them
   * in (FLOW-A1). THE REPLAY LIVES IN THE REF CALLBACK, NOT IN AN EFFECT: the
   * cells are inside drei's `<Html>`, which portals them in a commit of its
   * own, so an effect of this component runs before the inputs exist.
   */
  const registerCell = (
    key: DrawDimensionKey,
    index: number,
    node: HTMLInputElement | null,
  ) => {
    if (node === null) {
      inputs.current.delete(key);
      return;
    }
    // A render that has not caught up with the store (the draft was applied,
    // dismissed or replaced since) mounts cells nobody may type into.
    if (liveDraftKey() !== draftKey) return;
    inputs.current.set(key, node);
    cellsDraft.current = draftKey;
    const held = buffered.current;
    // Typing that belongs to another shape is never replayed here.
    if (held?.draftId !== draftKey) return;
    const text = bufferedText(held, index);
    if (text !== "" || index === held.index) {
      replayText(node, text, index === held.index);
    }
    // Hold the buffer until every cell has had its turn.
    if (inputs.current.size < fields.length) return;
    buffered.current = null;
    invalidate();
  };

  const onKeyDown = (
    event: ReactKeyboardEvent<HTMLInputElement>,
    index: number,
  ) => {
    if (event.key === "Escape") {
      // The field's own Escape: abandon the typing, keep the shape (or the
      // drag), hand the canvas back with the tool still armed.
      event.stopPropagation();
      event.preventDefault();
      buffered.current = null;
      tabbed.current = null;
      setTexts(NO_TEXTS);
      setErrors({ draft: "", byKey: {} });
      if (armed) dismiss();
      else setTypingIn(null);
      event.currentTarget.blur();
      invalidate();
      return;
    }
    if (event.key === "Enter") {
      // Explicit, not an implicit form submission (a two-cell form swallows it).
      event.preventDefault();
      const cell = event.currentTarget;
      // Spend the cells on success: a focused dead cell would eat the next
      // keystrokes, which belong to the next shape (TYPED-POINT-RACE).
      if (applyTexts(draftKey, fields, readCells(fields))) cell.blur();
      return;
    }
    if (event.key !== "Tab") return;
    if (fields.length < 2) {
      // Never out of the box: the next focusable is a constraint glyph, and
      // the number typed next would be glued onto this one (LINE-LENGTH-TAB).
      event.preventDefault();
      noteOneCellTab(draftKey, fields, event.currentTarget.value);
      return;
    }
    const step = event.shiftKey ? -1 : 1;
    const next = fields[(index + step + fields.length) % fields.length];
    if (next === undefined) return;
    event.preventDefault();
    inputs.current.get(next.key)?.focus();
  };

  /**
   * The keyboard left a drawn shape's cells for something else on the page (a
   * tool, Save): what was typed is kept, as Enter would. Another window taking
   * the focus is not leaving.
   */
  const leaveCells = (next: EventTarget | null) => {
    if (!armed || draftKey === null || !document.hasFocus()) return;
    if ([...inputs.current.values()].some((node) => node === next)) return;
    if (liveDraftKey() !== draftKey) return;
    const read = readCells(fields);
    if (fields.every((_, i) => read(i).trim() === "")) return;
    applyTexts(draftKey, fields, read);
  };

  const textOf = (key: DrawDimensionKey) =>
    texts.draft === draftKey ? (texts.byKey[key] ?? "") : "";
  // A line's strip reads `L 450 mm │ ∠ 73°`: each cell carries its own unit
  // when they differ (SKETCH-LINE-ANGLE); otherwise the strip states it once.
  const lengthLabel = lengthUnitLabel(unit);
  const mixedUnits = fields.some((field) => field.kind === "angle");
  // A live size in fractions carries its marks; a cell to type in has none.
  const lengthUnit = editable ? lengthLabel : readoutUnit(unit, places);
  const unitOf = (field: DrawDimensionField) =>
    field.kind === "angle" ? "°" : lengthUnit;
  const readoutOf = (field: DrawDimensionField) =>
    field.kind === "angle"
      ? formatAngle(field.measured, { unitSuffix: false, maxFractionDigits: 2 })
      : sizeText(field.measured, unit, places);
  const spokenUnit = (field: DrawDimensionField) =>
    field.kind === "angle" ? "degrees" : lengthLabel;
  const reference = fields.find((f) => f.reference !== undefined)?.reference;
  return (
    <>
      {reference !== undefined ? (
        <AngleCallout from={from} to={to} reference={reference} basis={basis} />
      ) : null}
      <Html
        position={planeToWorld(basis, at)}
        zIndexRange={DIMENSION_TAG_Z_RANGE}
        style={{ pointerEvents: "none" }}
      >
        <div style={{ transform: tagTransform(off, at) }}>
          <div
            key={draftKey}
            role={editable ? "group" : undefined}
            data-testid="draw-dimensions"
            data-state={armed ? "armed" : typingLive ? "typing" : "live"}
            style={{ pointerEvents: armed ? "auto" : "none" }}
            aria-label={
              armed
                ? "Size of the shape you just drew"
                : typingLive
                  ? "Size of the shape you are drawing"
                  : undefined
            }
          >
            <DimensionTag unit={mixedUnits ? undefined : lengthUnit}>
              {fields.map((field, index) =>
                editable ? (
                  <ValueField
                    key={field.key}
                    tagWidth={6}
                    kind={field.kind === "angle" ? "angle" : "length"}
                    {...(mixedUnits ? { tagUnit: unitOf(field) } : {})}
                    label={field.label}
                    value={textOf(field.key)}
                    onValueChange={(text) => {
                      setTexts((prev) => ({
                        draft: draftKey,
                        byKey: {
                          ...(prev.draft === draftKey ? prev.byKey : {}),
                          [field.key]: text,
                        },
                      }));
                      // A one-cell box's Tab notice stays up while a second
                      // number is typed after it; replacing the text ends it.
                      const tab = tabbed.current;
                      const afterTab =
                        tab?.draft === draftKey && text.startsWith(tab.text);
                      if (tab !== null && !afterTab) tabbed.current = null;
                      // The refused text replayed into a new cell is no edit.
                      const edited = refused.current[index] !== text;
                      if (
                        cellErrors[field.key] !== undefined &&
                        !afterTab &&
                        edited
                      ) {
                        setErrors({ draft: "", byKey: {} });
                      }
                    }}
                    dimensions={dimensions}
                    error={cellErrors[field.key] ?? null}
                    placeholder={readoutOf(field)}
                    aria-label={`${field.name} in ${spokenUnit(field)}`}
                    data-testid={`draw-dimension-${field.key}`}
                    inputRef={(node: HTMLInputElement | null) =>
                      registerCell(field.key, index, node)
                    }
                    onFocus={() => focusCell(field.key)}
                    onBlur={(event) => {
                      focusCell(null);
                      leaveCells(event.relatedTarget);
                    }}
                    onKeyDown={(event) => onKeyDown(event, index)}
                  />
                ) : (
                  <DimensionTagCell
                    key={field.key}
                    label={field.label}
                    width={6}
                    readout={readoutOf(field)}
                    {...(mixedUnits ? { unit: unitOf(field) } : {})}
                  />
                ),
              )}
            </DimensionTag>
            {firstError !== undefined ? (
              <p
                className="mt-1 font-body text-2xs text-flag"
                role="alert"
                data-testid="draw-dimensions-error"
              >
                {firstError}
              </p>
            ) : editable ? (
              <p className="mt-1 font-body text-2xs text-gauge">
                {draft?.typed === true
                  ? // Typed points: the keyboard has moved on to the next point.
                    "Click a size to change it"
                  : reference !== undefined
                    ? `Angle from the ${angleReferenceName(reference)}, toward the pointer · Tab switches · Enter applies`
                    : fields.length > 1
                      ? "Number or parameter · Tab switches · Enter applies"
                      : // One value: say which (a line's box is its LENGTH,
                        // never an X / Y pair; LINE-LENGTH-TAB).
                        `${fields[0]?.name ?? "Size"} only · number or parameter · Enter applies`}
              </p>
            ) : null}
          </div>
        </div>
      </Html>
    </>
  );
}
