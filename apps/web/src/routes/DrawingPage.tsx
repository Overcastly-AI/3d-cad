import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Notice, NumberField } from "@loft/design";

import { BandOverlay } from "../components/BandOverlay";
import type {
  DrawingBomLine,
  SheetSize,
  ViewProjection,
} from "../api/drawings";
import { DimensionAuthorMenu } from "../components/DimensionAuthorMenu";
import { DrawingCommandBand } from "../components/DrawingCommandBand";
import { DrawingSheet } from "../components/DrawingSheet";
import { OutputDock } from "../components/OutputDrawer";
import { useOutput, useOutputHold } from "../features/output";
import { FloatingPanel } from "../components/FloatingPanel";
import { HistoryErrorAlert } from "../components/HistoryErrorAlert";
import { CutListPanel } from "../components/CutListPanel";
import { SectionAuthorPanel } from "../components/SectionAuthorPanel";
import { SectionLineTool } from "../components/SectionLineTool";
import { FitOffers } from "../components/FitOffers";
import { SheetCellEditor } from "../components/SheetCellEditor";
import { SheetNoteEditor } from "../components/SheetNoteEditor";
import { SheetCellSelect } from "../components/SheetCellSelect";
import { SheetIssueStrip } from "../components/SheetIssueStrip";
import { TopToolbar } from "../components/TopToolbar";
import { UnsavedTextAlert } from "../components/UnsavedText";
import {
  IDLE,
  PLACE_NUDGE_MM,
  cancelPlacement,
  nudgePlacement,
  placementReplaces,
  setPlacementOffset,
} from "../drawing/authoring";
import { AUTO_SCALE, sheetSizeOptions } from "../drawing/layout";
import { parseScale, scaleChoices, sheetScale } from "../drawing/setup";
import { viewRowsByKey, withoutDimensions } from "../drawing/views";
import { drawingSourceName } from "../drawing/source";
import { capitalise, PARTIAL_POSE_CLAUSE } from "../features/assemblyExport";
import { isTypingTarget } from "../lib/isTypingTarget";
import { drawingRoute } from "../router";
import { CenterNote, SetupHint, SheetTabs } from "./drawing/SheetChrome";
import {
  BendSchedulePanel,
  DimensionsPanel,
  NotesPanel,
  PartsListPanel,
  ViewsPanel,
} from "./drawing/SheetPanels";
import { DimensionProperties } from "./drawing/DimensionProperties";
import { ReleasePanel } from "./drawing/ReleasePanel";
import { useDimensionAuthoring } from "./drawing/useDimensionAuthoring";
import { useDrawingData } from "./drawing/useDrawingData";
import { DrawingHeader } from "./drawing/DrawingHeader";
import { useDrawingExport } from "./drawing/useDrawingExport";
import { useDrawingHistory } from "./drawing/useDrawingHistory";
import { useDrawingMenus } from "./drawing/useDrawingMenus";
import { useDrawingNotes } from "./drawing/useDrawingNotes";
import { useDrawingWrites } from "./drawing/useDrawingWrites";
import { useHouseSet } from "./drawing/useHouseSet";
import { useLayoutActions } from "./drawing/useLayoutActions";
import { usePartsListStructure } from "./drawing/usePartsListStructure";
import { useSectionLine } from "./drawing/useSectionLine";
import { useSheetManagement } from "./drawing/useSheetManagement";
import { useSheetRelease } from "./drawing/useSheetRelease";
import { useSheetSetup } from "./drawing/useSheetSetup";

/**
 * The drawing editor — an engineering sheet on the blued-steel bench. The
 * signature action drops the standard four views (front / top / right + iso,
 * third-angle) onto the sheet: it creates the views (CRUD) and projects the
 * referenced part through `/geometry/drawing/evaluate`, then renders each view
 * as scale-correct SVG — visible edges solid, hidden edges dashed. The sheet is
 * the hero; the chrome recedes.
 */
