/** A write planned from a window that is behind keeps the other window's change,
 * or says so; it never silently replaces it. */
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type FeatureResponse,
  type FeatureTreeResponse,
  fetchFeatureTree,
  fetchPart,
  type PartResponse,
} from "../../api/parts";
import {
  FeatureChangedError,
  writeFromFreshPart,
  writeOverFeature,
} from "./writeFromFresh";

vi.mock("../../api/parts");
afterEach(() => vi.resetAllMocks());

const feature = (depth: number, at = `t${depth}`) =>
  ({
    id: "f",
    name: "Extrude1",
    updated_at: at,
    feature: { type: "extrude", params: { distance_mm: depth } },
  }) as unknown as FeatureResponse;
const tree = (version: number, ...features: FeatureResponse[]) =>
  ({ tree_version: version, features }) as FeatureTreeResponse;

/** A server at *now*; the window has *cached*. */
function serve(now: FeatureTreeResponse, cached: FeatureTreeResponse) {
  const client = new QueryClient();
  client.setQueryData(["features", "p"], cached);
  vi.mocked(fetchFeatureTree).mockResolvedValue(now);
  const send = vi.fn(async (version: number) => {
    if (version !== now.tree_version) throw new Error("stale");
    return "saved";
  });
  return { client, send };
}

describe("writeFromFreshPart", () => {
  it("plans again from what the part holds when it changed in between", async () => {
    let names = ["Post"];
    let version = 1;
    vi.mocked(fetchPart).mockImplementation(
      async () =>
        ({
          tree_version: version,
          body_names: names,
        }) as unknown as PartResponse,
    );
    let raced = false;
    await writeFromFreshPart(
      "p",
      (part) => [...(part.body_names as unknown as string[]), "Rib"],
      async (next, at) => {
        if (!raced) {
          raced = true;
          names = [...names, "Beam"];
          version = 2;
        }
        if (at !== version) throw new Error("stale");
        names = next;
      },
    );
    expect(names).toEqual(["Post", "Beam", "Rib"]);
  });
});

describe("writeOverFeature", () => {
  it("retries when the part changed but the feature did not", async () => {
    const { client, send } = serve(tree(5, feature(20)), tree(4, feature(20)));
    await expect(
      writeOverFeature("p", client, feature(20), send),
    ).resolves.toBe("saved");
    expect(send.mock.calls).toEqual([[4], [5]]);
  });

  it("writes nothing over a change this window has not shown", async () => {
    const { client, send } = serve(tree(5, feature(30)), tree(4, feature(20)));
    await expect(
      writeOverFeature("p", client, feature(20), send),
    ).rejects.toBeInstanceOf(FeatureChangedError);
    expect(send.mock.calls).toEqual([[4]]);
  });

  it("nor when the page re-read the tree under the open editor", async () => {
    const now = tree(5, feature(30));
    const { client, send } = serve(now, now);
    await expect(
      writeOverFeature("p", client, feature(20), send),
    ).rejects.toThrow("Extrude1 was changed after you opened it");
    expect(send).not.toHaveBeenCalled();
  });

  it("does not count a reference the server resolved again", async () => {
    const now = tree(5, feature(21, "t20"));
    const { client, send } = serve(now, now);
    await expect(
      writeOverFeature("p", client, feature(20), send),
    ).resolves.toBe("saved");
  });

  it("writes at this window's own newer version before the tree is re-read", async () => {
    const { client, send } = serve(tree(6, feature(30)), tree(4, feature(20)));
    await writeOverFeature("p", client, feature(30), send, 6);
    expect(send.mock.calls).toEqual([[6]]);
  });
});
