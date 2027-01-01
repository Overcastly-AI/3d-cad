/**
 * THE SHAPE BEFORE A STEP (docs/design/timeline/README.md, "The shape before a
 * step"): while the pointer rests on a step of the timeline, the view shows the
 * part before it and what the step added and cut. A read, and a display only:
 * the stop, the camera and the part stay as they are.
 *
 * The strip says which step; {@link useStepShapeStore} holds what is drawn, for
 * the card and for `viewport/StepShapeLayer`. Whatever goes wrong (a busy
 * server, a step deleted meanwhile, a mesh that is gone) draws nothing: the
 * card's words are already there.
 */
import { useEffect } from "react";
import type { BufferGeometry } from "three";
import { create } from "zustand";

import { GeometryBusyError } from "../api/geometryBusy";
import { fetchBodyMesh } from "../api/mesh";
import { fetchStepShape, type StepShape } from "../api/stepShape";
import { parseGlbGeometry } from "../viewport/glbGeometry";

/** How long the pointer rests on a step before its shape is asked for. */
export const SHAPE_REST_MS = 150;
/** Shapes this browser keeps. */
export const SHAPES_KEPT = 20;

export interface ShapeBefore {
  partId: string;
  featureId: string;
  answer: StepShape;
  /** The part before the step; null when there was no body yet. */
  before: BufferGeometry | null;
  added: BufferGeometry | null;
  removed: BufferGeometry | null;
  /** The faces it made, while what it added and cut is not there. */
  faces: BufferGeometry | null;
  /** The step is one that cuts, which its faces alone do not say. */
  cuts: boolean;
}

export const useStepShapeStore = create<{ shown: ShapeBefore | null }>(() => ({
  shown: null,
}));

/** The step pointed at, in the part as it is stored now. */
export interface PointedStep {
  partId: string;
  featureId: string;
  version: number;
  /** Its links' values (`linkValues`), which change without a new version. */
  links: string | null;
  cuts: boolean;
}

/** The two requests, which a test answers by hand. */
export interface ShapeSource {
  ask: (
    step: PointedStep,
    solids: boolean,
    signal: AbortSignal,
  ) => Promise<StepShape>;
  mesh: (id: string, signal: AbortSignal) => Promise<BufferGeometry | null>;
}

const SERVER: ShapeSource = {
  ask: ({ partId, featureId }, solids, signal) =>
    fetchStepShape(partId, featureId, solids, signal),
  mesh: async (id, signal) =>
    parseGlbGeometry(await fetchBodyMesh(id, undefined, signal)),
};

/** Final shapes, the last used at the end. The layer frees what it uploads. */
const kept = new Map<string, { shape: ShapeBefore; links: string | null }>();

function keep(key: string, shape: ShapeBefore, links: string | null): void {
  kept.delete(key);
  kept.set(key, { shape, links });
  for (const old of kept.keys()) {
    if (kept.size <= SHAPES_KEPT) break;
    kept.delete(old);
  }
}

export function forgetShapes(): void {
  kept.clear();
}

/**
 * Forget a part's shapes from other link values than it has now, as its builds
 * are (`routes/part/rebuild`): one may have been made with newer values than
 * the part was read with, so a link that moves back is asked for again.
 */
export function useForgetMovedShapes(
  partId: string | undefined,
  links: string | null,
): void {
  useEffect(() => {
    for (const [key, { shape, links: madeWith }] of kept)
      if (shape.partId === partId && madeWith !== links) kept.delete(key);
  }, [partId, links]);
}

const waitFor = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      resolve();
    });
  });

/** Ask, and once more when the server had no idle moment. */
async function askTwice(
  source: ShapeSource,
  step: PointedStep,
  solids: boolean,
  signal: AbortSignal,
): Promise<StepShape> {
  try {
    return await source.ask(step, solids, signal);
  } catch (error) {
    if (!(error instanceof GeometryBusyError)) throw error;
    await waitFor(error.retryAfterMs, signal);
    signal.throwIfAborted();
    return source.ask(step, solids, signal);
  }
}

async function draw(
  source: ShapeSource,
  step: PointedStep,
  signal: AbortSignal,
  show: (shape: ShapeBefore) => void,
): Promise<void> {
  const { partId, featureId, version, links, cuts } = step;
  const key = `${partId}/${featureId}/${version}/${links ?? ""}`;
  const known = kept.get(key);
  if (known !== undefined) {
    keep(key, known.shape, links);
    show(known.shape);
    return;
  }
  for (const solids of [false, true]) {
    const answer = await askTwice(source, step, solids, signal);
    // An answer about another version of the part would be a wrong picture.
    if (signal.aborted || answer.tree_version !== version) return;
    const ready = answer.solids === "ready";
    const mesh = (id: string | null | undefined) =>
      id == null ? null : source.mesh(id, signal);
    const [before, added, removed, faces] = await Promise.all([
      mesh(answer.before_mesh_id),
      mesh(answer.added_mesh_id),
      mesh(answer.removed_mesh_id),
      ready ? null : mesh(answer.faces_mesh_id),
    ]);
    const shape: ShapeBefore = {
      partId,
      featureId,
      answer,
      before,
      added,
      removed,
      faces,
      cuts,
    };
    if (signal.aborted) return;
    // With nothing to draw, the part stays as it is.
    if ((before ?? added ?? removed ?? faces) === null) return;
    show(shape);
    if (answer.solids !== "later") {
      keep(key, shape, links);
      return;
    }
  }
}

/**
 * Draw the shape before `step` once the pointer has rested on it; null draws
 * nothing, at once, and gives up what was asked for.
 */
export function useShapeBefore(
  step: PointedStep | null,
  source: ShapeSource = SERVER,
): void {
  const { partId, featureId, version, links = null, cuts = false } = step ?? {};
  useEffect(() => {
    if (
      partId === undefined ||
      featureId === undefined ||
      version === undefined
    )
      return;
    const leave = new AbortController();
    const rest = setTimeout(() => {
      draw(
        source,
        { partId, featureId, version, links, cuts },
        leave.signal,
        (shown) => useStepShapeStore.setState({ shown }),
      ).catch(() => undefined);
    }, SHAPE_REST_MS);
    return () => {
      clearTimeout(rest);
      leave.abort();
      useStepShapeStore.setState({ shown: null });
    };
  }, [partId, featureId, version, links, cuts, source]);
}