export function DrawingPage() {
  const { drawingId } = drawingRoute.useParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  // The page's state lives in hooks under `./drawing/` (SPLIT-DRAWINGPAGE):
  // the reads, then each family of writes, in the order they were declared
  // when this was one function, so every effect still runs in that order.
  // The single error banner every write reports into stays here.
  // More than one while an export and a refused edit both have something to say.
  const [actionErrors, setActionErrors] = useState<readonly string[]>([]);
  const setActionError = useCallback(
    (message: string | null) =>
      setActionErrors((all) =>
        message === null ? [] : all.includes(message) ? all : [...all, message],
      ),
    [],
  );
  const { write, inTurn } = useDrawingWrites(
    drawingId,
    queryClient,
    setActionError,
  );
  const ctx = { drawingId, queryClient, setActionError, write, inTurn };
  const data = useDrawingData(drawingId);
  const {
    drawingQuery,
    tree,
    sheetCount,
    setActiveSheetIndex,
    activeIndex,
    sheet,
    views,
    requestedViews,
    isFlatPatternSheet,
    dimensions,
    annotations,
    hasLayout,
    draftedSourceId,
    assemblyPartial,
    assemblyFailedParts,
    incompleteParts,
    parts,
    sources,
    selectedSourceId,
    setSelectedSourceId,
    setScaleValue,
    selectSize,
    effectiveSourceKind,
    effectiveScaleValue,
    effectiveSize,
    partTreeQuery,
    orientationFit,
    paperOrientation,
    paperScale,
    evalQuery,
    evaluation,
    resultByProjection,
    measuredById,
    sheetQuery,
    composed,
    shownViews,
    sheetRearranged,
    composedByProjection,
    printedById,
    bomQuery,
  } = data;

  const {
    busy,
    sectionOpen,
    setSectionOpen,
    sectionError,
    sectionPartTreeQuery,
    sectionDatumOptions,
    handleLayout,
    handleFlatPattern,
    handleAuthorSection,
    handleToggleSection,
    handleHouseSet,
  } = useLayoutActions(data, ctx);
  const houseSet = useHouseSet(
    !hasLayout && effectiveSourceKind === "part" ? selectedSourceId : null,
  );

  // "What IS item 2?" — open the document a parts-list line names, in its own
  // workspace. The list is the only place on this sheet where another document
  // is named, so it is the only place that answer can be reached from; without
  // it the numbers are a dead end (design mandate: no chrome that only reads).
  const handleOpenBomLine = useCallback(
    (line: DrawingBomLine) => {
      if (line.missing) return;
      void (line.ref_document_kind === "assembly"
        ? navigate({
            to: "/assemblies/$assemblyId",
            params: { assemblyId: line.ref_document_id },
          })
        : navigate({
            to: "/parts/$partId",
            params: { partId: line.ref_document_id },
          }));
    },
    [navigate],
  );

  // A part of the drafted assembly that failed to build: open it, where the
  // failing feature is marked (the check strip's row action).
  const handleOpenPart = useCallback(
    (partId: string) =>
      void navigate({ to: "/parts/$partId", params: { partId } }),
    [navigate],
  );

  const exportTools = useDrawingExport(data, ctx);
  const outputOpen = useOutput((state) => state.open);
  const { sheetSvgRef, handleExportSvg, handleExportPdf, handleExportDxf } =
    exportTools;

  const release = useSheetRelease(data, ctx);
  const {
    releaseBusy,
    handleSheetEdit,
    editingCell,
    editingId,
    editingGone,
    setEditingCell,
    keptText,
    unsaved,
    dismissUnsaved,
    handleEditCell,
    handleCommitCell,
    editingDimension,
    savingDimension,
    setEditingDimension,
    handleSaveDimension,
  } = release;
  const setup = useSheetSetup(data, drawingId, handleSheetEdit);
  const { setFitOpen } = setup;

  const management = useSheetManagement(data, ctx, setup.handleSheetHeading);
  const {
    addingSheet,
    handleAddSheet,
    handleFlipConvention,
    handleFlipOrientation,
    handleFlipPaper,
    handleReproject,
  } = management;
  const propertiesOf =
    dimensions.find((dim) => dim.id === editingDimension) ?? null;

  const dims = useDimensionAuthoring(data, ctx, setEditingDimension);
  const {
    authoring,
    setAuthoring,
    dimBusy,
    selectedEdgeKey,
    armedEdgeKeys,
    selectedVertexKeys,
    selectedCentreKeys,
    endpointPickActive,
    menuActionList,
    anchor,
    hint,
    placingGhost,
    placedGhosts,
    movedIds,
    placingOffsetMm,
    handlePickEdge,
    handlePickEndpoint,
    handlePickCentre,
    handleChooseAction,
    handlePlacePointer,
    handlePlaceClick,
    handlePlaceRelease,
    handleGrabFromSheet,
    handleMoveFromPanel,
    setOffsetDraft,
    offsetFieldRef,
    offsetText,
    handleOffsetTyped,
    placingRef,
    commitPlacementRef,
    handleDeleteDimension,
    handleHealDimension,
  } = dims;

  const section = useSectionLine(data, ctx);
  const {
    sectionLineArmed,
    setSectionLineArmed,
    canSectionLine,
    sectionLineBusy,
    toggleSectionLine,
    handleDrawSection,
    handleDeleteSection,
  } = section;

  const notes = useDrawingNotes(data, ctx);
  const { noteBusy, handleAddNote, handleDeleteNote, handleEditNote } = notes;
  const partsList = usePartsListStructure(data, ctx);
  const { partsListStructure, partsListBusy, setPartsListStructure } =
    partsList;
  const mainRef = useRef<HTMLElement>(null);
  const menus = useDrawingMenus({
    data,
    mainRef,
    dims,
    release,
    setup,
    management,
    section,
    notes,
    exporting: exportTools,
    partsList,
    openLine: handleOpenBomLine,
  });

  // One command at a time: starting another lets go of the note.
  const { onCancelMove } = notes.onSheet;
  const otherCommand = sectionLineArmed || authoring.kind !== "idle";
  useEffect(() => {
    if (otherCommand) onCancelMove();
  }, [otherCommand, onCancelMove]);

  const lockReason =
    authoring.kind !== "idle"
      ? "Finish the dimension first"
      : sectionLineArmed
        ? "Finish the section first"
        : sectionOpen && !hasLayout
          ? "Close the section panel first"
          : null;
  // A PDF asked for right after OK waits its turn behind the save.
  useOutputHold(
    lockReason ??
      (propertiesOf !== null && propertiesOf.id !== savingDimension
        ? "Finish the dimension first"
        : notes.onSheet.moving !== null
          ? "Finish the note first"
          : null),
  );
  const { history, historyError, dismissHistoryError } = useDrawingHistory(
    data,
    ctx,
    {
      writing:
        busy ||
        addingSheet ||
        releaseBusy ||
        dimBusy ||
        sectionLineBusy ||
        noteBusy ||
        notes.noteSaving ||
        partsListBusy,
      lockReason,
      onRestored: useCallback(() => {
        setAuthoring(IDLE);
        setEditingDimension(null);
      }, [setAuthoring, setEditingDimension]),
    },
  );

  // Keyboard-first: L lays out (or re-projects once laid out).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // Escape during a placement backs out ONE stage: the pick that led here
        // survives, so a mis-drag never costs you the geometry you selected
        // (CLAUDE.md flow rule — no ambiguous exits).
        setAuthoring((state) =>
          state.kind === "placing" ? cancelPlacement(state) : IDLE,
        );
        setSectionOpen(false);
        setSectionLineArmed(false);
        setEditingDimension(null);
        setFitOpen(false);
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;
      // Keyboard parity for the placement drag: arrows nudge, Enter commits.
      // Claimed BEFORE the single-letter commands so an arrow/Enter mid-place
      // can never fire an export instead.
      if (placingRef.current) {
        // TYPE A NUMBER AND YOU ARE SETTING IT. A digit (or a leading minus)
        // hands the keystroke to the offset field and focuses it, so the
        // precision route costs no hunting and no mouse — the same reflex a
        // modeller already has from every other CAD tool. Intent captured
        // where it forms (CLAUDE.md flow rule), not recovered afterwards.
        const field = offsetFieldRef.current;
        if (field && /^[0-9.-]$/.test(event.key)) {
          event.preventDefault();
          // FOCUS FIRST, then seed. `focus()` fires the field's own onFocus
          // synchronously, which opens a draft from the CURRENT value — so
          // seeding before focusing hands the user "11.0025" instead of "-25".
          field.focus();
          setOffsetDraft(event.key);
          const seed = Number(event.key);
          if (Number.isFinite(seed)) {
            setAuthoring((state) => setPlacementOffset(state, seed));
          }
          return;
        }
        const step = event.shiftKey ? PLACE_NUDGE_MM * 5 : PLACE_NUDGE_MM;
        const delta: Record<string, [number, number]> = {
          ArrowUp: [0, -1],
          ArrowDown: [0, 1],
          ArrowLeft: [-1, 0],
          ArrowRight: [1, 0],
        };
        const move = delta[event.key];
        if (move) {
          event.preventDefault();
          setAuthoring((state) =>
            nudgePlacement(state, move[0], move[1], step),
          );
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          commitPlacementRef.current();
          return;
        }
      }
      if (event.key.toLowerCase() === "l") {
        event.preventDefault();
        if (hasLayout) handleReproject();
        else handleLayout();
      }
      // F unfolds the flat pattern (a lone flat blank + bend table). No-op once
      // laid out (mirrors the command band's Flat pattern action).
      if (event.key.toLowerCase() === "f" && !hasLayout) {
        event.preventDefault();
        handleFlatPattern();
      }
      // S opens the section-view author (pick a cutting plane + flip). Pre-layout
      // only, mirroring the command band's Section action.
      if (event.key.toLowerCase() === "s" && !hasLayout) {
        event.preventDefault();
        handleToggleSection();
      }
      // On a laid-out sheet S arms the Section tool (draw a cutting line).
      if (event.key.toLowerCase() === "s" && hasLayout) {
        event.preventDefault();
        toggleSectionLine();
      }
      // H lays out the house set (plan, elevations, materials). Pre-layout
      // only, mirroring the command band's House set action.
      if (event.key.toLowerCase() === "h" && !hasLayout) {
        event.preventDefault();
        if (houseSet.offered) handleHouseSet();
      }
      // E exports the laid-out sheet to a .svg (keyboard-first, mirrors the
      // command band's Export SVG action). No-op before layout.
      if (event.key.toLowerCase() === "e" && hasLayout) {
        event.preventDefault();
        handleExportSvg();
      }
      // P server-composes the laid-out sheet to a .pdf (the shop deliverable),
      // mirroring the command band's Export PDF action. No-op before layout.
      if (event.key.toLowerCase() === "p" && hasLayout) {
        event.preventDefault();
        handleExportPdf();
      }
      // D server-composes the laid-out sheet to a .dxf (the interchange
      // deliverable), mirroring the command band's Export DXF action.
      if (event.key.toLowerCase() === "d" && hasLayout) {
        event.preventDefault();
        handleExportDxf();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    hasLayout,
    handleLayout,
    handleFlatPattern,
    handleToggleSection,
    toggleSectionLine,
    setSectionLineArmed,
    setFitOpen,
    handleHouseSet,
    houseSet.offered,
    handleReproject,
    handleExportSvg,
    handleExportPdf,
    handleExportDxf,
  ]);

  const draftedSourceName = drawingSourceName(sources, draftedSourceId);

  // The composer's own layout measurements (audit N2) — a colliding or crowded
  // pair of views, or a view off the sheet, in millimetres and the composer's
  // words. The strip below is the only place they show: nothing is printed on
  // the drawing or its exports (BIKE2-DRAWING-SCALE).
  const layoutIssues = composed?.layout_issues ?? [];
  const moved = movedIds.join();
  const paper = useMemo(
    () =>
      composed && withoutDimensions(composed, moved ? moved.split(",") : []),
    [composed, moved],
  );
  // Which views carry a hand-dragged placement: those are the only ones a
  // "return to auto-layout" fix can act on (the composer honours an
  // `auto_place: false` position verbatim, which is how a collision gets made).
  const handPlacedViews = useMemo(() => {
    const set = new Set<ViewProjection>();
    for (const view of views) {
      if (view.auto_place === false) set.add(view.projection);
    }
    return set;
  }, [views]);

  // One key per view, in the order the Views panel lists them.
  const viewKeys = useMemo(() => [...viewRowsByKey(views).keys()], [views]);

  const drawnScale = sheetScale(sheet, views);
  const chooseScale = (value: string) => {
    const scale = parseScale(value);
    if (scale !== null) setup.handleSheetScale(scale);
  };
  const fitOffers =
    sheet !== null ? (
      <FitOffers
        fit={setup.fit}
        failed={setup.fitFailed}
        sheet={sheet}
        scale={drawnScale}
        busy={releaseBusy}
        onTake={setup.handleTakeFit}
      />
    ) : null;

  const alerts =
    houseSet.saveError === null
      ? actionErrors
      : [...actionErrors, houseSet.saveError];
  const projecting =
    evalQuery.isFetching || partTreeQuery.isFetching || sheetQuery.isFetching;

  return (
    <div className="flex h-full flex-col">
      <DrawingHeader
        drawingId={drawingId}
        data={data}
        projecting={busy || projecting}
        exports={exportTools}
        inTurn={inTurn}
        refresh={drawingQuery.refetch}
      />
      <TopToolbar>
        {/* Only once the drawing has loaded — otherwise the band invites "Lay
            out" against a not-yet-known doc_version (a stale-OCC race). */}
        {drawingQuery.isSuccess ? (
          <DrawingCommandBand
            sources={sources}
            selectedSourceId={selectedSourceId}
            onSelectSource={setSelectedSourceId}
            sourceKind={effectiveSourceKind}
            scaleValue={effectiveScaleValue}
            onSelectScale={hasLayout ? chooseScale : setScaleValue}
            sizeValue={effectiveSize}
            onSelectSize={hasLayout ? setup.handleSheetSize : selectSize}
            fit={{
              open: setup.fitOpen,
              onToggle: () => setup.setFitOpen(!setup.fitOpen),
            }}
            paperOrientation={paperOrientation}
            paperScale={paperScale}
            hasLayout={hasLayout}
            isFlatPattern={isFlatPatternSheet}
            draftedSourceName={draftedSourceName}
            onLayout={handleLayout}
            onFlatPattern={handleFlatPattern}
            onToggleSection={handleToggleSection}
            sectionOpen={sectionOpen}
            sectionLine={{
              armed: sectionLineArmed,
              enabled: canSectionLine && !sectionLineBusy,
              onToggle: toggleSectionLine,
            }}
            onHouseSet={houseSet.offered ? handleHouseSet : undefined}
            houseSetElsewhere={houseSet.elsewhere}
            onReproject={handleReproject}
            busy={busy || projecting}
            history={history}
          />
        ) : null}

        {/* The section-view author hangs from the band into the viewport (the
            sketch strip's offset-plane idiom), so the Sheet actions stay one
            row above. Pre-layout only — a section is a lone-view sheet in v1. */}
        {sectionOpen && !hasLayout ? (
          <BandOverlay className="left-3">
            <SectionAuthorPanel
              datumPlanes={sectionDatumOptions}
              loadingDatums={sectionPartTreeQuery.isFetching}
              onCut={handleAuthorSection}
              onClose={() => setSectionOpen(false)}
              busy={busy}
              error={sectionError}
            />
          </BandOverlay>
        ) : null}
        {setup.fitOpen && hasLayout ? (
          <BandOverlay className="left-3 max-w-lg border border-hairline bg-anvil px-3 py-2 shadow-float">
            {fitOffers}
          </BandOverlay>
        ) : null}
      </TopToolbar>

      <div className="flex min-h-0 grow">
        <main
          ref={mainRef}
          className="relative min-w-0 grow overflow-hidden bg-carbide"
          {...menus.gesture}
        >
          {/* The bench under the sheet — same grid the viewport + registers use. */}
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_38%,theme(colors.anvil),theme(colors.carbide)_72%)]"
            aria-hidden="true"
          />

          {/* The sheet switcher (FINDINGS #18) — move between the drawing's sheets,
            add a new one. Appears once the drawing has a sheet (post-layout). */}
          {tree && sheetCount > 0 ? (
            <SheetTabs
              sheets={tree.sheets}
              activeIndex={activeIndex}
              onSelect={setActiveSheetIndex}
              onAdd={handleAddSheet}
              adding={addingSheet}
              sheet={sheet}
              fit={orientationFit}
              drawnScale={
                effectiveScaleValue === AUTO_SCALE
                  ? (paperScale ?? "1:1")
                  : effectiveScaleValue
              }
              onFlipConvention={handleFlipConvention}
              onFlipOrientation={handleFlipOrientation}
              onUnit={(dimension_unit) => handleSheetEdit({ dimension_unit })}
              reheading={releaseBusy}
            />
          ) : null}

          {drawingQuery.isError ? (
            <CenterNote
              testId="drawing-load-error"
              tone="error"
              title="Drawing could not be loaded"
              body={
                drawingQuery.error instanceof Error
                  ? drawingQuery.error.message
                  : "Reload and try again."
              }
            />
          ) : !tree ? (
            <CenterNote
              testId="drawing-loading"
              tone="quiet"
              title="Loading drawing…"
              body="Fetching the sheet."
            />
          ) : hasLayout && sheet && composed ? (
            // Reserve the right gutter for the Views panel so the paper never
            // slides under it (the panel would clip the sheet's framed corner).
            // The check strip stacks ABOVE the paper rather than floating over it:
            // a diagnostic that covers the geometry it is about is not a
            // diagnostic. It only occupies rows when there is something to say.
            <div
              className={`absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 sm:p-10 ${outputOpen ? "" : "lg:pr-[22rem]"} ${
                // The check strip needs clearance from the sheet switcher, which
                // floats in this same top-left margin; without it the two touch at
                // narrow widths. Only paid for when the strip is there.
                layoutIssues.length > 0 ||
                assemblyPartial !== null ||
                assemblyFailedParts.length + incompleteParts.length > 0
                  ? "pt-12 sm:pt-12"
                  : ""
              }`}
            >
              {/* The assembly's mates did not all solve, so the views draw its
                parts where the solve left them — the Output button's "partial",
                carried onto the paper (QA 2026-10-10). */}
              {assemblyPartial !== null && draftedSourceId !== null ? (
                <Notice
                  role="status"
                  label="Partial"
                  tone="flag"
                  data-testid="drawing-assembly-partial"
                  className="w-full max-w-3xl shrink-0"
                  action={{
                    label: "Open assembly",
                    testId: "drawing-assembly-partial-open",
                    onClick: () =>
                      void navigate({
                        to: "/assemblies/$assemblyId",
                        params: { assemblyId: draftedSourceId },
                      }),
                  }}
                >
                  {capitalise(assemblyPartial)} in{" "}
                  {drawingSourceName(sources, draftedSourceId) ??
                    "the assembly"}
                  , so these views draw the {PARTIAL_POSE_CLAUSE}.
                </Notice>
              ) : null}
              <SheetIssueStrip
                issues={layoutIssues}
                handPlaced={handPlacedViews}
                onAutoPlace={setup.handleAutoPlaceViews}
                busy={releaseBusy}
                fit={fitOffers}
                failedParts={assemblyFailedParts}
                incompleteParts={incompleteParts}
                onOpenPart={handleOpenPart}
              />
              <div className="relative min-h-0 w-full grow">
                <DrawingSheet
                  svgRef={sheetSvgRef}
                  composed={paper ?? composed}
                  views={shownViews}
                  resultByProjection={resultByProjection}
                  selectedEdgeKey={selectedEdgeKey}
                  armedEdgeKeys={armedEdgeKeys}
                  selectedVertexKeys={selectedVertexKeys}
                  endpointPickActive={endpointPickActive}
                  placementBusy={releaseBusy || sheetRearranged}
                  dimensionGhost={placingGhost}
                  placedGhosts={placedGhosts}
                  movingDimensionId={placementReplaces(authoring)}
                  onPickEdge={handlePickEdge}
                  onPickEndpoint={handlePickEndpoint}
                  centres={{
                    selectedKeys: selectedCentreKeys,
                    onPick: handlePickCentre,
                  }}
                  onPlaceView={setup.handlePlaceView}
                  onDropWait={exportTools.waitForDrop}
                  onPlacePointer={
                    menus.lit === null ? handlePlacePointer : undefined
                  }
                  menu={menus.lit}
                  notes={sectionLineArmed ? undefined : notes.onSheet}
                  onPlaceCommit={handlePlaceClick}
                  onPlaceRelease={handlePlaceRelease}
                  onGrabDimension={handleGrabFromSheet}
                  onResetView={setup.handleResetView}
                  onEditCell={sectionLineArmed ? undefined : handleEditCell}
                />
                {editingCell === "size" || editingCell === "scale" ? (
                  <SheetCellSelect
                    key={editingCell}
                    svgRef={sheetSvgRef}
                    composed={composed}
                    cellKey={editingCell}
                    label={
                      editingCell === "size" ? "Sheet size" : "Sheet scale"
                    }
                    value={
                      editingCell === "size" ? sheet.size : effectiveScaleValue
                    }
                    onChoose={
                      editingCell === "size"
                        ? (size) => setup.handleSheetSize(size as SheetSize)
                        : chooseScale
                    }
                    onClose={() => setEditingCell(null)}
                  >
                    {(editingCell === "size"
                      ? sheetSizeOptions(sheet.orientation)
                      : scaleChoices(drawnScale)
                    ).map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </SheetCellSelect>
                ) : editingCell !== null ? (
                  <SheetCellEditor
                    key={editingId}
                    gone={editingGone}
                    svgRef={sheetSvgRef}
                    composed={composed}
                    cellKey={editingCell}
                    kept={keptText(editingCell)}
                    onCommit={handleCommitCell}
                    onMove={setEditingCell}
                    onClose={() => setEditingCell(null)}
                  />
                ) : null}
                {notes.editing !== null ? (
                  <SheetNoteEditor
                    key={`${notes.editing.id} ${notes.editing.refused !== null}`}
                    svgRef={sheetSvgRef}
                    noteId={notes.editing.id}
                    text={notes.editing.text}
                    refused={notes.editing.refused}
                    onCommit={(text) =>
                      notes.editing && handleEditNote(notes.editing, text)
                    }
                    onClose={notes.closeEditor}
                  />
                ) : null}
                {sectionLineArmed ? (
                  <SectionLineTool
                    svgRef={sheetSvgRef}
                    views={composed.views ?? []}
                    resultByProjection={resultByProjection}
                    onDraw={handleDrawSection}
                  />
                ) : null}
              </div>
            </div>
          ) : hasLayout && sheet && sheetQuery.isError ? (
            <CenterNote
              testId="drawing-compose-error"
              tone="error"
              title="Sheet could not be composed"
              body={
                sheetQuery.error instanceof Error
                  ? sheetQuery.error.message
                  : "Reload and try again."
              }
            />
          ) : hasLayout && sheet ? (
            <CenterNote
              testId="drawing-composing"
              tone="quiet"
              title="Composing sheet…"
              body="Placing the standard views."
            />
          ) : (
            <SetupHint
              hasParts={parts.length > 0}
              size={effectiveSize}
              orientation={paperOrientation}
              fit={orientationFit}
              onFlipPaper={handleFlipPaper}
              busy={releaseBusy || busy}
            />
          )}

          {/* Honest projection-failure banner (part produced no body). */}
          {evaluation?.part_error ? (
            <div
              role="alert"
              data-testid="drawing-part-error"
              className="absolute bottom-3 left-3 max-w-sm border border-flag bg-anvil px-3 py-2"
            >
              <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
                Projection failed
              </span>
              <span className="mt-1 block font-body text-xs text-mist">
                {evaluation.part_error.message}
              </span>
            </div>
          ) : null}

          <UnsavedTextAlert
            items={[...unsaved, ...notes.unsavedNotes]}
            onDismiss={() => {
              dismissUnsaved();
              notes.dismissUnsavedNotes();
            }}
          />
          <HistoryErrorAlert
            error={historyError}
            onDismiss={dismissHistoryError}
          />
          {alerts.length > 0 ? (
            <div
              role="alert"
              data-testid="drawing-action-error"
              className="absolute bottom-3 left-3 max-w-sm border border-flag bg-anvil px-3 py-2"
            >
              <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
                Not done
              </span>
              <span className="mt-1 block whitespace-pre-line font-body text-xs text-mist">
                {alerts.join("\n")}
              </span>
              <button
                type="button"
                onClick={() => {
                  setActionError(null);
                  houseSet.dismissSaveError();
                }}
                className="mt-2 font-display text-2xs uppercase tracking-[0.14em] text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {hasLayout ? (
            // A 2D sheet has no r3f gizmo cube, so reclaim the default right-panel
            // bottom clearance that reserves space for it (frontend-QA P2).
            <FloatingPanel
              side="right"
              title="Views"
              id="drawing-views"
              asked={menus.panelAsked}
              maxHeightClassName="max-h-[calc(100%-4.5rem)]"
            >
              <div className="flex flex-col gap-3">
                {propertiesOf !== null ? (
                  <DimensionProperties
                    key={`${propertiesOf.id} ${menus.startTolerance(propertiesOf.id) ?? ""}`}
                    startWith={menus.startTolerance(propertiesOf.id)}
                    dimension={propertiesOf}
                    printed={printedById.get(propertiesOf.id)}
                    sheetUnit={sheet?.dimension_unit ?? "mm"}
                    busy={releaseBusy || dimBusy}
                    onSave={(...form) =>
                      handleSaveDimension(propertiesOf.id, ...form)
                    }
                    onMove={() => {
                      setEditingDimension(null);
                      handleMoveFromPanel(propertiesOf.id);
                    }}
                    onClose={() => setEditingDimension(null)}
                  />
                ) : null}
                <ViewsPanel
                  projecting={projecting}
                  projections={requestedViews}
                  viewKeys={viewKeys}
                  busy={sectionLineBusy || releaseBusy}
                  dimensions={dimensions}
                  views={views}
                  onScaleView={setup.handleViewScale}
                  onAlignView={setup.handleAlignView}
                  onDeleteSection={handleDeleteSection}
                  onMenu={menus.openViewMenu}
                  resultByProjection={resultByProjection}
                  composedByProjection={composedByProjection}
                />
                <BendSchedulePanel
                  rows={
                    resultByProjection.get("flat_pattern")?.bend_table ?? []
                  }
                />
                <DimensionsPanel
                  dimensions={dimensions}
                  measuredById={measuredById}
                  printedById={printedById}
                  busy={dimBusy}
                  movingId={placementReplaces(authoring)}
                  onEdit={setEditingDimension}
                  onMove={handleMoveFromPanel}
                  onDelete={handleDeleteDimension}
                  onHeal={handleHealDimension}
                  onMenu={menus.openDimensionMenu}
                />
                {sheet !== null ? (
                  <ReleasePanel
                    sheet={sheet}
                    busy={releaseBusy}
                    onEdit={handleSheetEdit}
                  />
                ) : null}
                <NotesPanel
                  annotations={annotations}
                  busy={noteBusy}
                  asked={notes.noteAsked}
                  onForget={notes.forgetNote}
                  onAdd={handleAddNote}
                  onDelete={handleDeleteNote}
                  onEdit={notes.onSheet.onEdit}
                  onMove={(id) => {
                    setAuthoring(IDLE);
                    setSectionLineArmed(false);
                    notes.onSheet.onCarry(id, null);
                  }}
                  onMenu={menus.openNoteMenu}
                />
                <PartsListPanel
                  sourceKind={effectiveSourceKind}
                  lines={bomQuery.data?.lines ?? []}
                  total={
                    (bomQuery.data?.structure === "parts_only"
                      ? bomQuery.data.total_parts
                      : bomQuery.data?.total_instances) ?? 0
                  }
                  structure={partsListStructure}
                  structureBusy={partsListBusy}
                  onStructureChange={setPartsListStructure}
                  loading={bomQuery.isLoading}
                  error={bomQuery.error}
                  onOpen={handleOpenBomLine}
                  onMenu={menus.openLineMenu}
                />
                {/* The cut list of the drafted document, beside its parts list
                  (SolidWorks places a weldment cut list table on the sheet). */}
                {draftedSourceId !== null ? (
                  <CutListPanel
                    kind={effectiveSourceKind}
                    documentId={draftedSourceId}
                    revision={`${partTreeQuery.data?.tree_version ?? "assembly"}`}
                    onlyWithStock
                  />
                ) : null}
              </div>
            </FloatingPanel>
          ) : null}

          {/* One chip for the whole authoring gesture: the "pick the second …"
            hint while a two-pick dimension is in progress, then "click to
            place" once the measurement is settled. Same chip, next sentence —
            placing is a continuation of the pick, not a new mode. Non-modal so
            the sheet stays live; Esc steps back one stage. */}
          {sectionLineArmed ? (
            <div
              role="status"
              data-testid="section-line-hint"
              className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 border border-brass/60 bg-anvil px-3 py-1.5 font-display text-2xs uppercase tracking-[0.16em] text-brass shadow-float"
            >
              Section: click a view (a hole center snaps), then click to set the
              line · Esc cancels
            </div>
          ) : null}
          {notes.onSheet.moving !== null ? (
            <div
              role="status"
              data-testid="note-move-hint"
              className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 border border-brass/60 bg-anvil px-3 py-1.5 shadow-float"
            >
              <span className="font-display text-2xs whitespace-nowrap uppercase tracking-[0.16em] text-brass">
                Click to place the note
              </span>
              <span className="font-body text-2xs whitespace-nowrap text-gauge">
                Arrows nudge · Enter places · Esc cancels
              </span>
            </div>
          ) : null}
          {hint ? (
            <div
              role="status"
              data-testid="dimension-pick-hint"
              className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 items-center gap-2 border border-brass/60 bg-anvil px-3 py-1.5 shadow-float"
            >
              <span className="font-display text-2xs whitespace-nowrap uppercase tracking-[0.16em] text-brass">
                {hint}
              </span>
              {/* THE PRECISION FALLBACK, not the live reading. The number you are
                watching rides the ghost on the paper (see PlacementGhostLayer);
                this is the field you reach for when the answer is exactly -25.
                Sheet millimetres: a distance on the PAPER, not in the model, so
                it is unit-free by nature — an A3 sheet is 420 mm whatever the
                part is drawn in. The chip stays pointer-transparent so it can
                never swallow a placement click; only the cell takes input. */}
              {placingOffsetMm !== null ? (
                <NumberField
                  layout="inline"
                  label="Offset"
                  unit="mm"
                  className="pointer-events-auto w-[13rem] shrink-0"
                  ref={offsetFieldRef}
                  data-testid="dimension-offset-field"
                  data-offset-mm={placingOffsetMm.toFixed(2)}
                  aria-label="Dimension offset in sheet millimeters"
                  value={offsetText}
                  onChange={(event) => handleOffsetTyped(event.target.value)}
                  onFocus={() => setOffsetDraft(offsetText)}
                  onBlur={() => setOffsetDraft(null)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      commitPlacementRef.current();
                      return;
                    }
                    // Up/Down keep nudging while the caret is in the cell (the
                    // numeric-field convention); Left/Right stay caret motion.
                    const sense =
                      event.key === "ArrowUp"
                        ? 1
                        : event.key === "ArrowDown"
                          ? -1
                          : 0;
                    if (sense !== 0) {
                      event.preventDefault();
                      const step = event.shiftKey
                        ? PLACE_NUDGE_MM * 5
                        : PLACE_NUDGE_MM;
                      setOffsetDraft(null);
                      setAuthoring((state) =>
                        nudgePlacement(state, 0, -sense, step),
                      );
                    }
                  }}
                />
              ) : null}
              <span className="font-body text-2xs whitespace-nowrap text-gauge">
                {authoring.kind === "placing"
                  ? placingOffsetMm !== null
                    ? "Type a value · arrows nudge · Enter places · Esc back"
                    : "Arrows nudge · Enter places · Esc back"
                  : "Esc to cancel"}
              </span>
            </div>
          ) : null}

          {/* The gated dimension author menu — opens by the completing pick. A
            backdrop closes it on an outside click; it renders only for a menu
            state (a single-edge / two-edge / two-endpoint selection), never
            while a second pick is still being made. */}
          {anchor && menuActionList.length > 0 ? (
            <>
              <div
                // Same layer as the menu it dismisses (the menu is the later
                // sibling, so it paints above) — the scrim must cover EVERY
                // page-level surface, including the band.
                className="fixed inset-0 z-menu"
                aria-hidden="true"
                onClick={() => setAuthoring(IDLE)}
              />
              <DimensionAuthorMenu
                actions={menuActionList}
                x={anchor.x}
                y={anchor.y}
                busy={dimBusy}
                onChoose={handleChooseAction}
                onClose={() => setAuthoring(IDLE)}
              />
            </>
          ) : null}
        </main>
        <OutputDock />
      </div>
      {menus.menu}
    </div>
  );
}
