/**
 * Drawings data layer — drawing / sheet / view CRUD and the standard-view
 * projection, all proxied through the gateway. Every type comes from the
 * generated `@loft/ts-client` (pydantic → OpenAPI → TS; CLAUDE.md DRY rule);
 * this module never hand-writes an API shape, and each function surfaces the
 * server envelope's own message on failure.
 */
import type { components, GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { asRefusal, envelopeCode, envelopeMessage } from "./envelope";

export type DrawingResponse = components["schemas"]["DrawingResponse"];
export type DrawingTreeResponse = components["schemas"]["DrawingTreeResponse"];
export type SheetContent = components["schemas"]["SheetContent"];
export type SheetResponse = components["schemas"]["SheetResponse"];
export type SheetCreate = components["schemas"]["SheetCreate"];
export type SheetUpdate = components["schemas"]["SheetUpdate"];
/** Which BOM structure a sheet's parts list shows (stored on the sheet). */
export type PartsListStructure = SheetResponse["parts_list_structure"];
export type ViewResponse = components["schemas"]["ViewResponse"];
export type ViewCreate = components["schemas"]["ViewCreate"];
export type ViewScale = components["schemas"]["ViewScale"];
/** What a view references: a part, or an assembly (§7 — the assembly compound). */
export type RefDocumentKind = ViewResponse["ref_document_kind"];
/** World-mm AABB of a body/compound — the shape both a part's mass properties
 * and an assembly's solved extents report (one schema, two sources). */
export type BoundingBox = components["schemas"]["BoundingBox"];
/** The SOLVED compound's extents + the solve they came out of (§4). */
export type AssemblyExtentsResponse =
  components["schemas"]["AssemblyExtentsResponse"];
/** A part that produced no body, with how many occurrences it leaves out. */
export type OmittedPart = components["schemas"]["OmittedPart"];
/** A drawing sheet's numbered bill of materials (design §7 BOM). */
export type DrawingBomResponse = components["schemas"]["DrawingBomResponse"];
/** One numbered parts-list line: item number + resolved name + quantity. */
export type DrawingBomLine = components["schemas"]["DrawingBomLine"];
/** A section view's cutting plane + half selection (drawings-section.md §1). The
 * `plane` is the EXACT `GeomRef` union a sketch's plane uses (DatumPlaneRef |
 * FeatureRef) — no parallel plane taxonomy (DRY). */
export type SectionViewParams = components["schemas"]["SectionViewParams"];
export type SheetPoint = components["schemas"]["SheetPoint"];
export type SheetSize = SheetResponse["size"];
export type ViewProjection = ViewResponse["projection"];
export type EvaluateDrawingViewsRequest =
  components["schemas"]["EvaluateDrawingViewsRequest"];
export type EvaluateDrawingViewsResult =
  components["schemas"]["EvaluateDrawingViewsResult"];
export type DrawingViewResult = components["schemas"]["DrawingViewResult"];
export type ProjectedViewEdge = components["schemas"]["ProjectedViewEdge"];
export type ProjectedPoint = components["schemas"]["ProjectedPoint"];
export type EdgeSignature = components["schemas"]["EdgeSignature"];
export type DimensionResponse = components["schemas"]["DimensionResponse"];
/** The discriminated dimension params union (linear | diameter | radius | angular). */
export type DimensionParams = DimensionResponse["dimension"];
export type DimensionCreate = components["schemas"]["DimensionCreate"];
export type AnnotationResponse = components["schemas"]["AnnotationResponse"];
/** The v1 annotation params (a free-text note: text + sheet point). */
export type NoteAnnotationParams =
  components["schemas"]["NoteAnnotationParams"];
export type AnnotationCreate = components["schemas"]["AnnotationCreate"];
export type DrawingDimensionInput =
  components["schemas"]["DrawingDimensionInput"];
export type MeasuredDimension = components["schemas"]["MeasuredDimension"];
export type MeasuredDimensionResult =
  components["schemas"]["MeasuredDimensionResult"];
/** Where a measured dimension's reference(s) landed on the CURRENT body
 * (topological-naming §11): `tier` says whether the stored signature matched
 * verbatim (`exact`) or had to be re-anchored on its rebuild invariant
 * (`durable`), and `primary`/`secondary` carry the signatures to heal it with. */
export type DimensionAnchor = components["schemas"]["DimensionAnchor"];

// --- Composed sheet (DE-1c: the single server-side placement source) ---------
// The gateway `/sheet` route returns a fully-placed `ComposedSheet` — every
// coordinate already in FINAL sheet-mm SVG space (y-flip applied). The sheet
// renderer draws these primitives verbatim; the client no longer computes any
// layout/transform (the placement engine moved server-side, parity-gated DE-1a).
export type ComposedSheet = components["schemas"]["ComposedSheet"];
export type ComposedView = components["schemas"]["ComposedView"];
export type ComposedPoint = components["schemas"]["ComposedPoint"];
export type ComposedTitleBlock = components["schemas"]["ComposedTitleBlock"];
export type ComposedLineEdge = components["schemas"]["ComposedLineEdge"];
export type ComposedCircleEdge = components["schemas"]["ComposedCircleEdge"];
export type ComposedPolylineEdge =
  components["schemas"]["ComposedPolylineEdge"];
/** The discriminated placed-edge union (line | circle | polyline). */
export type ComposedEdge =
  ComposedLineEdge | ComposedCircleEdge | ComposedPolylineEdge;
/** A flat-pattern sheet's placed bend-table block — anchor rect + per-bend rows
 * (sheet-metal.md §7). Null for every standard (HLR) sheet. */
export type ComposedBendTable = components["schemas"]["ComposedBendTable"];
/** A placed free-text note annotation — text at a sheet point (design §2.2). */
export type ComposedNote = components["schemas"]["ComposedNote"];
/** A section view's placed crosshatch — the ANSI 45° cut-face fill
 * (drawings-section.md §5); null for every non-section view. */
export type ComposedHatch = components["schemas"]["ComposedHatch"];
/** An automatic centre mark on a circle seen end-on (QA-DRAWING-CENTRE-MARKS). */
export type ComposedCentreMark = components["schemas"]["ComposedCentreMark"];
export type ComposedSectionLine = components["schemas"]["ComposedSectionLine"];
export type SectionCutLine = components["schemas"]["SectionCutLine"];
/** A hole-centre linear measurement: a straight edge to a centre. */
export type EdgeToCentreMeasurement =
  components["schemas"]["EdgeToCentreMeasurement"];
/** A hole-centre linear measurement: centre to centre, with an orientation. */
export type CentreToCentreMeasurement =
  components["schemas"]["CentreToCentreMeasurement"];
/** How a centre-to-centre dimension runs: aligned, horizontal or vertical. */
export type LinearOrientation = NonNullable<
  CentreToCentreMeasurement["orientation"]
>;
/** One bend-table fold row (bend id, angle, radius, direction, allowance). */
export type BendTableRow = components["schemas"]["BendTableRow"];
/** The typed per-view/-feature error envelope (code + human message). */
export type FeatureError = components["schemas"]["FeatureError"];
export type ComposedMeasuredDimension =
  components["schemas"]["ComposedMeasuredDimension"];
export type ComposedDimensionError =
  components["schemas"]["ComposedDimensionError"];
/** The discriminated placed-dimension union (measured | error). */
export type ComposedDimension =
  ComposedMeasuredDimension | ComposedDimensionError;
/** Two placed views that collide (`views_overlap`, an error) or nearly do
 * (`views_crowded`, a warning), or one view whose ink leaves the drafting border
 * (`off_sheet`, an error), measured in millimetres by the composer — the
 * sheet-level diagnostic every serializer stamps as a banner (audit N2). */
export type ComposedLayoutIssue = components["schemas"]["ComposedLayoutIssue"];

/**
 * The chosen name already belongs to another of the caller's drawings
 * (documents enforces a per-owner unique index → gateway 409). Typed so the
 * register can pin it to the name field, mirroring `PartNameTakenError`.
 */
export class DrawingNameTakenError extends Error {
  constructor(
    readonly drawingName: string,
    message: string,
  ) {
    super(message);
    this.name = "DrawingNameTakenError";
  }
}

/**
 * The write raced another edit (422 `stale_drawing_version`). Typed so undo and
 * redo can resync quietly, as `StaleAssemblyVersionError` does.
 */
export class StaleDrawingVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StaleDrawingVersionError";
  }
}

