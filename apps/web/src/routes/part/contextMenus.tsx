/**
 * The part workspace's viewport menu (UI-REVIEW 2026-07-24 #10): view snaps,
 * tools, selection. Built on open (cheap), so every item reads the freshest
 * state. The browser's row menus are in `browserMenus.ts`.
 */
import {
  AppearanceIcon,
  CloseIcon,
  ConstructionIcon,
  type ContextMenuSection,
  DatumIcon,
  MeasureIcon,
  SectionIcon,
  SketchIcon,
  SuppressIcon,
  ViewFitIcon,
  ViewFrontIcon,
  ViewHomeIcon,
  ViewIsoIcon,
  ViewRightIcon,
  ViewTopIcon,
} from "@loft/design";

import type { FeatureResponse } from "../../api/parts";
import { useViewCommandStore } from "../../viewport/viewCommands";
import { selectionTouchesProjected } from "../../sketch/project";
import { useSketchStore } from "../../sketch/store";

/**
 * The SKETCHER's right-click menu (SKETCH-PROJECT-EDGES): what can be done to
 * the selected sketch geometry. Break link is Fusion's verb for projected
 * geometry — the entity stays where it is and stops following the body — and
 * it is offered only when the selection holds some; the other two are the
 * strip's own verbs (N, Delete), here because the pointer is.
 */
export function sketchMenuSections(): ContextMenuSection[] {
  const sketch = useSketchStore.getState();
  const projected = selectionTouchesProjected(
    sketch.selection,
    sketch.entities,
  );
  const empty = sketch.selection.length === 0;
  return [
    {
      key: "sketch",
      label: "Sketch",
      items: [
        {
          key: "break-link",
          label: "Break link",
          icon: <CloseIcon />,
          disabled: !projected,
          onSelect: () => useSketchStore.getState().breakLink(),
          "data-testid": "ctx-sketch-break-link",
        },
        {
          key: "construction",
          label: "Toggle construction",
          icon: <ConstructionIcon />,
          shortcut: "N",
          disabled: empty,
          onSelect: () => useSketchStore.getState().toggleConstruction(),
          "data-testid": "ctx-sketch-construction",
        },
        {
          key: "delete",
          label: "Delete",
          icon: <CloseIcon />,
          shortcut: "Del",
          danger: true,
          disabled: empty,
          onSelect: () => useSketchStore.getState().deleteSelection(),
          "data-testid": "ctx-sketch-delete",
        },
      ],
    },
  ];
}

const requestView = (
  kind: "fit" | "home" | "front" | "top" | "right" | "iso",
) => useViewCommandStore.getState().request(kind);

export function viewportMenuSections({
  selectedFeatureId,
  features,
  hasBody,
  measureActive,
  deletingId,
  startSketch,
  startSketchOnFace,
  toggleMeasure,
  sectionActive = false,
  toggleSection,
  openAppearance,
  openFaceAppearance,
  toggleSuppress,
  requestDeleteFeature,
}: {
  selectedFeatureId: string | null;
  features: FeatureResponse[];
  hasBody: boolean;
  measureActive: boolean;
  deletingId: string | null;
  startSketch: () => void;
  startSketchOnFace: () => void;
  toggleMeasure: () => void;
  /** The section view is on (benchmark 2026-12, item 11). */
  sectionActive?: boolean;
  toggleSection?: () => void;
  openAppearance?: () => void;
  /** Colour the face under the pointer; undefined when there is none. */
  openFaceAppearance?: (() => void) | undefined;
  toggleSuppress: (feature: FeatureResponse) => void;
  requestDeleteFeature: (feature: FeatureResponse) => void;
}): ContextMenuSection[] {
  const selected =
    selectedFeatureId === null
      ? undefined
      : features.find((f) => f.id === selectedFeatureId);
  const sections: ContextMenuSection[] = [
    {
      key: "view",
      label: "View",
      items: [
        {
          key: "fit",
          label: "Fit to view",
          icon: <ViewFitIcon />,
          shortcut: "0",
          onSelect: () => requestView("fit"),
          "data-testid": "ctx-view-fit",
        },
        {
          key: "home",
          label: "Home",
          icon: <ViewHomeIcon />,
          shortcut: "Home",
          onSelect: () => requestView("home"),
          "data-testid": "ctx-view-home",
        },
        {
          key: "front",
          label: "Front",
          icon: <ViewFrontIcon />,
          shortcut: "1",
          onSelect: () => requestView("front"),
          "data-testid": "ctx-view-front",
        },
        {
          key: "top",
          label: "Top",
          icon: <ViewTopIcon />,
          shortcut: "2",
          onSelect: () => requestView("top"),
          "data-testid": "ctx-view-top",
        },
        {
          key: "right",
          label: "Right",
          icon: <ViewRightIcon />,
          shortcut: "3",
          onSelect: () => requestView("right"),
          "data-testid": "ctx-view-right",
        },
        {
          key: "iso",
          label: "Isometric",
          icon: <ViewIsoIcon />,
          shortcut: "4",
          onSelect: () => requestView("iso"),
          "data-testid": "ctx-view-iso",
        },
      ],
    },
    {
      key: "tools",
      label: "Tools",
      items: [
        {
          key: "new-sketch",
          label: "New sketch",
          icon: <SketchIcon />,
          onSelect: startSketch,
          "data-testid": "ctx-new-sketch",
        },
        {
          key: "sketch-on-face",
          label: "Sketch on face",
          icon: <DatumIcon />,
          disabled: !hasBody,
          onSelect: startSketchOnFace,
          "data-testid": "ctx-sketch-on-face",
        },
        {
          key: "measure",
          label: measureActive ? "Stop measuring" : "Measure",
          icon: <MeasureIcon />,
          shortcut: "M",
          disabled: !hasBody,
          onSelect: toggleMeasure,
          "data-testid": "ctx-measure",
        },
        ...(toggleSection === undefined
          ? []
          : [
              {
                key: "section",
                label: sectionActive ? "Turn section view off" : "Section view",
                icon: <SectionIcon />,
                disabled: !hasBody,
                onSelect: toggleSection,
                "data-testid": "ctx-section",
              },
            ]),
        ...(openAppearance === undefined
          ? []
          : [
              {
                key: "appearance",
                label: "Appearance…",
                icon: <AppearanceIcon />,
                disabled: !hasBody,
                onSelect: openAppearance,
                "data-testid": "ctx-appearance",
              },
            ]),
        ...(openFaceAppearance === undefined
          ? []
          : [
              {
                key: "face-appearance",
                label: "Colour this face…",
                icon: <AppearanceIcon />,
                disabled: !hasBody,
                onSelect: openFaceAppearance,
                "data-testid": "ctx-face-appearance",
              },
            ]),
      ],
    },
  ];
  if (selected !== undefined) {
    const suppressed = selected.feature.suppressed ?? false;
    sections.push({
      key: "selected",
      label: selected.name,
      items: [
        {
          key: "suppress",
          label: suppressed ? "Unsuppress" : "Suppress",
          icon: <SuppressIcon />,
          onSelect: () => toggleSuppress(selected),
          "data-testid": "ctx-selected-suppress",
        },
        {
          key: "delete",
          label: "Delete",
          icon: <CloseIcon />,
          danger: true,
          disabled: deletingId === selected.id,
          onSelect: () => requestDeleteFeature(selected),
          "data-testid": "ctx-selected-delete",
        },
      ],
    });
  }
  return sections;
}
