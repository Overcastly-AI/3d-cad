/**
 * The rib preview (RIB-WEB): the material a Rib or Web would add, built by the
 * geometry service with the feature's own code. A To Next rib ends where the
 * body is, which only the kernel knows. Types come from the generated client.
 */
import type { components, GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { envelopeCode, envelopeMessage } from "./envelope";
import { fetchEvaluationRequest, MeasureError } from "./measure";
import type { RibParams } from "./partTypes";

export type RibPreviewResult = components["schemas"]["RibPreviewResult"];

/**
 * The rib `params` would add to part `partId`, on the body before
 * `beforeFeatureId` (the rib under edit) or the tip when creating.
 */
export async function fetchRibPreview(
  partId: string,
  beforeFeatureId: string | null,
  params: RibParams,
  client: GatewayClient = gatewayClient,
): Promise<RibPreviewResult> {
  const tree = await fetchEvaluationRequest(
    partId,
    beforeFeatureId ?? undefined,
    client,
  );
  const { data, error } = await client.POST("/api/v1/geometry/rib-preview", {
    body: { tree, params },
  });
  if (error !== undefined) {
    throw new MeasureError(
      envelopeCode(error) ?? "rib_preview_failed",
      envelopeMessage(error, "The rib could not be previewed."),
    );
  }
  return data;
}
