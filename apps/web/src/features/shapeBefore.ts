/**
 * THE SHAPE BEFORE A STEP (docs/design/timeline/README.md, "The shape before a
 * step"): what the view draws while the pointer rests on a step.
 *
 * The server cannot answer this yet, so {@link useShapeBefore} returns null.
 * Give {@link askShapeBefore} a request and everything around it is in place:
 * the rest before asking, dropping an answer that comes late, and on a long
 * part the faces the step made until its shape is there.
 */
import { useEffect, useState } from "react";

/** How long the pointer rests on a step before its shape is asked for. */
export const SHAPE_REST_MS = 150;
/** With more steps than this, the faces show first: a shape can take seconds. */
export const FACES_FIRST_ABOVE = 100;

export interface ShapeBefore {
  /** Mesh of the part before the step; null when there was nothing yet. */
  beforeMeshId: string | null;
  /** Meshes of what the step put on and took off. */
  addedMeshId: string | null;
  cutMeshId: string | null;
}

/** What to draw for the step: its faces tinted for now, or its shape. */
export type ShapeBeforeView =
  | { kind: "faces"; featureId: string }
  | { kind: "shape"; featureId: string; shape: ShapeBefore };

export type AskShapeBefore = (
  featureId: string,
  signal: AbortSignal,
) => Promise<ShapeBefore>;

/** The request for it, or null while the server has none. */
export const askShapeBefore: AskShapeBefore | null = null;

export interface ShapeBeforePart {
  /** How many steps the part has. */
  steps: number;
  /** The version of the part the step is in; another one asks again. */
  version: number | null;
}

export function useShapeBefore(
  featureId: string | null,
  { steps, version }: ShapeBeforePart,
  ask: AskShapeBefore | null = askShapeBefore,
): ShapeBeforeView | null {
  const [view, setView] = useState<
    (ShapeBeforeView & { version: number | null }) | null
  >(null);
  const facesFirst = steps > FACES_FIRST_ABOVE;
  useEffect(() => {
    if (featureId === null || ask === null) return;
    const leave = new AbortController();
    const rest = setTimeout(() => {
      if (facesFirst) setView({ kind: "faces", featureId, version });
      ask(featureId, leave.signal).then(
        (shape) => {
          if (!leave.signal.aborted)
            setView({ kind: "shape", featureId, shape, version });
        },
        // No shape is no outline: the card already says what the step does.
        () => {
          if (!leave.signal.aborted) setView(null);
        },
      );
    }, SHAPE_REST_MS);
    return () => {
      clearTimeout(rest);
      leave.abort();
      setView(null);
    };
  }, [featureId, version, facesFirst, ask]);
  // In the same frame as the pointer moves on, before the effect has run.
  return view?.featureId === featureId && view.version === version
    ? view
    : null;
}
