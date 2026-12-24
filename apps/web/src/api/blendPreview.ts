/**
 * The shaded fillet/chamfer preview: the geometry service builds the draft
 * blend on the body before it, exactly as the feature would, and answers with
 * the result's mesh and which of its faces the blend made. Types come from the
 * generated client.
 */
import type { components, GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { envelopeCode, envelopeMessage } from "./envelope";
import { previewBusy } from "./geometryBusy";
import { MeasureError } from "./measure";

export type BlendPreviewRequest = components["schemas"]["BlendPreviewRequest"];
export type BlendPreviewResult = components["schemas"]["BlendPreviewResult"];

export async function fetchBlendPreview(
  request: BlendPreviewRequest,
  /** Aborts a superseded preview; geometry then skips it if still queued. */
  signal?: AbortSignal,
  client: GatewayClient = gatewayClient,
): Promise<BlendPreviewResult> {
  const { data, error, response } = await client.POST(
    "/api/v1/geometry/blend-preview",
    { body: request, signal },
  );
  if (error !== undefined) {
    const message = envelopeMessage(
      error,
      "The result could not be previewed.",
    );
    throw (
      previewBusy(response, message) ??
      new MeasureError(envelopeCode(error) ?? "blend_preview_failed", message)
    );
  }
  return data;
}
