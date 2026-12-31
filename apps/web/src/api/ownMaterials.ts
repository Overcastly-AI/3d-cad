/** The caller's own materials (`/api/v1/materials/mine`). A part made of one
 * holds a whole copy, so nothing here changes a part. */
import type { components, GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { envelopeCode, envelopeMessage } from "./envelope";

/** The copy of a material that a part holds. */
export type CustomMaterial = components["schemas"]["CustomMaterial"];
/** One of the caller's own, as it is now. */
export type UserMaterial = components["schemas"]["UserMaterial"];
export type DensityUnit = CustomMaterial["density_unit"];
/** What a person types. */
export type MaterialFields = Required<
  Pick<
    CustomMaterial,
    "name" | "density_text" | "density_unit" | "look" | "source_text"
  >
>;

export const OWN_MATERIALS = ["own-materials"] as const;

/** It was changed since the edit began; `isStale` knows it by its name. */
class StaleMaterialVersionError extends Error {
  override name = "StaleMaterialVersionError";
}

const refuse = (error: unknown, otherwise: string) =>
  new Error(envelopeMessage(error, otherwise));

export async function fetchOwnMaterials(
  client: GatewayClient = gatewayClient,
): Promise<UserMaterial[]> {
  const { data, error } = await client.GET("/api/v1/materials/mine");
  if (error !== undefined) {
    throw refuse(error, "Your own materials could not be loaded.");
  }
  return data.materials;
}

/** *id* keeps the id a part already names it by. */
export async function createOwnMaterial(
  fields: MaterialFields,
  id: string | null = null,
  client: GatewayClient = gatewayClient,
): Promise<UserMaterial> {
  const { data, error } = await client.POST("/api/v1/materials/mine", {
    body: { ...fields, id },
  });
  if (error !== undefined) {
    throw refuse(error, "The material could not be saved.");
  }
  return data;
}

export async function updateOwnMaterial(
  { id, version }: Pick<UserMaterial, "id" | "version">,
  fields: MaterialFields,
  client: GatewayClient = gatewayClient,
): Promise<UserMaterial> {
  const { data, error } = await client.PUT(
    "/api/v1/materials/mine/{material_id}",
    {
      params: { path: { material_id: id } },
      body: { ...fields, expected_version: version },
    },
  );
  if (envelopeCode(error) === "user_material_stale") {
    throw new StaleMaterialVersionError(
      envelopeMessage(error, "This material was changed in another window."),
    );
  }
  if (error !== undefined) {
    throw refuse(error, "The material could not be saved.");
  }
  return data;
}

export async function deleteOwnMaterial(
  id: string,
  client: GatewayClient = gatewayClient,
): Promise<void> {
  const { error } = await client.DELETE(
    "/api/v1/materials/mine/{material_id}",
    { params: { path: { material_id: id } } },
  );
  if (error !== undefined) {
    throw refuse(error, "The material could not be deleted.");
  }
}
