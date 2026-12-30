/** Which components are hidden, ghosted or isolated in the assembly workspace. */
import { useCallback, useMemo, useState } from "react";

import type { InnerPart, InnerParts } from "../assembly/innerParts";
import {
  EMPTY_VISIBILITY,
  hiddenInstanceCount,
  insideMode,
  isolatedInstanceId,
  isolateInstance,
  showAllInstances,
  sharedMode,
  toggleInstanceHidden,
  visibilityModeOf,
  withHidden,
  withInsideMode,
  withVisibilityMode,
  type VisibilityMode,
  type VisibilityState,
} from "./instanceVisibility";

/** The only thing in view, when that is one component or one inside it. */
function onlyShown(
  state: VisibilityState,
  instances: readonly { id: string; name: string }[],
  inner: InnerParts,
): string | null {
  const alone = isolatedInstanceId(
    state,
    instances.map(({ id }) => id),
  );
  const only =
    instances.length === 1
      ? instances[0]
      : instances.find(({ id }) => id === alone);
  if (only === undefined) return null;
  const parts = inner.drawn([only.id]);
  const drawn = parts.filter(
    (id) => insideMode(state, only.id, id) !== "hidden",
  );
  if (drawn.length === parts.length)
    return instances.length > 1 ? only.name : null;
  const part = inner.holding(only.id, drawn);
  return part === null ? null : `${part.owner.fullName} / ${part.name}`;
}

export function useInstanceVisibility(
  instances: readonly { id: string; name: string }[],
  inner: InnerParts,
) {
  const [visibility, setVisibility] =
    useState<VisibilityState>(EMPTY_VISIBILITY);
  const instanceIds = useMemo(() => instances.map((i) => i.id), [instances]);
  const hiddenCount =
    hiddenInstanceCount(visibility, instanceIds) +
    instanceIds
      .filter((id) => visibilityModeOf(visibility, id) !== "hidden")
      .reduce(
        (sum, id) => sum + hiddenInstanceCount(visibility, inner.drawn([id])),
        0,
      );
  const isolatedName = useMemo(
    () => onlyShown(visibility, instances, inner),
    [visibility, instances, inner],
  );

  const toggleVisibility = useCallback((instanceId: string) => {
    setVisibility((state) => toggleInstanceHidden(state, instanceId));
  }, []);
  const setVisibilityMode = useCallback(
    (instanceId: string, mode: VisibilityMode) => {
      setVisibility((state) => withVisibilityMode(state, instanceId, mode));
    },
    [],
  );
  const isolate = useCallback(
    (keep: string | readonly string[]) => {
      const kept = typeof keep === "string" ? [keep] : keep;
      // Whole: what was hidden inside is shown again.
      const inside = kept.flatMap((id) => inner.drawn([id]));
      setVisibility((state) =>
        isolateInstance(
          state,
          [...instanceIds, ...inside],
          [...kept, ...inside],
        ),
      );
    },
    [instanceIds, inner],
  );
  /** The eye of a row that stands for several. */
  const toggleSeveral = useCallback((ids: readonly string[]) => {
    setVisibility((state) =>
      withHidden(state, ids, sharedMode(state, ids) !== "hidden"),
    );
  }, []);
  const setModeOfSeveral = useCallback(
    (ids: readonly string[], mode: VisibilityMode) => {
      setVisibility((state) =>
        ids.reduce((next, id) => withVisibilityMode(next, id, mode), state),
      );
    },
    [],
  );
  const showAll = useCallback(() => {
    setVisibility((state) => showAllInstances(state, Object.keys(state)));
  }, []);

  // --- A component inside a sub-assembly -----------------------------------

  const modeInside = (part: InnerPart): VisibilityMode => {
    const modes = new Set(
      inner
        .drawn(part.path)
        .map((id) => insideMode(visibility, part.componentId, id)),
    );
    const [only] = modes;
    if (only === undefined)
      return visibilityModeOf(visibility, part.componentId);
    return modes.size === 1 ? only : "solid";
  };
  const wholeOf = (part: InnerPart) => ({
    id: part.componentId,
    parts: inner.drawn([part.componentId]),
  });
  const setModeInside = (part: InnerPart, mode: VisibilityMode) =>
    setVisibility((state) =>
      withInsideMode(state, wholeOf(part), inner.drawn(part.path), mode),
    );
  const toggleInside = (part: InnerPart) => {
    const change = modeInside(part) === "hidden" ? "show" : "hidden";
    setVisibility((state) =>
      withInsideMode(state, wholeOf(part), inner.drawn(part.path), change),
    );
  };
  const isolateInside = (part: InnerPart) => {
    const kept = inner.drawn(part.path);
    if (kept.length === 0) return;
    setVisibility((state) => {
      const alone = isolateInstance(
        state,
        [...instanceIds, ...wholeOf(part).parts],
        [part.componentId, ...kept],
      );
      // In one step more, so that a component whose every part is kept is
      // simply shown.
      return withInsideMode(alone, wholeOf(part), kept, "solid");
    });
  };

  return {
    visibility,
    hiddenCount,
    isolatedName,
    toggleVisibility,
    setVisibilityMode,
    isolate,
    toggleSeveral,
    setModeOfSeveral,
    showAll,
    modeInside,
    setModeInside,
    toggleInside,
    isolateInside,
  };
}
