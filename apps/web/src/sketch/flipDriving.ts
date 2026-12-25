/** Driving to driven and back, without opening the dimension's editor. */
import { useParameterScopeStore } from "../features/fieldFormulas";
import { dimensionEditorTarget } from "./constraints";
import { liveReadouts } from "./liveReadouts";
import { useSketchStore } from "./store";

export function flipDriving(index: number): void {
  const state = useSketchStore.getState();
  const constraint = state.constraints[index];
  const target =
    constraint === undefined ? null : dimensionEditorTarget(constraint, index);
  if (target === null) return;
  // A driven dimension starts driving at the size it measures now, so nothing
  // moves; the number stored with it may be older than that.
  const measured = target.initialDriving
    ? undefined
    : liveReadouts(
        state,
        useParameterScopeStore.getState().parameters,
        "mm",
      ).readouts.get(index)?.value;
  state.editDimension(index);
  useSketchStore.getState().commitDimension({
    value: measured ?? target.initialValue,
    expression: null,
    name: target.initialName,
    driving: !target.initialDriving,
  });
}