/** A refused edit of a drawing: stale is typed, the rest as the server says it. */
function drawingWriteError(error: unknown, fallback: string): Error {
  const message = envelopeMessage(error, fallback);
  return envelopeCode(error) === "stale_drawing_version"
    ? new StaleDrawingVersionError(message)
    : asRefusal(error, new Error(message));
}

/**
 * Step the drawing's history back or forward (DRAW-NO-UNDO): the restored tree
 * with every id kept, or the current tree unchanged at either end.
 */
export async function stepDrawingHistory(
  drawingId: string,
  step: "undo" | "redo",
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<DrawingTreeResponse> {
  const { data, error } = await client.POST(
    step === "undo"
      ? "/api/v1/drawings/{drawing_id}/undo"
      : "/api/v1/drawings/{drawing_id}/redo",
    {
      params: { path: { drawing_id: drawingId } },
      body: { expected_version: expectedVersion },
    },
  );
  if (error !== undefined) {
    throw drawingWriteError(
      error,
      step === "undo"
        ? "The last edit could not be undone."
        : "The edit could not be redone.",
    );
  }
  return data;
}

/** The caller's drawings, oldest first (register order). */
export async function fetchDrawings(
  client: GatewayClient = gatewayClient,
): Promise<DrawingResponse[]> {
  const { data, error } = await client.GET("/api/v1/drawings");
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "Your drawings could not be loaded."),
    );
  }
  return data.drawings;
}

