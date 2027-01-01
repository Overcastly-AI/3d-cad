/** The part before one step of the timeline, and what the step changed. */
import type { GatewayClient, components } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { envelopeMessage } from "./envelope";
import { geometryBusy } from "./geometryBusy";

export type StepShape = components["schemas"]["StepShape"];

/** @param solids wait for what the step added and cut, on a long part. */
export async function fetchStepShape(
  partId: string,
  featureId: string,
  solids: boolean,
  signal: AbortSignal,
  client: GatewayClient = gatewayClient,
): Promise<StepShape> {
  const { data, error, response } = await client.GET(
    "/api/v1/parts/{part_id}/features/{feature_id}/shape",
    {
      params: {
        path: { part_id: partId, feature_id: featureId },
        query: { solids },
      },
      signal,
    },
  );
  if (data !== undefined) return data;
  const message = envelopeMessage(error, "The step could not be drawn.");
  throw geometryBusy(response, message) ?? new Error(message);
}
