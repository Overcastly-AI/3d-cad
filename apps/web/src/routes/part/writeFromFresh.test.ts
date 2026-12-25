/** A write planned from a window that is behind keeps the other window's change,
 * or says so; it never silently replaces it. */
import { QueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  type FeatureMutationResponse,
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

import { basisOf } from "../../lib/saveOver";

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

const saved = {
  feature: feature(99),
  tree_version: 9,
} as FeatureMutationResponse;

const stale = () =>
  Object.assign(new Error("stale"), { name: "StaleTreeVersionError" });

/** A server at *now*; the window has *cached*. */
function serve(now: FeatureTreeResponse, cached: FeatureTreeResponse) {
  const client = new QueryClient();
  client.setQueryData(["features", "p"], cached);
  vi.mocked(fetchFeatureTree).mockResolvedValue(now);
  const send = vi.fn(async (version: number) => {
    if (version !== now.tree_version) throw stale();
    return saved;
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
      writeOverFeature(
        "p",
        client,
        basisOf(feature(20)),
        feature(40).feature,
        send,
      ),
    ).resolves.toBe(saved);
    expect(send.mock.calls.map(([version]) => version)).toEqual([4, 5]);
  });

  it("writes nothing over a change this window has not shown", async () => {
    const { client, send } = serve(tree(5, feature(30)), tree(4, feature(20)));
    await expect(
      writeOverFeature(
        "p",
        client,
        basisOf(feature(20)),
        feature(40).feature,
        send,
      ),
    ).rejects.toBeInstanceOf(FeatureChangedError);
    expect(send.mock.calls.map(([version]) => version)).toEqual([4]);
  });

  it("nor when the page re-read the tree under the open editor", async () => {
    const now = tree(5, feature(30));
    const { client, send } = serve(now, now);
    await expect(
      writeOverFeature(
        "p",
        client,
        basisOf(feature(20)),
        feature(40).feature,
        send,
      ),
    ).rejects.toThrow("Extrude1 was changed after you opened it");
    expect(send).not.toHaveBeenCalled();
  });

  it("does not count a reference the server resolved again", async () => {
    const now = tree(5, feature(21, "t20"));
    const { client, send } = serve(now, now);
    await expect(
      writeOverFeature(
        "p",
        client,
        basisOf(feature(20)),
        feature(40).feature,
        send,
      ),
    ).resolves.toBe(saved);
  });

  it("writes at this window's own newer version before the tree is re-read", async () => {
    const { client, send } = serve(tree(6, feature(30)), tree(4, feature(20)));
    await writeOverFeature(
      "p",
      client,
      basisOf(feature(30)),
      feature(40).feature,
      send,
      6,
    );
    expect(send.mock.calls.map(([version]) => version)).toEqual([6]);
  });

  it("shows its own save to a form opened before the tree is re-read", async () => {
    const now = tree(4, feature(20));
    const { client, send } = serve(now, now);
    const mine = { ...feature(40) };
    send.mockResolvedValue({ feature: mine, tree_version: 5 });
    await writeOverFeature(
      "p",
      client,
      basisOf(feature(20)),
      mine.feature,
      send,
    );
    // The version stays the one that was read: the rest of the tree is.
    expect(client.getQueryData(["features", "p"])).toEqual(tree(4, mine));
  });

  it("takes its own save back when only the reply was lost", async () => {
    const mine = {
      ...feature(40),
      feature: {
        type: "extrude",
        params: { distance_mm: 40, taper_deg: null, merge: true },
      },
    } as unknown as FeatureResponse;
    const { client, send } = serve(tree(5, mine), tree(4, feature(20)));
    const opened = feature(20);
    Object.assign(opened.feature.params, { merge: true });
    await expect(
      writeOverFeature("p", client, basisOf(opened), feature(40).feature, send),
    ).resolves.toEqual({ feature: mine, tree_version: 5 });
    expect(send.mock.calls.map(([version]) => version)).toEqual([4]);
  });
});

describe("a new feature whose reply was lost", () => {
  const made = { ...feature(40), id: "new" } as FeatureResponse;
  const lost = () => Promise.reject(new TypeError("Failed to fetch"));

  it("is not created again when it is there", async () => {
    const { client, send } = serve(
      tree(5, feature(20), made),
      tree(4, feature(20)),
    );
    send.mockImplementationOnce(lost);
    await expect(
      writeOverFeature(
        "p",
        client,
        basisOf<FeatureResponse>(null),
        made.feature,
        send,
      ),
    ).resolves.toEqual({ feature: made, tree_version: 5 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("is changed, not created, by an OK with other values", async () => {
    const { client, send } = serve(
      tree(5, feature(20), made),
      tree(4, feature(20)),
    );
    send.mockImplementationOnce(lost);
    vi.mocked(fetchFeatureTree).mockImplementationOnce(lost);
    const basis = basisOf<FeatureResponse>(null);
    await expect(
      writeOverFeature("p", client, basis, made.feature, send),
    ).rejects.toThrow("Failed to fetch");
    const over: (string | undefined)[] = [];
    await writeOverFeature("p", client, basis, feature(50).feature, (at) => {
      over.push(basis.opened?.id);
      return send(at);
    });
    expect(over).toEqual(["new"]);
  });

  it("asks once the part has moved on, as it may have been undone", async () => {
    const { client, send } = serve(tree(6, feature(20)), tree(4, feature(20)));
    send.mockImplementationOnce(lost);
    await expect(
      writeOverFeature(
        "p",
        client,
        basisOf<FeatureResponse>(null),
        made.feature,
        send,
      ),
    ).rejects.toThrow("may have been added already");
    expect(send).toHaveBeenCalledTimes(1);
  });
});
