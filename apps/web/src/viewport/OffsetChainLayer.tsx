/**
 * THE OFFSET TOOL IN THE VIEWPORT (SKETCH-OFFSET-CHAIN): the panel a click
 * opens, its live preview, and the distance label every committed offset
 * wears.
 *
 * SolidWorks' Offset Entities with "Select chain" on, Fusion 360's Offset: the
 * click names a curve and the chain joined to it is offset. The panel takes a
 * distance (the driving dimension) and a side (Flip); every change asks the
 * geometry service for the offset (`/sketch/offset-chain`), drawn as dashed
 * brass ink, so what Enter commits is what was on screen. A committed offset
 * shows its distance between the chain and its copy; clicking it re-opens the
 * panel on that offset (distance and side), and a sick offset wears a hazard.
 */
import { carpenterHint } from "../units/length";
import { exactLengths } from "../lib/format";
import {
  readoutUnit,
  HazardIcon,
  lengthUnitLabel,
  NumberField,
  Panel,
  parseLength,
  SketchGlyph,
} from "@loft/design";
import { sketch } from "@loft/design/tokens";
import { Html } from "@react-three/drei";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { offsetChain, SketchEditError } from "../api/sketchEdit";
import { useCommandEnter, useValueTyping } from "../lib/commandKeys";
import { formatSketchLength } from "../sketch/constraints";
import { entityAnchor, entitySegmentPositions } from "../sketch/geometry";
import {
  commitOffset,
  editOffset,
  isOffset,
  OFFSET_SICK_TEXT,
  offsetGlyphAnchor,
  offsetNote,
  sickOffsets,
  type ChainOffsetResult,
} from "../sketch/offsetChain";
import { useOffsetStatusStore } from "../sketch/offsetStatus";
import { planeToWorld, type PlaneBasis } from "../sketch/plane";
import { isProjected } from "../sketch/project";
import { useSketchStore } from "../sketch/store";
import type { SketchEntity } from "../sketch/tools";
import {
  useReadoutUnits,
  useDocumentLengthUnit,
  useHeldUnit,
} from "../units/documentUnit";
import { storedLengthInput, storedLengthMm } from "../features/storedNumber";
import { InkSegments } from "./sketchInk";

/** Under the HUD strips, with the other sketch annotations. */
const Z_RANGE: [number, number] = [20, 0];

/** The distance a fresh offset opens with (mm): a typical wall or lip. */
const DEFAULT_OFFSET_MM = 1;

/** Ask for a preview this long after the last keystroke (ms). */
const PREVIEW_DEBOUNCE_MS = 120;

export function OffsetChainLayer({ basis }: { basis: PlaneBasis }) {
  return (
    <>
      <OffsetPanel basis={basis} />
      <OffsetLabels basis={basis} />
    </>
  );
}