/** Create a drawing owned by the caller (201). A duplicate name → 409. */
export async function createDrawing(
  name: string,
  /**
   * File it into this folder on creation (#WS2), or null for unfiled. ONE call
   * on purpose: a create-then-move pair could fail between the two and leave a
   * document somewhere the user did not put it.
   */
  folderId: string | null = null,
  client: GatewayClient = gatewayClient,
): Promise<DrawingResponse> {
  const { data, error } = await client.POST("/api/v1/drawings", {
    body: { name, folder_id: folderId },
  });
  if (error !== undefined) {
    if (
      envelopeCode(error) === "drawing_name_taken" ||
      envelopeCode(error) === "name_taken"
    ) {
      throw new DrawingNameTakenError(
        name,
        envelopeMessage(error, `A drawing named "${name}" already exists.`),
      );
    }
    throw new Error(
      envelopeMessage(error, "The drawing could not be created."),
    );
  }
  return data;
}

/**
 * Rename one of the caller's drawings under the OCC guard (`expected_version`).
 * A drawing is a pure leaf — nothing references it — so a rename cannot orphan
 * anything; the guard is there because a rename is still a real write.
 */
export async function renameDrawing(
  drawingId: string,
  name: string,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<DrawingResponse> {
  const { data, error } = await client.PATCH("/api/v1/drawings/{drawing_id}", {
    params: { path: { drawing_id: drawingId } },
    body: { name, expected_version: expectedVersion },
  });
  if (error !== undefined) {
    const code = envelopeCode(error);
    if (code === "drawing_name_taken" || code === "name_taken") {
      throw new DrawingNameTakenError(
        name,
        envelopeMessage(error, `A drawing named "${name}" already exists.`),
      );
    }
    if (code === "stale_drawing_version") {
      throw new Error(
        envelopeMessage(
          error,
          "This drawing changed somewhere else. Reopen the register and try again.",
        ),
      );
    }
    throw new Error(
      envelopeMessage(error, "The drawing could not be renamed."),
    );
  }
  return data;
}

/**
 * Copy a drawing's sheets, views, dimensions and annotations (201). The copied
 * views keep pointing at the same part/assembly — a view is a reference — so
 * this duplicates the LAYOUT, never the modelled document. The server names the
 * copy and returns it.
 */
export async function duplicateDrawing(
  drawingId: string,
  client: GatewayClient = gatewayClient,
): Promise<DrawingResponse> {
  const { data, error } = await client.POST(
    "/api/v1/drawings/{drawing_id}/duplicate",
    { params: { path: { drawing_id: drawingId } } },
  );
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The drawing could not be duplicated."),
    );
  }
  return data;
}

