/** Which components are hidden, ghosted or isolated in the assembly workspace. */
import { useCallback, useMemo, useState } from "react";

import {
  EMPTY_VISIBILITY,
  hiddenInstanceCount,
  isolateInstance,
  isolatedInstanceId,
  showAllInstances,
  sharedMode,
  toggleInstanceHidden,
  withHidden,
  withVisibilityMode,
  type VisibilityMode,
  type VisibilityState,
} from "./instanceVisibility";

export function useInstanceVisibility(
  instances: readonly { id: string; name: string }[],
) {
  const [visibility, setVisibility] =
    useState<VisibilityState>(EMPTY_VISIBILITY);
  const instanceIds = useMemo(() => instances.map((i) => i.id), [instances]);
  const hiddenCount = hiddenInstanceCount(visibility, instanceIds);
  const isolatedId = isolatedInstanceId(visibility, instanceIds);
  const isolatedName =
    isolatedId === null
      ? null
      : (instances.find((i) => i.id === isolatedId)?.name ?? null);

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
      setVisibility((state) => isolateInstance(state, instanceIds, keep));
    },
    [instanceIds],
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
    setVisibility((state) => showAllInstances(state, instanceIds));
  }, [instanceIds]);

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
  };
}
