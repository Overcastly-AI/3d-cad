/**
 * The Section tool on a laid-out sheet (benchmark 2026-12 item 9): arm it, draw
 * a cutting line on a front / top / right view, and the section view lands on
 * the same sheet with the next free letter (A-A, B-B …), its cutting line and
 * arrows drawn on the parent. The kernel derives the plane from the line and
 * the parent's line of sight (`SectionCutLine`), so the cut can sit at any
 * offset, not only on an origin plane.
 */
import { useCallback, useState } from "react";

import { createView, type SectionCutLine } from "../../api/drawings";
import { nextSectionLabel } from "../../drawing/sectionLine";
import type { DrawingActionContext, DrawingData } from "./useDrawingData";

export function useSectionLine(
  {
    docVersion,
    tree,
    sheet,
    views,
    draftedSourceId,
  }: Pick<
    DrawingData,
    "docVersion" | "tree" | "sheet" | "views" | "draftedSourceId"
  >,
  { drawingId, queryClient, setActionError }: DrawingActionContext,
) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);
  // v1: one section view per sheet (the composer keys views by projection).
  const hasSection = views.some((view) => view.projection === "section");
  const canSection =
    sheet !== null &&
    draftedSourceId !== null &&
    !hasSection &&
    views.some((view) => ["front", "top", "right"].includes(view.projection));

  const toggleSectionLine = useCallback(() => {
    setArmed((on) => !on && canSection);
  }, [canSection]);

  const handleDrawSection = useCallback(
    (line: SectionCutLine) => {
      if (busy || sheet === null || draftedSourceId === null) return;
      const parentView = views.find((view) => view.projection === line.parent);
      if (parentView === undefined) return;
      const taken: string[] = [];
      for (const s of tree?.sheets ?? []) {
        for (const view of s.views) {
          const label = view.section_params?.label;
          if (label) taken.push(label);
        }
      }
      setBusy(true);
      setActionError(null);
      void (async () => {
        try {
          await createView(drawingId, sheet.id, {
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
            expected_version: docVersion,
          });
          setArmed(false);
          await queryClient.invalidateQueries({
            queryKey: ["drawing", drawingId],
          });
          void queryClient.invalidateQueries({ queryKey: ["drawing-sheet"] });
        } catch (error) {
          setActionError(
            error instanceof Error
              ? error.message
              : "The section view could not be added.",
          );
        } finally {
          setBusy(false);
        }
      })();
    },
    [
      busy,
      sheet,
      draftedSourceId,
      views,
      tree,
      drawingId,
      docVersion,
      queryClient,
    ],
  );

  return {
    sectionLineArmed: armed && canSection,
    setSectionLineArmed: setArmed,
    canSectionLine: canSection,
    sectionLineBusy: busy,
    toggleSectionLine,
    handleDrawSection,
  };
}
