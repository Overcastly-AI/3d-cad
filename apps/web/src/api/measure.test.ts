import { createGatewayClient } from "@loft/ts-client/gateway";
import { describe, expect, it } from "vitest";

import {
  fetchEvaluationRequest,
  fetchOverlay,
  measureTargets,
  MeasureError,
  offeredEdges,
  type EvaluateTreeRequest,
  type OverlayEdge,
  type OverlayResult,
} from "./measure";
import { originCandidates } from "../assembly/jointOrigins";
import { readRims } from "../assembly/fasteners";
import { facePlacement } from "../features/facePlacement";
import { snapTargets } from "../features/sketch3dSnaps";

/** Typed client whose transport is a canned response — no network. */
function clientReturning(response: Response) {
  return createGatewayClient({
    baseUrl: "http://gateway.test",
    fetch: () => Promise.resolve(response),
  });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const TREE: EvaluateTreeRequest = {
  part_id: "00000000-0000-0000-0000-000000000000",
  tree_version: 3,
  linear_deflection: 0.1,
  features: [],
};

describe("fetchEvaluationRequest (MEASURE-FROM-EVAL-REQUEST)", () => {
  it("reads documents' request, the Edit cut in `before`, at mesh deflection", async () => {
    const seen: string[] = [];
    const sick = {
      ...TREE,
      linear_deflection: 0.5,
      features: [
        {
          id: "00000000-0000-0000-0000-000000000001",
          feature: { type: "boolean", version: 1, params: {} },
          input_error: { code: "parameter_unresolved", message: "gone" },
        },
      ],
    };
    const client = createGatewayClient({
      baseUrl: "http://gateway.test",
      fetch: (request: Request) => {
        seen.push(request.url);
        return Promise.resolve(json(sick));
      },
    });
    const tree = await fetchEvaluationRequest("p-1", "f-2", client);
    expect(seen).toEqual([
      "http://gateway.test/api/v1/parts/p-1/evaluation-request?before=f-2",
    ]);
    // The sick feature's input_error rides through to geometry untouched.
    expect(tree.features[0]?.input_error?.code).toBe("parameter_unresolved");
    expect(tree.linear_deflection).toBe(0.1);
    await fetchEvaluationRequest("p-1", undefined, client);
    expect(seen[1]).toBe(
      "http://gateway.test/api/v1/parts/p-1/evaluation-request",
    );
  });

  it("refuses with a typed MeasureError", async () => {
    const client = clientReturning(
      json({ error: { code: "feature_not_found", message: "no" } }, 404),
    );
    await expect(
      fetchEvaluationRequest("p-1", "f-9", client),
    ).rejects.toMatchObject({
      name: "MeasureError",
      code: "feature_not_found",
    });
  });
});

describe("fetchOverlay", () => {
  it("returns the vertices + edges on success", async () => {
    const result = {
      vertices: [{ x: 0, y: 0, z: 0 }],
      edges: [
        {
          kind: "line",
          start: { x: 0, y: 0, z: 0 },
          end: { x: 1, y: 0, z: 0 },
          polyline: [
            { x: 0, y: 0, z: 0 },
            { x: 1, y: 0, z: 0 },
          ],
        },
      ],
    };
    const overlay = await fetchOverlay(TREE, clientReturning(json(result)));
    expect(overlay.vertices).toHaveLength(1);
    expect(overlay.edges[0]?.kind).toBe("line");
  });

  it("throws a typed MeasureError carrying the envelope code", async () => {
    const client = clientReturning(
      json({ error: { code: "tree_overlay_failed", message: "no body" } }, 422),
    );
    await expect(fetchOverlay(TREE, client)).rejects.toMatchObject({
      name: "MeasureError",
      code: "tree_overlay_failed",
      message: "no body",
    });
  });
});

describe("measureTargets", () => {
  it("returns the measured distance on success", async () => {
    const result = {
      kind: "point_point",
      distance: 37.416573867739416,
      delta: { x: 10, y: 20, z: 30 },
      point_on_a: { x: 0, y: 0, z: 0 },
      point_on_b: { x: 10, y: 20, z: 30 },
      angle_deg: null,
    };
    const measured = await measureTargets(
      {
        a: { kind: "point", position: { x: 0, y: 0, z: 0 } },
        b: { kind: "point", position: { x: 10, y: 20, z: 30 } },
      },
      clientReturning(json(result)),
    );
    expect(measured.distance).toBeCloseTo(37.4166, 3);
    expect(measured.kind).toBe("point_point");
  });

  it("maps edge_index_out_of_range to a typed MeasureError", async () => {
    const client = clientReturning(
      json(
        { error: { code: "edge_index_out_of_range", message: "bad index" } },
        422,
      ),
    );
    await expect(
      measureTargets(
        {
          a: { kind: "edge", index: 99 },
          b: { kind: "point", position: { x: 0, y: 0, z: 0 } },
          tree: TREE,
        },
        client,
      ),
    ).rejects.toBeInstanceOf(MeasureError);
  });
});

describe("offeredEdges (SEAM-EDGES)", () => {
  const p = (x: number, y: number, z: number) => ({ x, y, z });
  const edge = (
    curve: "line" | "circle",
    points: ReturnType<typeof p>[],
    seam: boolean,
  ): OverlayEdge => {
    const [start, middle, end] = [points[0], points[1], points.at(-1)] as [
      ReturnType<typeof p>,
      ReturnType<typeof p>,
      ReturnType<typeof p>,
    ];
    return {
      kind: curve,
      start,
      end,
      polyline: points,
      seam,
      signature: {
        subshape_type: "edge",
        curve,
        end_a: start,
        end_b: end,
        midpoint: middle,
        length_mm: 10,
      },
    };
  };
  const ring = (z: number, seam = false, r = 5): OverlayEdge => {
    const points = Array.from({ length: 13 }, (_, i) =>
      p(r * Math.cos((i * Math.PI) / 6), r * Math.sin((i * Math.PI) / 6), z),
    );
    const made = edge("circle", points, seam);
    made.signature.midpoint = p(-r, 0, z);
    return made;
  };
  // A cylinder as the kernel lists it, its seam between the two rims, and a
  // round seam (a torus has one) that a rim-finder would take for a hole.
  const edges = [
    ring(0),
    edge("line", [p(5, 0, 0), p(5, 0, 5), p(5, 0, 10)], true),
    ring(10),
    ring(10, true, 9),
  ];
  const overlay: OverlayResult = { vertices: [], edges, faces: [] };

  it("drops the seams and renumbers nothing", () => {
    expect(offeredEdges(edges).map(({ index }) => index)).toEqual([0, 2]);
    expect(offeredEdges(edges)[1]?.edge).toBe(edges[2]);
  });

  it("gives joints, fasteners, holes and 3D sketches no seam to land on", () => {
    expect(originCandidates(overlay).map((c) => c.index)).toEqual([0, 2]);
    expect(readRims(overlay).map((rim) => rim.index)).toEqual([0, 2]);
    const top = {
      subshape_type: "face" as const,
      surface: "plane" as const,
      normal: p(0, 0, 1),
      centroid: p(0, 0, 10),
      area_mm2: 78.5,
    };
    expect(
      facePlacement(top, edges).circles.map((c) => Math.round(c.radiusMm)),
    ).toEqual([5]);
    const snaps = snapTargets({
      flat: [],
      sketches3d: [],
      edges,
      anchorId: "f",
    }).filter((t) => t.key.startsWith("vertex-"));
    expect(snaps.map((t) => t.key)).toEqual(["vertex-0-a", "vertex-2-a"]);
  });
});
