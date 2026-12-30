/**
 * Add-ons data layer (ADD-ONS): the sets of tools this server has and which
 * ones the signed-in user has on. The server keeps the switches, so they are
 * the same on every computer; the list itself comes from the plugin manifests.
 */
import type { components, GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { envelopeMessage } from "./envelope";

export type AddonSetting = components["schemas"]["AddonSetting"];

export async function fetchAddons(
  client: GatewayClient = gatewayClient,
): Promise<AddonSetting[]> {
  const { data, error } = await client.GET("/api/v1/addons");
  if (error !== undefined) {
    throw new Error(envelopeMessage(error, "The add-ons could not be loaded."));
  }
  return data.addons;
}

export async function setAddon(
  id: string,
  enabled: boolean,
  client: GatewayClient = gatewayClient,
): Promise<AddonSetting[]> {
  const { data, error } = await client.PUT("/api/v1/addons/{addon_id}", {
    params: { path: { addon_id: id } },
    body: { enabled },
  });
  if (error !== undefined) {
    throw new Error(envelopeMessage(error, "The add-on could not be changed."));
  }
  return data.addons;
}
