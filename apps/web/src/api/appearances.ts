/**
 * Body appearances (APPEARANCE): the part's whole set of appearances,
 * replaced in one `PATCH /parts/{id}` under the tree-version guard, as body
 * renames are. An appearance is display metadata: it changes no geometry, no
 * mass and no export but the STEP colour.
 */
import type { GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { envelopeMessage } from "./envelope";
import type { BodyAppearance, PartResponse } from "./parts";

export async function updatePartAppearances(
  partId: string,
  appearances: readonly BodyAppearance[],
  expectedTreeVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<PartResponse> {
  const { data, error } = await client.PATCH("/api/v1/parts/{part_id}", {
    params: { path: { part_id: partId } },
    body: {
      appearances: [...appearances],
      expected_tree_version: expectedTreeVersion,
    },
  });
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The appearance could not be applied."),
    );
  }
  return data;
}
