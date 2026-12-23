/**
 * The rib preview (RIB-WEB): the material a Rib or Web would add, built by the
 * geometry service with the feature's own code. A To Next rib ends where the
 * body is, which only the kernel knows. Types come from the generated client.
 */
import type { components, GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { envelopeCode, envelopeMessage } from "./envelope";
import { previewBusy } from "./geometryBusy";
import { MeasureError } from "./measure";

export type RibPreviewResult = components["schemas"]["RibPreviewResult"];

export type RibPreviewRequest = components["schemas"]["RibPreviewRequest"];

/** The rib `request.params` would add to the body of `request.tree`. */
export async function fetchRibPreview(
  request: RibPreviewRequest,
  /** Aborts a superseded preview; geometry then skips it if still queued. */
  signal?: AbortSignal,
  client: GatewayClient = gatewayClient,
): Promise<RibPreviewResult> {
  const { data, error, response } = await client.POST(
    "/api/v1/geometry/rib-preview",
    { body: request, signal },
  );
  if (error !== undefined) {
    const message = envelopeMessage(error, "The rib could not be previewed.");
    throw (
      previewBusy(response, message) ??
      new MeasureError(envelopeCode(error) ?? "rib_preview_failed", message)
    );
  }
  return data;
}
