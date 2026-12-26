/**
 * What the right panel is about, and what it can do with it. Escape at rest
 * selects nothing again, as it does in Fusion.
 */
import { useMemo } from "react";

import type { FeatureResponse, OverlayFace } from "../../api/parts";
import type { BodyInfo } from "../../features/bodies";
import { isPickableFace } from "../../features/face";
import { usePartBrowserStore } from "../../features/partBrowserStore";
import { makerOf, partSubject } from "../../features/partSubject";
import { useGlobalKeys } from "../../lib/modalGate";
import type { SketchMode } from "../../sketch/store";
import type { MadeFaces } from "./usePickOverlays";
import type { SketchEntry } from "./useSketchEntry";
import type { useSelectedFaces } from "./useSelectedFaces";

export function usePartSelection({
  mode,
  editorOpen,
  measuring,
  pickerOpen,
  features,
  bodies,
  selectedFeatureId,
  selectedFaces,
  madeFaces,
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
  selectedFaces: ReturnType<typeof useSelectedFaces>;
  madeFaces: MadeFaces;
  select: (feature: FeatureResponse) => void;
  edit: (feature: FeatureResponse) => void;
  sketchOn: SketchEntry["acceptSketchProposal"];
  hole: () => void;
}) {
  const pickedBody = usePartBrowserStore((state) => state.pickedBody);
  const { faces, clicked, clear } = selectedFaces;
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
  /** The feature that made the selected face or faces, if one made them all. */
  const madeBy = useMemo(
    () =>
      subject.is === "faces" ? makerOf(subject.faces, features) : undefined,
    [subject, features],
  );
  useGlobalKeys(
    "clear the selection",
    (subject.is !== "part" || clicked) && !measuring && !pickerOpen
      ? (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          clear();
        }
      : null,
  );
  return {
    subject,
    madeBy,
    madeFaces,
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
