/**
 * Fillet/chamfer edge-selection preview (FILLET-RULES): which edges a selector
 * takes on the body before the feature, resolved by the geometry service
 * exactly as the feature resolves it. Types come from the generated client.
 */
import type { components, GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { envelopeCode, envelopeMessage } from "./envelope";
import { previewBusy } from "./geometryBusy";
import { fetchEvaluationRequest, MeasureError } from "./measure";
import type { EdgeSelector } from "./partTypes";

export type EdgePreviewResult = components["schemas"]["EdgePreviewResult"];
export type PreviewEdge = components["schemas"]["PreviewEdge"];
/** The corner an edge makes, or a blend face fills or cuts. */
export type BlendCorner = PreviewEdge["corner"];

/**
 * The edges `edges` takes on part `partId`, on the body before
 * `beforeFeatureId` (the feature under edit) or the tip when creating.
 */
export async function fetchEdgePreview(
  partId: string,
  beforeFeatureId: string | null,
  edges: EdgeSelector,
  chamfer: boolean,
  client: GatewayClient = gatewayClient,
): Promise<EdgePreviewResult> {
  const tree = await fetchEvaluationRequest(
    partId,
    beforeFeatureId ?? undefined,
    client,
  );
  const { data, error, response } = await client.POST(
    "/api/v1/geometry/edge-preview",
    { body: { tree, edges, chamfer } },
  );
  if (error !== undefined) {
    const message = envelopeMessage(error, "The edges could not be previewed.");
    throw (
      previewBusy(response, message) ??
      new MeasureError(envelopeCode(error) ?? "edge_preview_failed", message)
    );
  }
  return data;
}
