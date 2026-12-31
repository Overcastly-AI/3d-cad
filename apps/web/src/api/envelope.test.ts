import { describe, expect, it } from "vitest";

import {
  envelopeCode,
  envelopeMessage,
  featureWriteError,
  isRefusal,
  isStale,
  parseErrorEnvelope,
} from "./envelope";

const ENVELOPE = {
  error: {
    code: "invalid_credentials",
    message: "Invalid email or password.",
    details: null,
    request_id: "req-1",
  },
};

describe("parseErrorEnvelope", () => {
  it("reads code and message from a py-kit envelope", () => {
    expect(parseErrorEnvelope(ENVELOPE)).toEqual({
      code: "invalid_credentials",
      message: "Invalid email or password.",
    });
  });

  it.each([
    ["null", null],
    ["a string", "boom"],
    ["missing error key", { detail: [] }],
    ["non-string code", { error: { code: 401, message: "x" } }],
    ["missing message", { error: { code: "x" } }],
  ])("returns null for %s", (_name, body) => {
    expect(parseErrorEnvelope(body)).toBeNull();
  });
});

describe("envelopeCode / envelopeMessage", () => {
  it("extracts the code and message", () => {
    expect(envelopeCode(ENVELOPE)).toBe("invalid_credentials");
    expect(envelopeMessage(ENVELOPE, "fallback")).toBe(
      "Invalid email or password.",
    );
  });

  it("falls back on foreign shapes", () => {
    expect(envelopeCode({ detail: [] })).toBeNull();
    expect(envelopeMessage({ detail: [] }, "fallback")).toBe("fallback");
  });
});

describe("isStale", () => {
  const written = (code: string) =>
    featureWriteError({ error: { code, message: "No." } }, "fallback");

  // A feature write's refusal is no `Stale...Error`, and was sent only once:
  // New Sketch on a face failed when another window had changed the part.
  it.each([
    "stale_tree_version",
    "stale_assembly_version",
    "stale_drawing_version",
  ])("knows a feature write refused with %s", (code) => {
    expect(isStale(written(code))).toBe(true);
    expect(isRefusal(written(code))).toBe(true);
  });

  it("is not any other refusal", () => {
    expect(isStale(written("validation_error"))).toBe(false);
    expect(isRefusal(written("validation_error"))).toBe(true);
  });
});
