/**
 * Asks the geometry service, as each dimension or relation is added, whether
 * it over-defines the sketch (SKETCH-OVERDEFINE). Runs beside the save loop
 * and never holds it: the check reads the sketch, it does not change it.
 */
import { useEffect, useRef } from "react";

import { checkSketch } from "../api/sketchEdit";
import { useParameterScopeStore } from "../features/fieldFormulas";
import { useDocumentLengthUnit } from "../units/documentUnit";
import { liveReadouts, useLiveReadouts } from "./liveReadouts";
import { checkableConstraints, useOverDefinedStore } from "./overDefined";
import { authored } from "./readouts";
import { useSketchStore } from "./store";

export function useOverDefinedCheck(): void {
  const drawing = useSketchStore((state) => state.mode === "draw");
  const revision = useSketchStore((state) => state.revision);
  // A formula the browser cannot read waits for the solve: a number from
  // before the edit would call a sound sketch a conflict.
  const { settled } = useLiveReadouts();
  const unit = useDocumentLengthUnit();
  /** Every constraint this session has already judged: undo asks nothing. */
  const seen = useRef(new Set<string>());
  /** The sketch as opened has been judged; anything after it is an edit. */
  const opened = useRef(false);
  /** The last check found something, so the next edit must be judged too. */
  const sick = useRef(false);
  /** The revision already answered for: one question per edit. */
  const judged = useRef<number | null>(null);

  useEffect(() => {
    const { setFound } = useOverDefinedStore.getState();
    if (!drawing) {
      seen.current = new Set();
      opened.current = false;
      sick.current = false;
      judged.current = null;
      setFound(null);
      return;
    }
    if (!settled || judged.current === revision) return;
    const state = useSketchStore.getState();
    const { entities, constraints, past } = state;
    const edited = past.at(-1)?.constraints.length === constraints.length;
    const known = seen.current;
    if (constraints.length === 0) opened.current = true;
    const opening = !opened.current;
    const fresh = constraints.flatMap((constraint, index) =>
      known.has(authored(constraint)) ? [] : [index],
    );
    if (fresh.length === 0 && !sick.current) return;
    // Judged from here on, whatever the answer: a reply that arrives after the
    // next edit is dropped, and that edit must then be checked itself.
    sick.current = true;
    let live = true;
    void checkSketch({
      entities,
      constraints: checkableConstraints(
        constraints,
        liveReadouts(state, useParameterScopeStore.getState().parameters, unit)
          .readouts,
      ),
    })
      .then((result) => {
        if (!live) return;
        judged.current = revision;
        for (const constraint of constraints) known.add(authored(constraint));
        opened.current = true;
        const classification = result.classification ?? null;
        sick.current = classification !== null;
        if (classification === null || result.constraints.length === 0) {
          setFound(null);
          return;
        }
        const added = result.constraints.filter((i) => fresh.includes(i));
        setFound({
          revision,
          classification,
          group: result.constraints,
          added: opening ? null : (added.at(-1) ?? null),
          edited,
          // Opening a sketch that is already like this flags it, quietly; so
          // does an unrelated edit after "leave it".
          asking:
            !opening && (added.length > 0 || classification === "conflicting"),
        });
      })
      .catch(() => {
        // The save loop reports a service that is down or a sketch it refuses
        // (an unknown name in a formula). Not knowing is not over-defined.
        if (live) setFound(null);
      });
    return () => {
      live = false;
    };
  }, [drawing, revision, settled, unit]);
}
