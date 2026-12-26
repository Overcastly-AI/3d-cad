/**
 * Appearances (APPEARANCE): the part's whole set of body appearances, or of
 * face appearances (APPEARANCE-PER-FACE), replaced in one `PATCH /parts/{id}`
 * under the tree-version guard, as body renames are. An appearance is display
 * metadata: it changes no geometry and no mass, and an export only by the
 * colours STEP, 3MF and GLB carry.
 */
import type { GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { asRefusal, envelopeMessage } from "./envelope";
import type { EvaluateTreeRequest } from "./measure";
import type {
  BodyAppearance,
  FaceAppearance,
  PartResponse,
  ResolvedAppearances,
} from "./parts";

/** The appearances a write replaces; what it leaves out stays as stored. */
export interface AppearanceChange {
  appearances?: BodyAppearance[];
  face_appearances?: FaceAppearance[];
}

export async function updatePartAppearances(
  partId: string,
  change: AppearanceChange,
  expectedTreeVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<PartResponse> {
  const { data, error } = await client.PATCH("/api/v1/parts/{part_id}", {
    params: { path: { part_id: partId } },
    body: { ...change, expected_tree_version: expectedTreeVersion },
  });
  if (error !== undefined) {
    throw asRefusal(
      error,
      new Error(envelopeMessage(error, "The appearance could not be applied.")),
    );
  }
  return data;
}

/** Which faces of *tree*'s mesh the appearances colour; with *references*, also
 * what to store for each face; with *bodies*, the body each face is on. */
export async function placeAppearances(
  tree: EvaluateTreeRequest,
  appearances: readonly BodyAppearance[],
  faceAppearances: readonly FaceAppearance[],
  { references = false, bodies = false } = {},
  client: GatewayClient = gatewayClient,
): Promise<ResolvedAppearances> {
  const { data, error } = await client.POST("/api/v1/geometry/appearance", {
    body: {
      tree,
      appearances: [...appearances],
      face_appearances: [...faceAppearances],
      with_faces: references,
      with_bodies: bodies,
    },
  });
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The part's face colors could not be read."),
    );
  }
  return data;
}
