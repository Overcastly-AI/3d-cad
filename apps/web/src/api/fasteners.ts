/**
 * Fastener library data layer (FASTENER-LIBRARY): the catalogue, the preview of
 * one fastener, and the one write that puts a fastener in every picked hole.
 * Every type is the generated contract's.
 */
import type { components, GatewayClient } from "@loft/ts-client/gateway";

import { gatewayClient } from "./client";
import { graphWriteError } from "./assemblies";
import { envelopeMessage } from "./envelope";

export type FastenerCatalog = components["schemas"]["FastenerCatalog"];
export type FastenerSpec = components["schemas"]["FastenerSpec"];
export type FastenerKind = FastenerSpec["kind"];
export type FastenerSize = FastenerSpec["size"];
export type FastenerPreview = components["schemas"]["FastenerPreview"];
export type FastenerStack = components["schemas"]["FastenerStack"];
export type FastenerMember = components["schemas"]["FastenerMember"];
export type FastenerRole = FastenerMember["role"];
export type FastenerHole = components["schemas"]["FastenerHole"];
export type FastenerEditBody = components["schemas"]["FastenerEdit"];
export type FastenerInsertResponse =
  components["schemas"]["FastenerInsertResponse"];

export type FastenerEditResponse =
  components["schemas"]["FastenerEditResponse"];

export async function fetchFastenerCatalog(
  client: GatewayClient = gatewayClient,
): Promise<FastenerCatalog> {
  const { data, error } = await client.GET("/api/v1/fasteners");
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The fastener library could not be loaded."),
    );
  }
  return data;
}

export async function previewFastener(
  fastener: FastenerSpec,
  client: GatewayClient = gatewayClient,
): Promise<FastenerPreview> {
  const { data, error } = await client.POST("/api/v1/fasteners/preview", {
    body: fastener,
  });
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The fastener could not be previewed."),
    );
  }
  return data;
}

export async function insertFasteners(
  assemblyId: string,
  fastener: FastenerSpec,
  stack: FastenerStack | null,
  holes: FastenerHole[],
  expectedVersion: number,
  client: GatewayClient = gatewayClient,
): Promise<FastenerInsertResponse> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/fasteners",
    {
      params: { path: { assembly_id: assemblyId } },
      body: { expected_version: expectedVersion, fastener, stack, holes },
    },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The fasteners could not be inserted.");
  }
  return data;
}

/** Change placed fasteners in place (one write, one undo step). */
export async function editFasteners(
  assemblyId: string,
  body: FastenerEditBody,
  client: GatewayClient = gatewayClient,
): Promise<FastenerEditResponse> {
  const { data, error } = await client.PATCH(
    "/api/v1/assemblies/{assembly_id}/fasteners",
    { params: { path: { assembly_id: assemblyId } }, body },
  );
  if (error !== undefined) {
    throw graphWriteError(error, "The fastener could not be changed.");
  }
  return data;
}

/** The assembly as that edit would leave it, to solve. Nothing is stored. */
export async function previewFastenerEdit(
  assemblyId: string,
  body: FastenerEditBody,
  client: GatewayClient = gatewayClient,
): Promise<components["schemas"]["FastenerEditPreview"]> {
  const { data, error } = await client.POST(
    "/api/v1/assemblies/{assembly_id}/fasteners/edit-preview",
    { params: { path: { assembly_id: assemblyId } }, body },
  );
  if (error !== undefined) {
    throw new Error(
      envelopeMessage(error, "The change could not be previewed."),
    );
  }
  return data;
}