/** Delete one of the caller's drawings (204; 404 for unknown/foreign ids). */
export async function deleteDrawing(
  drawingId: string,
  client: GatewayClient = gatewayClient,
): Promise<void> {
  const { error } = await client.DELETE("/api/v1/drawings/{drawing_id}", {
    params: { path: { drawing_id: drawingId } },
  });
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The drawing could not be deleted."),
    );
  }
}

/** The drawing's full sheet → view/dimension/annotation tree + OCC token. */
export async function fetchDrawing(
  drawingId: string,
  client: GatewayClient = gatewayClient,
): Promise<DrawingTreeResponse> {
  const { data, error } = await client.GET("/api/v1/drawings/{drawing_id}", {
    params: { path: { drawing_id: drawingId } },
  });
  if (error !== undefined) {
    const why = envelopeMessage(error, "The drawing could not be loaded.");
    throw asRefusal(error, new Error(why));
  }
  return data;
}

/**
 * `sameStep` marks the second and later writes of ONE gesture (laying out four
 * views, turning the paper): the server folds them into the gesture's undo
 * step, so one Ctrl+Z takes the whole gesture back.
 */
export interface GestureWrite {
  sameStep?: boolean;
}

const stepQuery = (sameStep: boolean | undefined) =>
  sameStep === true ? { same_step: true } : undefined;

/** Append a sheet to a drawing (201; 422 on a stale version). */
export async function createSheet(
  drawingId: string,
  { sameStep, ...body }: SheetCreate & GestureWrite,
  client: GatewayClient = gatewayClient,
): Promise<components["schemas"]["SheetMutationResponse"]> {
  const { data, error } = await client.POST(
    "/api/v1/drawings/{drawing_id}/sheets",
    {
      params: { path: { drawing_id: drawingId }, query: stepQuery(sameStep) },
      body,
    },
  );
  if (error !== undefined) {
    throw drawingWriteError(error, "The sheet could not be added.");
  }
  return data;
}

/**
 * Update a sheet's header: name, size, title block, or the parts list's
 * structure (200 with the bumped `doc_version`; 422 on a stale version).
 */
export async function updateSheet(
  drawingId: string,
  sheetId: string,
  { sameStep, ...body }: SheetUpdate & GestureWrite,
  client: GatewayClient = gatewayClient,
): Promise<components["schemas"]["SheetMutationResponse"]> {
  const { data, error } = await client.PATCH(
    "/api/v1/drawings/{drawing_id}/sheets/{sheet_id}",
    {
      params: {
        path: { drawing_id: drawingId, sheet_id: sheetId },
        query: stepQuery(sameStep),
      },
      body,
    },
  );
  if (error !== undefined) {
    throw drawingWriteError(error, "The sheet could not be updated.");
  }
  return data;
}

/** Append a view referencing a part to a sheet (201; 422 on a stale version). */
export async function createView(
  drawingId: string,
  sheetId: string,
  { sameStep, ...body }: ViewCreate & GestureWrite,
  client: GatewayClient = gatewayClient,
): Promise<components["schemas"]["ViewMutationResponse"]> {
  const { data, error } = await client.POST(
    "/api/v1/drawings/{drawing_id}/sheets/{sheet_id}/views",
    {
      params: {
        path: { drawing_id: drawingId, sheet_id: sheetId },
        query: stepQuery(sameStep),
      },
      body,
    },
  );
  if (error !== undefined) {
    throw drawingWriteError(error, "The view could not be added.");
  }
  return data;
}

