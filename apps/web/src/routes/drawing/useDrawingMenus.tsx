/**
 * The drawing's right-click menus: what was asked about, on the sheet or in the
 * side panel, and the page's own verbs bound to it by id. The rows are in
 * `drawing/drawingMenus`. What a menu is about is settled when it opens, its
 * rows are rebuilt while it is, and it closes once that thing is gone.
 */
import { useNavigate } from "@tanstack/react-router";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import type {
  DimensionParams,
  DrawingBomLine,
  SheetResponse,
  SheetSize,
} from "../../api/drawings";
import type { RowMenuRequest } from "../../components/MenuRow";
import { RightClickMenu } from "../../components/RightClickMenu";
import {
  CHOICE_CELL_NAME,
  CHOICE_CELLS,
  SHORT_BLOCK_CELL,
} from "../../components/SheetBlocks";
import {
  healDimensionParams,
  reanchoredAnchor,
} from "../../drawing/anchorHeal";
import {
  type AuthoringState,
  cancelPlacement,
  IDLE,
  placementReplaces,
} from "../../drawing/authoring";
import {
  cellMenu,
  dimensionMenu,
  drawingCommandMenu,
  type DrawingMenu,
  materialsMenu,
  noteMenu,
  partsListMenu,
  PLAIN_TOLERANCES,
  sheetMenu,
  type SourceRows,
  viewMenu,
} from "../../drawing/drawingMenus";
import { clientPointToSvg } from "../../drawing/edgePick";
import { sheetSizeOptions, VIEW_LABEL } from "../../drawing/layout";
import {
  type SheetTarget,
  targetAt,
  targetOfElement,
} from "../../drawing/menuTarget";
import { cellTarget } from "../../drawing/release";
import {
  canAlign,
  parseScale,
  scaleChoices,
  scaleText,
} from "../../drawing/setup";
import {
  applyDraft,
  draftOf,
  type ToleranceType,
  toleranceTypes,
} from "../../drawing/tolerance";
import { rowKey } from "../../drawing/views";
import { sameValue } from "../../lib/saveEdit";
import { basisOf } from "../../lib/saveOver";
import { useLastCommandStore } from "../../shortcuts/lastCommand";
import {
  type MenuRequest,
  useMenuGesture,
} from "../../viewport/useMenuGesture";
import {
  CONVENTION_NAME,
  ORIENTATION_NAME,
  OTHER_CONVENTION,
  OTHER_ORIENTATION,
} from "./sheetHeader";
import type { useDimensionAuthoring } from "./useDimensionAuthoring";
import type { DrawingData } from "./useDrawingData";
import type { useDrawingExport } from "./useDrawingExport";
import type { useDrawingNotes } from "./useDrawingNotes";
import type { usePartsListStructure } from "./usePartsListStructure";
import type { useSectionLine } from "./useSectionLine";
import type { useSheetManagement } from "./useSheetManagement";
import type { useSheetRelease } from "./useSheetRelease";
import type { useSheetSetup } from "./useSheetSetup";

type Asked =
  | SheetTarget
  | { about: "command" }
  /** A line of the parts list, by its number and its document. */
  | { about: "line"; item: string; documentId: string };

type OpenMenu = RowMenuRequest & {
  asked: Asked;
  /** The revision table on the sheet when it opened. */
  revisions?: SheetResponse["revisions"];
};

export interface DrawingMenusInput {
  data: DrawingData;
  mainRef: RefObject<HTMLElement | null>;
  dims: ReturnType<typeof useDimensionAuthoring>;
  release: ReturnType<typeof useSheetRelease>;
  setup: ReturnType<typeof useSheetSetup>;
  management: ReturnType<typeof useSheetManagement>;
  section: ReturnType<typeof useSectionLine>;
  notes: ReturnType<typeof useDrawingNotes>;
  exporting: ReturnType<typeof useDrawingExport>;
  partsList: ReturnType<typeof usePartsListStructure>;
  openLine: (line: DrawingBomLine) => void;
}

const TEST_IDS: Record<Asked["about"], string> = {
  dimension: "dimension-context-menu",
  view: "view-context-menu",
  note: "note-context-menu",
  cell: "cell-context-menu",
  materials: "materials-context-menu",
  line: "parts-list-context-menu",
  sheet: "sheet-context-menu",
  command: "sheet-context-menu",
};

/** Picks are under way, with no list of dimension types to choose from. */
const underWay = (state: AuthoringState, choosing: boolean): boolean =>
  state.kind !== "idle" && !choosing;

