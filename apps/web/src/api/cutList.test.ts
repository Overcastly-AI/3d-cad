import { createGatewayClient } from "@loft/ts-client/gateway";
import { describe, expect, it } from "vitest";

import { fetchCutList } from "./cutList";
import { GeometryBusyError } from "./geometryBusy";

const client = (status: number, headers: Record<string, string> = {}) =>
  createGatewayClient({
    baseUrl: "http://gateway.test",
    fetch: () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            error: { code: "service_overloaded", message: "raw server text" },
          }),
          {
            status,
            headers: { "Content-Type": "application/json", ...headers },
          },
        ),
      ),
  });

describe("fetchCutList", () => {
  it.each(["part", "assembly"] as const)(
    "says a busy server in plain words, for a %s",
    async (kind) => {
      const error: unknown = await fetchCutList(
        kind,
        "d",
        client(503, { "Retry-After": "3" }),
      ).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(GeometryBusyError);
      expect((error as GeometryBusyError).retryAfterMs).toBe(3000);
      expect((error as Error).message).toBe(
        "The server is busy, so the cut list could not be measured. Try again in a moment.",
      );
    },
  );

  it("keeps what the server says about any other refusal", async () => {
    await expect(fetchCutList("part", "d", client(422))).rejects.toThrow(
      "raw server text",
    );
  });
});