/** Take a view off its sheet, with the dimensions drawn on it. */
export async function deleteView(
  drawingId: string,
  viewId: string,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<void> {
  const { error } = await client.DELETE(
    "/api/v1/drawings/{drawing_id}/views/{view_id}",
    {
      params: {
        path: { drawing_id: drawingId, view_id: viewId },
        query: { expected_version: expectedVersion },
      },
    },
  );
  if (error !== undefined) {
    throw drawingWriteError(error, "The view could not be deleted.");
  }
}

/**
 * Author a dimension against a view (201; 422 on a stale version, on a wrong
 * edge/type combo the documents write-time check rejects — e.g. a diameter on a
 * line). Returns the new dimension + the bumped `doc_version`; the caller re-
 * fetches the tree so the stored dimension appears, then re-evaluates to measure
 * it. The value is ALWAYS taken from the model server-side (design §3.1).
 */
export async function createDimension(
  drawingId: string,
  viewId: string,
  body: DimensionCreate,
  client: GatewayClient = gatewayClient,
): Promise<components["schemas"]["DimensionMutationResponse"]> {
  const { data, error } = await client.POST(
    "/api/v1/drawings/{drawing_id}/views/{view_id}/dimensions",
    {
      params: { path: { drawing_id: drawingId, view_id: viewId } },
      body,
    },
  );
  if (error !== undefined) {
    throw drawingWriteError(error, "The dimension could not be added.");
  }
  return data;
}

/**
 * Replace a dimension's whole definition in place (tolerance, places, text,
 * placement, reference), keeping its id, type and order, as one undo step.
 */
export async function updateDimension(
  drawingId: string,
  dimensionId: string,
  body: components["schemas"]["DimensionUpdate"],
  client: GatewayClient = gatewayClient,
): Promise<components["schemas"]["DimensionMutationResponse"]> {
  const { data, error } = await client.PATCH(
    "/api/v1/drawings/{drawing_id}/dimensions/{dimension_id}",
    {
      params: { path: { drawing_id: drawingId, dimension_id: dimensionId } },
      body,
    },
  );
  if (error !== undefined) {
    throw drawingWriteError(error, "The dimension could not be changed.");
  }
  return data;
}

/**
 * Delete a dimension (200 with the updated tree; the delete bumps `doc_version`).
 * `expectedVersion` guards the optimistic-concurrency counter.
 */
export async function deleteDimension(
  drawingId: string,
  dimensionId: string,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<DrawingTreeResponse> {
  const { data, error } = await client.DELETE(
    "/api/v1/drawings/{drawing_id}/dimensions/{dimension_id}",
    {
      params: {
        path: { drawing_id: drawingId, dimension_id: dimensionId },
        query: { expected_version: expectedVersion },
      },
    },
  );
  if (error !== undefined) {
    throw drawingWriteError(error, "The dimension could not be deleted.");
  }
  return data;
}

/**
 * Add an annotation (v1: a free-text note) to a sheet (append at the tip; 201
 * with the new note + bumped `doc_version`). `expected_version` guards the
 * optimistic-concurrency counter. The note is placed at its authored sheet
 * point by the composer and drawn on the DOM sheet from `ComposedSheet.notes`.
 */
export async function createAnnotation(
  drawingId: string,
  sheetId: string,
  body: AnnotationCreate,
  client: GatewayClient = gatewayClient,
): Promise<components["schemas"]["AnnotationMutationResponse"]> {
  const { data, error } = await client.POST(
    "/api/v1/drawings/{drawing_id}/sheets/{sheet_id}/annotations",
    {
      params: { path: { drawing_id: drawingId, sheet_id: sheetId } },
      body,
    },
  );
  if (error !== undefined) {
    throw drawingWriteError(error, "The note could not be added.");
  }
  return data;
}

/** Change a note's text, move it, or both; what is left out stays as it is. */
export async function updateAnnotation(
  drawingId: string,
  annotationId: string,
  body: components["schemas"]["AnnotationUpdate"],
  client: GatewayClient = gatewayClient,
): Promise<components["schemas"]["AnnotationMutationResponse"]> {
  const { data, error } = await client.PATCH(
    "/api/v1/drawings/{drawing_id}/annotations/{annotation_id}",
    {
      params: {
        path: { drawing_id: drawingId, annotation_id: annotationId },
      },
      body,
    },
  );
  if (error !== undefined) {
    throw new Error(envelopeMessage(error, "The note could not be changed."));
  }
  return data;
}

/**
 * Delete an annotation (200 with the updated tree; the delete bumps
 * `doc_version`). `expectedVersion` guards the optimistic-concurrency counter.
 */
export async function deleteAnnotation(
  drawingId: string,
  annotationId: string,
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<DrawingTreeResponse> {
  const { data, error } = await client.DELETE(
    "/api/v1/drawings/{drawing_id}/annotations/{annotation_id}",
    {
      params: {
        path: { drawing_id: drawingId, annotation_id: annotationId },
        query: { expected_version: expectedVersion },
      },
    },
  );
  if (error !== undefined) {
    throw drawingWriteError(error, "The note could not be deleted.");
  }
  return data;
}

/**
 * How big is this assembly, SOLVED — the one reading a sheet needs to fit a
 * scale to an assembly source (ASMDRAW-FIT-1b).
 *
 * The assembly twin of the `bounding_box` a part caller reads off
 * `POST /parts/{id}/evaluate`, and the reason it must be a SERVER call rather
 * than a client-side roll-up: `bounding_box` is the union over the instances'
 * MATE-SOLVED world poses, never their authored seeds. On the reference rig
 * (two plates seeded 80 mm apart, then bolted flush) the seeds span 120 mm in x
 * while the solved compound spans 40 — a client that folded the graph's own
 * placements would lay out a sheet for a part that does not exist.
 *
 * `bounding_box` is null when no instance produced a body (an empty assembly):
 * nothing to fit, never a zero box. `status` travels with the numbers, and is
 * deliberately NOT a gate here — geometry's own
 * `test_status_alone_cannot_distinguish_the_two` proves a seating solve and a
 * constraint-free one both report `under_constrained`, so branching on it would
 * behave identically in a world where the route returned seeds.
 *
 * NB this belongs beside its siblings in `../api/assemblies`; it lives here
 * because the drawing fit is its only caller and this batch's territory split
 * gives that file to another builder. Same shape either way — generated client,
 * generated response type, server envelope message on failure.
 */
export async function fetchAssemblyExtents(
  assemblyId: string,
  client: GatewayClient = gatewayClient,
): Promise<AssemblyExtentsResponse> {
  const { data, error } = await client.GET(
    "/api/v1/assemblies/{assembly_id}/extents",
    { params: { path: { assembly_id: assemblyId } } },
  );
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The assembly could not be measured."),
    );
  }
  return data;
}

/**
 * Project a part into its requested standard drawing views: geometry evaluates
 * the part body ONCE then runs exact HLR per view, returning each view's
 * canonically-ordered visible+hidden 2D edges (or a typed per-view error). A
 * bad body / HLR failure is a 200 with a typed error, never a 5xx; the envelope
 * stays reserved for transport/validation failures of this call itself.
 */
export async function evaluateDrawingViews(
  request: EvaluateDrawingViewsRequest,
  client: GatewayClient = gatewayClient,
): Promise<EvaluateDrawingViewsResult> {
  const { data, error } = await client.POST(
    "/api/v1/geometry/drawing/evaluate",
    { body: request },
  );
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The drawing views could not be projected."),
    );
  }
  return data;
}

