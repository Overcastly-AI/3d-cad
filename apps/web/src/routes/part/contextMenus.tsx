/**
 * The feature-tree row's right-click menu (edit / suppress / rename / delete,
 * and the Repeat verbs). Built on open (cheap), so every item reads the
 * freshest state; each row is a WIRED action. The 3D view's menus are
 * `viewportMenu` and `sketchMenu`.
 */
import {
  CloseIcon,
  type ContextMenuSection,
  SketchIcon,
  SuppressIcon,
  VerbGlyph,
} from "@loft/design";

import type { FeatureResponse } from "../../api/parts";
import { scopeFeature } from "../../features/patternScope";
import { featureUpdate, updateToLabel } from "../../features/pluginUpdate";

export function treeMenuSections(
  feature: FeatureResponse,
  {
    hasBody,
    deletingId,
    selectFeature,
    setSelectedFeatureId,
    setRenamingId,
    toggleSuppress,
    requestDeleteFeature,
    openScopedVerb,
    updatePlugins,
  }: {
    hasBody: boolean;
    deletingId: string | null;
    selectFeature: (feature: FeatureResponse) => void;
    setSelectedFeatureId: (id: string | null) => void;
    setRenamingId: (id: string | null) => void;
    toggleSuppress: (feature: FeatureResponse) => void;
    requestDeleteFeature: (feature: FeatureResponse) => void;
    openScopedVerb: (
      verb: "pattern" | "mirror",
      feature: FeatureResponse,
    ) => void;
    /** Update one feature to its newer release (OPENING-UPDATE). */
    updatePlugins?: (featureIds: readonly string[] | null) => void;
  },
): ContextMenuSection[] {
  const suppressed = feature.feature.suppressed ?? false;
  const update = featureUpdate(feature);
  // Only offered where the kernel can actually repeat this row on its own —
  // a fillet/shell/boolean has a result and no rigid tool, so naming one is a
  // rebuild error, and pattern-scope §7 rule 4 says a refused kind is not
  // OFFERED rather than refused after the fact.
  const seedable = hasBody && scopeFeature(feature) !== null;
  const sections: ContextMenuSection[] = [
    {
      key: "feature",
      label: feature.name,
      items: [
        {
          key: "edit",
          label: "Edit",
          onSelect: () => selectFeature(feature),
          "data-testid": "tree-ctx-edit",
        },
        {
          key: "rename",
          label: "Rename",
          icon: <SketchIcon />,
          onSelect: () => {
            setSelectedFeatureId(feature.id);
            setRenamingId(feature.id);
          },
          "data-testid": "tree-ctx-rename",
        },
        {
          key: "suppress",
          label: suppressed ? "Unsuppress" : "Suppress",
          icon: <SuppressIcon />,
          onSelect: () => toggleSuppress(feature),
          "data-testid": "tree-ctx-suppress",
        },
        // An out-of-date Build feature updates from its row, as Onshape's
        // custom feature does from its context menu (OPENING-UPDATE).
        ...(update !== null && updatePlugins !== undefined
          ? [
              {
                key: "update",
                label: updateToLabel(update.toVersion),
                onSelect: () => updatePlugins([feature.id]),
                "data-testid": "tree-ctx-update",
              },
            ]
          : []),
        {
          key: "delete",
          label: "Delete",
          icon: <CloseIcon />,
          danger: true,
          disabled: deletingId === feature.id,
          onSelect: () => requestDeleteFeature(feature),
          "data-testid": "tree-ctx-delete",
        },
      ],
    },
  ];
  // A SECOND SECTION, not four more items in the first: Edit/Rename/Suppress/
  // Delete are things you do TO the row, these make a NEW feature out of it.
  // The verbs read as sentences ("Repeat Hole1") for the same reason the band
  // renames itself — the menu proposes the next step by name.
  if (seedable) {
    sections.push({
      key: "scope",
      label: "Repeat",
      items: [
        {
          key: "pattern",
          label: `Repeat ${feature.name}`,
          icon: <VerbGlyph verb="pattern" />,
          shortcut: "P",
          onSelect: () => openScopedVerb("pattern", feature),
          "data-testid": "tree-ctx-pattern",
        },
        {
          key: "mirror",
          label: `Mirror ${feature.name}`,
          icon: <VerbGlyph verb="mirror" />,
          shortcut: "I",
          onSelect: () => openScopedVerb("mirror", feature),
          "data-testid": "tree-ctx-mirror",
        },
      ],
    });
  }
  return sections;
}