export function useDrawingMenus(input: DrawingMenusInput) {
  const { data, dims, release, setup, management, section, notes } = input;
  const { sheet, views, composed, dimensions, annotations } = data;
  const navigate = useNavigate();
  const last = useLastCommandStore((s) => s.drawing);
  const noteLast = useLastCommandStore((s) => s.note);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  /** Times a menu sent the user to the side panel: each unfolds it. */
  const [panelAsked, setPanelAsked] = useState(0);
  const showPanel = () => setPanelAsked((times) => times + 1);
  /** The tolerance picked on a menu that still needs its value. */
  const [tolerance, setTolerance] = useState<{
    id: string;
    type: ToleranceType | "none";
  } | null>(null);
  /** Where on the paper the open menu was asked for (mm), for Add a note. */
  const paperAt = useRef<{ x: number; y: number } | null>(null);

  const { sectionLineArmed } = section;
  useEffect(() => {
    if (sectionLineArmed) noteLast("drawing", "section");
  }, [sectionLineArmed, noteLast]);

  const choosing = dims.menuActionList.length > 0;
  const { moving: movingNote } = notes.onSheet;
  const commandOpen =
    sectionLineArmed ||
    movingNote !== null ||
    underWay(dims.authoring, choosing);

  const { draftedSourceId, effectiveSourceKind: kind } = data;
  const source: SourceRows = {
    kind,
    update: management.handleReproject,
    open:
      draftedSourceId === null
        ? null
        : () =>
            void (kind === "assembly"
              ? navigate({
                  to: "/assemblies/$assemblyId",
                  params: { assemblyId: draftedSourceId },
                })
              : navigate({
                  to: "/parts/$partId",
                  params: { partId: draftedSourceId },
                })),
  };
  const startSection =
    section.canSectionLine && !section.sectionLineBusy
      ? section.toggleSectionLine
      : null;

  const editDimension = (id: string, type?: ToleranceType | "none") => {
    setTolerance(type === undefined ? null : { id, type });
    release.setEditingDimension(id);
    showPanel();
  };

  const dimensionRows = (id: string): DrawingMenu | null => {
    const row = dimensions.find((dim) => dim.id === id);
    if (row === undefined) return null;
    const params = row.dimension;
    const measured = data.measuredById.get(id);
    const anchor = reanchoredAnchor(measured);
    return dimensionMenu({
      value: data.printedById.get(id)?.value ?? "Dimension",
      tolerance: params.tolerance?.type ?? "none",
      tolerances: toleranceTypes(params.type),
      busy: dims.dimBusy || release.releaseBusy,
      confirm:
        anchor !== null && healDimensionParams(params, anchor) !== null
          ? () => dims.handleHealDimension(id)
          : null,
      edit: () => editDimension(id),
      setTolerance: (type) => {
        if (!PLAIN_TOLERANCES.has(type)) {
          editDimension(id, type);
          return;
        }
        const unit = sheet?.dimension_unit ?? "mm";
        const plain = (now: DimensionParams) => {
          const result = applyDraft(now, { ...draftOf(now, unit), type });
          return result.ok ? result.dimension : now;
        };
        release.handleChangeDimension(id, {
          basis: basisOf(params),
          edit: plain,
          changed: (opened, now) => !sameValue(opened.tolerance, now.tolerance),
        });
      },
      move: measured?.error ? null : () => dims.handleMoveFromPanel(id),
      remove: () => dims.handleDeleteDimension(id),
    });
  };

  const viewRows = (id: string): DrawingMenu | null => {
    const view = views.find((row) => row.id === id);
    if (view === undefined) return null;
    const isSection = view.projection === "section";
    const key = rowKey(view);
    const aligned = view.aligned ?? (view.auto_place && !isSection);
    return viewMenu({
      name:
        (isSection ? data.composedByProjection.get(key)?.label : undefined) ??
        VIEW_LABEL[view.projection],
      scale: scaleText(view.scale),
      scales: view.projection === "materials" ? null : scaleChoices(view.scale),
      setScale: (value) => {
        const scale = parseScale(value);
        if (scale !== null) setup.handleViewScale(id, scale);
      },
      inLine: canAlign(view, views)
        ? { on: aligned, toggle: () => setup.handleAlignView(id, !aligned) }
        : null,
      resetPlace: view.auto_place ? null : () => setup.handleResetView(id),
      section: startSection,
      source,
      remove: isSection
        ? {
            run: () => section.handleDeleteSection(id),
            dimensions: dimensions.filter((dim) => dim.view_id === id).length,
          }
        : null,
      busy: release.releaseBusy || section.sectionLineBusy,
      last,
    });
  };

  const revisions = data.shownSheet?.revisions;
  const cellRows = (key: string): DrawingMenu | null => {
    const target = cellTarget(key);
    // A revision has no id. Its row is only sure on the table it was read off.
    const isRevision = target?.kind === "revision";
    if (isRevision && menu?.revisions !== revisions) return null;
    const revision = isRevision ? revisions?.[target.row]?.revision : undefined;
    const edit = () => release.handleEditCell(key);
    if (key === SHORT_BLOCK_CELL) {
      return cellMenu({
        label: "Title block",
        table: null,
        verb: "Edit the title block",
        edit,
        remove: null,
      });
    }
    return cellMenu({
      label: target?.label ?? CHOICE_CELL_NAME[key] ?? "Cell",
      table: revision === undefined ? "Title block" : `Revision ${revision}`,
      verb: CHOICE_CELLS[key] ?? "Edit cell",
      edit,
      remove:
        revision === undefined
          ? null
          : {
              revision,
              run: () => release.handleRemoveRevision(key),
              busy: release.releaseBusy,
            },
    });
  };

  const lineRows = (item: string, documentId: string): DrawingMenu | null => {
    const line = data.bomQuery.data?.lines?.find(
      (row) => row.item === item && row.ref_document_id === documentId,
    );
    if (line === undefined) return null;
    return partsListMenu({
      name: line.name ?? "Deleted document",
      item,
      kind: line.ref_document_kind,
      open: line.missing ? null : () => input.openLine(line),
      structure: input.partsList.partsListStructure,
      setStructure: input.partsList.setPartsListStructure,
      busy: input.partsList.partsListBusy,
    });
  };

  const commandRows = (): DrawingMenu | null => {
    if (sectionLineArmed) {
      return drawingCommandMenu({
        label: "Section view",
        place: null,
        cancel: () => section.setSectionLineArmed(false),
        escCancels: true,
      });
    }
    if (movingNote !== null) {
      return drawingCommandMenu({
        label: "Move note",
        place: movingNote.at === null ? null : notes.onSheet.onPutDown,
        cancel: notes.onSheet.onCancelMove,
        escCancels: true,
      });
    }
    const { authoring } = dims;
    if (!commandOpen) return null;
    const placing = authoring.kind === "placing";
    return drawingCommandMenu({
      label:
        placementReplaces(authoring) === null ? "Dimension" : "Move dimension",
      place: placing ? dims.handlePlaceCommit : null,
      cancel: () => dims.setAuthoring(IDLE),
      escCancels: !placing || cancelPlacement(authoring).kind === "idle",
    });
  };

  const sheetRows = (): DrawingMenu | null => {
    if (sheet === null) return null;
    const { exporting } = input;
    return sheetMenu({
      addNote: () => {
        notes.askForNote(paperAt.current);
        showPanel();
      },
      section: startSection,
      source,
      size: sheet.size,
      sizes: sheetSizeOptions(sheet.orientation),
      setSize: (size) => setup.handleSheetSize(size as SheetSize),
      turnTo: ORIENTATION_NAME[OTHER_ORIENTATION[sheet.orientation]],
      turn: management.handleFlipOrientation,
      projectionTo: CONVENTION_NAME[OTHER_CONVENTION[sheet.projection]],
      flipProjection: management.handleFlipConvention,
      fit: () => setup.setFitOpen(true),
      exports: {
        svg: exporting.handleExportSvg,
        pdf: exporting.handleExportPdf,
        dxf: exporting.handleExportDxf,
      },
      exportBlocked: exporting.exporting ? "Exporting…" : null,
      busy: release.releaseBusy,
      last,
    });
  };

  const rowsFor = (asked: Asked): DrawingMenu | null => {
    if (asked.about === "command") return commandRows();
    switch (asked.about) {
      case "dimension":
        return dimensionRows(asked.id);
      case "view":
        return viewRows(asked.id);
      case "note": {
        const note = annotations.find((entry) => entry.id === asked.id);
        return note === undefined
          ? null
          : noteMenu({
              text: notes.textOf(asked.id) ?? note.annotation.text,
              edit: () => notes.onSheet.onEdit(asked.id),
              move: () => notes.onSheet.onCarry(asked.id, null),
              remove: () => notes.handleDeleteNote(asked.id),
              busy: notes.noteBusy,
            });
      }
      case "cell":
        return cellRows(asked.key);
      case "materials":
        return materialsMenu({
          exportCsv: input.exporting.handleExportCsv,
          source,
        });
      case "line":
        return lineRows(asked.item, asked.documentId);
      case "sheet":
        return sheetRows();
    }
  };

  const { sheetSvgRef } = input.exporting;
  const { editingDimension } = release;
  const openOnSheet = (request: MenuRequest) => {
    const svg = sheetSvgRef.current;
    if (svg === null || composed === undefined) return;
    const touch = request.from === "touch";
    let at = { x: request.x, y: request.y };
    paperAt.current = null;
    // A finger held on a value has picked it up; that press was for the menu.
    const held = touch ? dims.dropGrab() : null;
    let asked: Asked;
    if (held !== null) {
      asked = { about: "dimension", id: held };
    } else if (commandOpen) {
      asked = { about: "command" };
    } else if (request.from === "keyboard") {
      const focused = targetOfElement(request.target);
      asked =
        focused ??
        (editingDimension === null
          ? { about: "sheet" }
          : { about: "dimension", id: editingDimension });
      const element =
        focused !== null
          ? request.target
          : editingDimension === null
            ? null
            : svg.querySelector(`[data-dimension-id="${editingDimension}"]`);
      const box = element?.getBoundingClientRect();
      if (box !== undefined) at = { x: box.right, y: box.bottom };
    } else {
      // The list of dimension types is dropped, as by any press outside it.
      if (choosing) dims.setAuthoring(IDLE);
      const paper = clientPointToSvg(svg, request.x, request.y);
      asked = targetAt(svg, at, paper, composed);
      paperAt.current = onPaper(paper, composed);
    }
    setMenu({ ...at, touch, asked, revisions });
  };

  const gesture = useMenuGesture(
    input.mainRef,
    data.hasLayout && composed !== undefined ? openOnSheet : undefined,
  );

  const close = useCallback(() => setMenu(null), []);
  const rows = menu === null ? null : rowsFor(menu.asked);
  const over = menu !== null && rows === null;
  useEffect(() => {
    if (over) close();
  }, [over, close]);

  const openRow =
    (about: "dimension" | "view" | "note") =>
    (id: string, at: RowMenuRequest) =>
      setMenu({ ...at, asked: { about, id } });
  const asked = rows === null ? null : (menu?.asked ?? null);
  return {
    gesture,
    panelAsked,
    /** The tolerance an opened dimension starts with, if a menu chose one. */
    startTolerance: (id: string) =>
      tolerance?.id === id ? tolerance.type : undefined,
    openDimensionMenu: openRow("dimension"),
    openViewMenu: openRow("view"),
    openNoteMenu: openRow("note"),
    openLineMenu: (line: DrawingBomLine, at: RowMenuRequest) =>
      setMenu({
        ...at,
        asked: {
          about: "line",
          item: line.item,
          documentId: line.ref_document_id,
        },
      }),
    /** For the sheet: a menu is open, and what it lights. */
    lit: asked === null ? null : { id: "id" in asked ? asked.id : null },
    menu:
      menu === null || rows === null ? null : (
        <RightClickMenu
          x={menu.x}
          y={menu.y}
          touch={menu.touch}
          heading={rows.heading}
          aria-label={
            rows.heading === undefined
              ? "Sheet actions"
              : `Actions for ${rows.heading.label}`
          }
          data-testid={TEST_IDS[menu.asked.about]}
          sections={rows.sections}
          onClose={close}
        />
      ),
  };
}

/** Room kept between a note and the border (mm). */
const NOTE_INSET_MM = 2;

/** The point, brought inside the border; null off the paper. */
function onPaper(
  at: { x: number; y: number },
  sheet: { width_mm: number; height_mm: number; margin_mm: number },
): { x: number; y: number } | null {
  if (at.x < 0 || at.y < 0 || at.x > sheet.width_mm || at.y > sheet.height_mm) {
    return null;
  }
  const inset = sheet.margin_mm + NOTE_INSET_MM;
  const within = (value: number, size: number) =>
    Math.round(Math.min(Math.max(value, inset), size - inset) * 100) / 100;
  return { x: within(at.x, sheet.width_mm), y: within(at.y, sheet.height_mm) };
}