/**
 * Compose the drawing into a fully-placed {@link ComposedSheet} — the JSON-model
 * twin of the byte export (DE-1b). The gateway does the SAME two-hop aggregation
 * (drawing tree + the referenced part's evaluation-ready feature prefix) then
 * calls geometry's composer, returning placed views/edges/dimensions/title-block
 * in sheet-mm SVG space (y-flip applied). This is the SINGLE placement source the
 * sheet renders from (DE-1c) — the browser no longer computes any layout. The
 * route takes no body; it reads the drawing's persisted state server-side.
 *
 * `sheetId` picks WHICH sheet to compose (the active sheet of a multi-sheet
 * drawing); omitting it composes the first sheet (back-compat). An unknown id is
 * a `sheet_not_found` 404, a sheet with no views a `drawing_not_composable` 422 —
 * both surface the server envelope's own message.
 */
export async function composeDrawingSheet(
  drawingId: string,
  sheetId?: string | null,
  client: GatewayClient = gatewayClient,
): Promise<ComposedSheet> {
  const { data, error } = await client.POST(
    "/api/v1/drawings/{drawing_id}/sheet",
    {
      params: {
        path: { drawing_id: drawingId },
        query: sheetId ? { sheet: sheetId } : undefined,
      },
    },
  );
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The drawing sheet could not be composed."),
    );
  }
  return data;
}

