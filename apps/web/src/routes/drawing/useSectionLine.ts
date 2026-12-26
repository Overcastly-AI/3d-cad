/**
 * The Section tool on a laid-out sheet (benchmark 2026-12 item 9): arm it, draw
 * a cutting line on a front / top / right view, and the section view lands on
 * the same sheet with the next free letter (A-A, B-B …), its cutting line and
 * arrows drawn on the parent. The kernel derives the plane from the line and
 * the parent's line of sight (`SectionCutLine`), so the cut can sit at any
 * offset, not only on an origin plane.
 */
import { newSectionLine } from "../../drawing/newIn";
import { useCallback, useState } from "react";

import {
  createView,
  deleteView,
  type SectionCutLine,
} from "../../api/drawings";
import {
  nextSectionLabel,
  takenSectionLabels,
} from "../../drawing/sectionLine";
import { viewRemoval } from "../../drawing/editOf";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

export function useSectionLine(
  {
    sheet,
    views,
    draftedSourceId,
  }: Pick<DrawingData, "sheet" | "views" | "draftedSourceId">,
  { drawingId, write }: DrawingActionContext,
) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const canSection =
    sheet !== null &&
    draftedSourceId !== null &&
    views.some((view) => ["front", "top", "right"].includes(view.projection));

  const toggleSectionLine = useCallback(() => {
    setArmed((on) => !on && canSection);
  }, [canSection]);

  const handleDrawSection = useCallback(
    (line: SectionCutLine) => {
      if (busy || sheet === null || draftedSourceId === null) return;
      const parentView = views.find((view) => view.projection === line.parent);
      if (parentView === undefined) return;
      setBusy(true);
      void write(
        async ({ version, tree: now }) => {
          const taken = takenSectionLabels(now);
          const saved = await createView(drawingId, sheet.id, {
            projection: "section",
            ref_document_id: draftedSourceId,
            ref_document_kind: "part",
            scale: parentView.scale,
            position: parentView.position,
            section_params: {
              cut_line: line,
              label: nextSectionLabel(taken),
              flip: false,
            },
            auto_place: true,
            clear_title_block: false,
            expected_version: version,
          });
          setArmed(false);
          return saved;
        },
        "The section view could not be added.",
        newSectionLine(sheet.id, line),
      ).then(() => setBusy(false));
    },
    [busy, sheet, draftedSourceId, views, drawingId, write],
  );

  /** The other sections keep their letters: each is stored with its view. */
  const handleDeleteSection = useCallback(
    (viewId: string) => {
      setBusy(true);
      void write(
        ({ version }) => deleteView(drawingId, viewId, version),
        "The section view could not be deleted.",
        viewRemoval(viewId),
      ).then(() => setBusy(false));
    },
    [drawingId, write],
  );

  return {
    handleDeleteSection,
    sectionLineArmed: armed && canSection,
    setSectionLineArmed: setArmed,
    canSectionLine: canSection,
    sectionLineBusy: busy,
    toggleSectionLine,
    handleDrawSection,
  };
}
