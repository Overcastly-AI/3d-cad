/**
 * THE SELECTION FILTER BAR — SolidWorks' filter toolbar, Fusion's selection
 * filter: one toggle per kind of entity the armed command accepts, seated at
 * the top of the viewport (Fusion's filter sits in its top toolbar) and only
 * while a pick is armed. Off means a click in the
 * viewport will not take that kind (and the viewport stops pre-highlighting
 * it). The command sets the scope; see `viewport/selectionFilter.ts`.
 *
 * NOT declared as `data-viewport-chrome`, on purpose: a fit reserves a strip
 * for everything that is, so a bar that comes and goes with the pick made the
 * next fit (hiding a body fires one) shift the model under the cursor mid-pick.
 */
import {
  FilterBodiesIcon,
  FilterEdgesIcon,
  FilterFacesIcon,
  FilterVerticesIcon,
  ToolButton,
} from "@loft/design";
import type { ReactNode } from "react";

import {
  FILTER_KEYS,
  PICK_KINDS,
  useSelectionFilterStore,
  type PickKind,
} from "../viewport/selectionFilter";

const KIND: Record<PickKind, { label: string; icon: ReactNode }> = {
  faces: { label: "Faces", icon: <FilterFacesIcon /> },
  edges: { label: "Edges", icon: <FilterEdgesIcon /> },
  vertices: { label: "Vertices", icon: <FilterVerticesIcon /> },
  bodies: { label: "Bodies", icon: <FilterBodiesIcon /> },
};

export function SelectionFilterBar() {
  const scope = useSelectionFilterStore((s) => s.scope);
  const on = useSelectionFilterStore((s) => s.on);
  const toggle = useSelectionFilterStore((s) => s.toggle);
  // One kind is not a choice: a filter that can only switch the pick off is
  // not worth the pixels over the model.
  if (scope === null || scope.accepts.length < 2) return null;
  return (
    <div
      data-testid="selection-filter"
      role="toolbar"
      aria-label="Selection filter"
      className="absolute top-3 left-1/2 flex -translate-x-1/2 items-stretch border border-hairline bg-anvil shadow-float"
    >
      {PICK_KINDS.filter((kind) => scope.accepts.includes(kind)).map((kind) => {
        const key = scope.keys ? FILTER_KEYS[kind]?.toUpperCase() : undefined;
        return (
          <ToolButton
            key={kind}
            icon={KIND[kind].icon}
            label={`${KIND[kind].label} filter`}
            shortcut={key}
            tooltipSide="top"
            active={on[kind]}
            data-testid={`selection-filter-${kind}`}
            onClick={() => toggle(kind)}
          />
        );
      })}
    </div>
  );
}