/** The sheet size, and the standard scale, at which this sheet's views fit. */
export async function fetchSheetFit(
  drawingId: string,
  sheetId?: string | null,
  client: GatewayClient = gatewayClient,
): Promise<components["schemas"]["SheetFitResult"]> {
  const { data, error } = await client.POST(
    "/api/v1/drawings/{drawing_id}/sheet/fit",
    {
      params: {
        path: { drawing_id: drawingId },
        query: sheetId ? { sheet: sheetId } : undefined,
      },
    },
  );
  if (error !== undefined) {
    throw new Error(envelopeMessage(error, "No fit could be worked out."));
  }
  return data;
}

/**
 * The sheet's bill of materials — the numbered item list a parts list prints
 * (design §7 BOM). A pure READ MODEL over the source assembly's DIRECT
 * instances: one line per referenced document, `quantity` the instance count,
 * and `item_number` DERIVED from the assembly's stable instance order (never
 * stored on the drawing, so it cannot drift from the assembly it names).
 *
 * `sheetId` picks WHICH sheet to bill; omitting it bills the first, the same
 * default compose/export take. A sheet that drafts a PART is a typed
 * `drawing_bom_source_not_assembly` 422 rather than an empty list — "this
 * assembly has no parts" is a different and false statement — so the caller
 * gates on the source kind and this throw is the backstop, not the UI's path.
 */
export async function fetchDrawingBom(
  drawingId: string,
  sheetId?: string | null,
  client: GatewayClient = gatewayClient,
): Promise<DrawingBomResponse> {
  const { data, error } = await client.GET(
    "/api/v1/drawings/{drawing_id}/bom",
    {
      params: {
        path: { drawing_id: drawingId },
        query: sheetId ? { sheet: sheetId } : undefined,
      },
    },
  );
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The parts list could not be loaded."),
    );
  }
  return data;
}

/**
 * File a drawing into a folder, or un-file it with `folderId: null` (#WS2).
 * See `movePart` for why the response is rendered rather than assumed.
 */
export async function moveDrawing(
  drawingId: string,
  folderId: string | null,
  client: GatewayClient = gatewayClient,
): Promise<DrawingResponse> {
  const { data, error } = await client.POST(
    "/api/v1/drawings/{drawing_id}/move",
    {
      params: { path: { drawing_id: drawingId } },
      body: { folder_id: folderId },
    },
  );
  if (error !== undefined) {
    throw new Error(envelopeMessage(error, "The drawing could not be moved."));
  }
  return data;
}
