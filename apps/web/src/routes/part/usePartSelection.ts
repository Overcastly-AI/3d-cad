/**
 * What the right panel is about, and what it can do with it. Escape at rest
 * selects nothing again, as it does in Fusion.
 */
import { useMemo } from "react";

import type { FeatureResponse, OverlayFace } from "../../api/parts";
import type { BodyInfo } from "../../features/bodies";
import { isPickableFace } from "../../features/face";
import { usePartBrowserStore } from "../../features/partBrowserStore";
import { partSubject } from "../../features/partSubject";
import { usePreselectStore } from "../../features/preselect";
import { useGlobalKeys } from "../../lib/modalGate";
import type { SketchMode } from "../../sketch/store";
import type { SketchEntry } from "./useSketchEntry";

export function usePartSelection({
  mode,
  editorOpen,
  measuring,
  pickerOpen,
  features,
  bodies,
  selectedFeatureId,
  setSelectedFeatureId,
  faces,
  select,
  edit,
  sketchOn,
  hole,
}: {
  mode: SketchMode;
  editorOpen: boolean;
  measuring: boolean;
  /** The material picker is open: Escape is its own. */
  pickerOpen: boolean;
  features: readonly FeatureResponse[];
  bodies: readonly BodyInfo[];
  selectedFeatureId: string | null;
  setSelectedFeatureId: (id: string | null) => void;
  faces: readonly OverlayFace[];
  select: (feature: FeatureResponse) => void;
  edit: (feature: FeatureResponse) => void;
  sketchOn: SketchEntry["acceptSketchProposal"];
  hole: () => void;
}) {
  const pickedBody = usePartBrowserStore((state) => state.pickedBody);
  const commandOpen = mode !== "off" || editorOpen;
  const subject = useMemo(
    () =>
      partSubject({
        features,
        bodies,
        selectedFeatureId,
        pickedBody,
        faces,
        commandOpen,
      }),
    [features, bodies, selectedFeatureId, pickedBody, faces, commandOpen],
  );
  const clear = () => {
    usePartBrowserStore.getState().pickBody(null);
    usePreselectStore.getState().clear();
    setSelectedFeatureId(null);
  };
  useGlobalKeys(
    "clear the selection",
    subject.is !== "part" && !measuring && !pickerOpen
      ? (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          clear();
        }
      : null,
  );
  return {
    subject,
    clear,
    select,
    edit,
    sketchOn: (face: OverlayFace) => {
      if (isPickableFace(face)) sketchOn(face);
    },
    hole,
  };
}

export type PartSelection = ReturnType<typeof usePartSelection>;