function OffsetPanel({ basis }: { basis: PlaneBasis }) {
  const draft = useSketchStore((state) => state.offsetDraft);
  const entities = useSketchStore((state) => state.entities);
  const constraints = useSketchStore((state) => state.constraints);
  const cancel = useSketchStore((state) => state.cancelOffset);
  const apply = useSketchStore((state) => state.applyOffsetResult);
  const removeConstraint = useSketchStore((state) => state.removeConstraint);

  const editing =
    draft?.edit === undefined ? null : (constraints[draft.edit] ?? null);
  const existing = editing !== null && isOffset(editing) ? editing : null;
  const startMm = existing?.value_mm ?? DEFAULT_OFFSET_MM;
  const key =
    draft === null ? null : `${draft.target}:${String(draft.edit ?? "new")}`;
  const unit = useHeldUnit(useDocumentLengthUnit(), key);

  const [text, setText] = useState("");
  const [flip, setFlip] = useState(false);
  const [baseConstruction, setBaseConstruction] = useState(false);
  /** The last preview, with the distance and side it was built at. */
  const [preview, setPreview] = useState<Built | null>(null);
  const [failure, setError] = useState<string | null>(null);
  // A projected curve is a coarse first draw until the solve that fits it
  // lands; an offset refused over that draw is asked for again then.
  const settling = useSketchStore(awaitsProjection);
  const error = settling ? null : failure;

  // A new panel (another curve, or another offset to edit) starts afresh.
  useEffect(() => {
    if (key === null) return;
    setText(storedLengthInput(startMm, unit));
    setFlip(existing?.flip ?? false);
    setBaseConstruction(false);
    setPreview(null);
    setError(null);
    // Only a new panel resets the fields, never a re-render of this one.
  }, [key]);

  const distance = storedLengthMm(text, unit, existing?.value_mm, parseLength);
  const valid = distance !== null && distance > 0;

  // The live preview of a NEW offset; an edit re-solves on commit instead.
  useEffect(() => {
    if (draft === null || existing !== null || !valid) {
      setPreview(null);
      return;
    }
    let live = true;
    const timer = window.setTimeout(() => {
      build(entities, draft.target, distance, flip)
        .then((built) => {
          if (!live) return;
          setPreview(built);
          setError(null);
        })
        .catch((reason: unknown) => {
          if (!live) return;
          setPreview(null);
          setError(
            reason instanceof SketchEditError
              ? reason.message
              : "The offset could not be built.",
          );
        });
    }, PREVIEW_DEBOUNCE_MS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [draft, existing, valid, distance, flip, entities]);

  const ink = useMemo(
    () =>
      preview === null
        ? new Float32Array()
        : entitySegmentPositions(
            preview.result.entities as typeof entities,
            basis,
          ),
    [preview, basis],
  );

  // Enter is Add offset from the canvas too, and a number typed there is the
  // distance (`lib/commandKeys`).
  const commitRef = useRef<(() => void) | null>(null);
  useCommandEnter(draft === null ? null : "the sketch offset", () =>
    commitRef.current?.(),
  );
  useValueTyping(draft !== null);

  const seed =
    draft === null ? undefined : entities.find((e) => e.id === draft.target);
  if (draft === null || seed === undefined) return null;
  const anchor = entityAnchor(seed);

  const commit = () => {
    if (!valid) return;
    if (existing !== null && draft.edit !== undefined) {
      if (distance === existing.value_mm && flip === (existing.flip ?? false)) {
        cancel();
        return;
      }
      apply(
        entities,
        editOffset(constraints, draft.edit, distance, flip),
        "Offset updated.",
      );
      return;
    }
    // Commit exactly what this distance and side give: the preview when it
    // was built at them, else the same request now (Enter typed fast).
    const current =
      preview !== null && preview.distance === distance && preview.flip === flip
        ? Promise.resolve(preview)
        : build(entities, draft.target, distance, flip);
    void current
      .then(({ result }) => {
        const state = useSketchStore.getState();
        if (state.offsetDraft !== draft) return;
        const next = commitOffset(
          state.entities,
          state.constraints,
          result,
          baseConstruction,
        );
        apply(
          next.entities,
          next.constraints,
          offsetNote(result.entities.length),
        );
      })
      .catch((reason: unknown) =>
        setError(
          reason instanceof SketchEditError
            ? reason.message
            : "The offset could not be built.",
        ),
      );
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    commit();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      cancel();
    }
  };
  const count =
    existing?.entities.length ?? preview?.result.entities.length ?? 0;
  const ready = valid && (existing !== null || failure === null);
  commitRef.current = ready ? commit : null;

  return (
    <>
      <InkSegments positions={ink} color={sketch.preview} dashed onTop />
      <Html position={planeToWorld(basis, anchor)} center zIndexRange={Z_RANGE}>
        <Panel
          className="w-[13rem] p-2"
          data-testid="offset-editor"
          data-command-surface=""
        >
          <form onSubmit={onSubmit}>
            <NumberField
              key={key ?? ""}
              label="Offset"
              unit={lengthUnitLabel(unit)}
              value={text}
              hint={carpenterHint(text, unit)}
              error={valid ? null : "Enter a distance above 0."}
              onChange={(event) => setText(event.target.value)}
              onKeyDown={onKeyDown}
              autoFocus
              onFocus={(event) => event.target.select()}
              data-testid="offset-input"
              aria-label={`Offset distance (${lengthUnitLabel(unit)})`}
            />
            {existing === null ? (
              <label className="mt-1 flex items-center gap-2 font-body text-2xs text-gauge">
                <input
                  type="checkbox"
                  checked={baseConstruction}
                  onChange={(event) =>
                    setBaseConstruction(event.target.checked)
                  }
                  data-testid="offset-base-construction"
                />
                Make the chain construction
              </label>
            ) : null}
            <p
              className="mt-1 font-body text-2xs text-gauge"
              data-testid="offset-status"
            >
              {error !== null ? (
                <span className="text-flag">{error}</span>
              ) : count > 0 ? (
                `${count} ${count === 1 ? "curve" : "curves"} · follows the chain`
              ) : (
                "Offsetting the chain…"
              )}
            </p>
            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="submit"
                className="font-display text-2xs uppercase tracking-[0.14em] text-brass hover:text-brass-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:opacity-50"
                disabled={!ready}
                data-testid="offset-apply"
              >
                {existing !== null ? "Update" : "Add offset"}
              </button>
              <button
                type="button"
                aria-pressed={flip}
                className="font-display text-2xs uppercase tracking-[0.14em] text-gauge hover:text-mist aria-pressed:text-mist focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                data-testid="offset-flip"
                onClick={() => setFlip((on) => !on)}
              >
                Flip side
              </button>
              {existing !== null && draft.edit !== undefined ? (
                <button
                  type="button"
                  className="font-display text-2xs uppercase tracking-[0.14em] text-gauge hover:text-flag focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                  data-testid="offset-unlink"
                  title="Keep the curves where they are, no longer following the chain"
                  onClick={() => {
                    removeConstraint(draft.edit as number);
                    cancel();
                  }}
                >
                  Unlink
                </button>
              ) : null}
            </div>
          </form>
        </Panel>
      </Html>
    </>
  );
}

/** Whether a projected curve still waits for the solve that fits it. */
function awaitsProjection(state: {
  revision: number;
  solveRevision: number | null;
  entities: readonly SketchEntity[];
}): boolean {
  return (
    state.solveRevision !== state.revision &&
    state.entities.some((e) => e.kind === "spline" && isProjected(e))
  );
}

/** A preview: the service's offset and what it was asked for. */
interface Built {
  result: ChainOffsetResult;
  distance: number;
  flip: boolean;
}

/** Ask the geometry service for the offset of the chain at `seed`. */
async function build(
  entities: Parameters<typeof offsetChain>[0]["entities"],
  seed: string,
  distance: number,
  flip: boolean,
): Promise<Built> {
  const result = await offsetChain({
    entities,
    seed,
    chain: true,
    distance_mm: distance,
    flip,
  });
  return { result, distance, flip };
}

/** Each committed offset's distance, and a hazard when it is sick. */
function OffsetLabels({ basis }: { basis: PlaneBasis }) {
  const { unit, places } = useReadoutUnits();
  const shown = (mm: number) => formatSketchLength(mm, unit, places);
  const entities = useSketchStore((state) => state.entities);
  const constraints = useSketchStore((state) => state.constraints);
  const draft = useSketchStore((state) => state.offsetDraft);
  const statuses = useOffsetStatusStore((state) => state.statuses);
  const labels = useMemo(() => {
    const sick = sickOffsets(statuses);
    return constraints.flatMap((constraint, index) => {
      if (!isOffset(constraint)) return [];
      const at = offsetGlyphAnchor(constraint, entities);
      if (at === null) return [];
      const first = constraint.source[0] ?? "";
      return [{ index, at, first, constraint, sick: sick.get(index) }];
    });
  }, [constraints, entities, statuses]);
  return (
    <>
      {labels.map(({ index, at, first, constraint, sick }) =>
        draft?.edit === index ? null : (
          <Html
            key={index}
            position={planeToWorld(basis, at)}
            center
            zIndexRange={Z_RANGE}
          >
            <span className="flex items-center gap-1">
              <SketchGlyph
                tone={sick === undefined ? "accent" : "flag"}
                data-testid={`offset-glyph-${index}`}
                data-kind="offset"
                aria-label={`Offset ${`${shown(constraint.value_mm)} ${readoutUnit(unit, places)}`.trim()} — edit`}
                title={exactLengths([constraint.value_mm], unit, places)}
                onClick={() =>
                  useSketchStore.setState({
                    offsetDraft: { target: first, edit: index },
                    selection: [],
                    hint: null,
                  })
                }
              >
                {shown(constraint.value_mm)}
              </SketchGlyph>
              {sick === undefined ? null : (
                <span
                  role="img"
                  data-testid="offset-sick"
                  data-reason={sick}
                  aria-label={`Offset lost: ${OFFSET_SICK_TEXT[sick]}`}
                  title={OFFSET_SICK_TEXT[sick]}
                  className="block cursor-help"
                  style={{ color: sketch.projectedSickInk }}
                >
                  <HazardIcon size={14} />
                </span>
              )}
            </span>
          </Html>
        ),
      )}
    </>
  );
}
