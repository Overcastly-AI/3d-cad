/** Your own settings, kept on your account (`/api/v1/settings`). */
import type { components, GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { envelopeMessage } from "./envelope";

export type UserSettings = components["schemas"]["UserSettings"];
export type UserSettingsUpdate = components["schemas"]["UserSettingsUpdate"];
export type UserSettingsResponse =
  components["schemas"]["UserSettingsResponse"];

export async function fetchUserSettings(
  client: GatewayClient = gatewayClient,
): Promise<UserSettingsResponse> {
  const { data, error } = await client.GET("/api/v1/settings");
  if (error !== undefined) {
    throw new Error(envelopeMessage(error, "Your settings were not loaded."));
  }
  return data;
}

/** Change only what `body` names. */
export async function updateUserSettings(
  body: UserSettingsUpdate,
  client: GatewayClient = gatewayClient,
): Promise<UserSettingsResponse> {
  const { data, error } = await client.PATCH("/api/v1/settings", {
    body,
    // The page may be left right after a change.
    keepalive: true,
  });
  if (error !== undefined) {
    throw new Error(envelopeMessage(error, "Your settings were not saved."));
  }
  return data;
}

/** Give an account that has chosen nothing the settings of this browser. */
export async function adoptUserSettings(
  body: UserSettingsUpdate,
  client: GatewayClient = gatewayClient,
): Promise<UserSettingsResponse> {
  const { data, error } = await client.POST("/api/v1/settings/adopt", { body });
  if (error !== undefined) {
    throw new Error(envelopeMessage(error, "Your settings were not saved."));
  }
  return data;
}
