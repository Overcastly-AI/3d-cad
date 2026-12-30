/**
 * The document's unit changes under an open editor (its own menu, another
 * window) and OK is pressed with nothing touched: every editor saves what was
 * stored, exactly. Drawn through the real seat, which is what holds the unit.
 * An extrude stored at 25.4 mm used to read 25.4 in and save 645.16 mm.
 */
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { FeatureResponse, LengthUnit } from "../../api/parts";
import { edgeSubshapeRef } from "../../features/edge";
import { useEdgePickStore } from "../../features/edgePickStore";
import { faceSubshapeRef } from "../../features/face";
import { useFacePickStore } from "../../features/facePickStore";
import { originAxisId } from "../../features/revolve";
import { useRibPreviewStore } from "../../features/ribPreviewStore";
import { DocumentUnitProvider } from "../../units/documentUnit";
import { editorForFeature } from "./featureEditors";
import { FeatureEditorSeat } from "./FeatureEditorSeat";

type SeatProps = ComponentProps<typeof FeatureEditorSeat>;

/** 7.123456789012 has no inch text that multiplies back to itself. */
const A = 25.4;
const B = 7.123456789012;
const FACE = faceSubshapeRef("body", {
  normal: { x: 0, y: 0, z: 1 },
  centroid: { x: 10, y: 10, z: 20 },
  area_mm2: 400,
  subshape_type: "face",
  surface: "plane",
});
const EDGE = edgeSubshapeRef("body", {
  curve: "line",
  end_a: { x: 0, y: 0, z: 20 },
  end_b: { x: 40, y: 0, z: 20 },
  midpoint: { x: 20, y: 0, z: 20 },
  length_mm: 40,
  subshape_type: "edge",
});
const ref = (feature_id: string) => ({ kind: "feature", feature_id });

/** Every editor with a length or an angle in it, and what is stored. */
const STORED: [type: string, submit: string, params: object][] = [
  [
    "extrude",
    "submitExtrude",
    {
      profile: ref("sk"),
      distance_mm: A,
      operation: "add",
      direction: "normal",
      merge: true,
    },
  ],
  [
    "revolve",
    "submitRevolve",
    {
      profile: ref("sk"),
      axis: { kind: "origin_axis", axis: "Z" },
      angle_deg: 123.456789012345,
      operation: "add",
      direction: "normal",
      merge: true,
    },
  ],
  ["fillet", "submitFillet", { radius_mm: B, edges: { kind: "all_edges" } }],
  [
    "chamfer",
    "submitChamfer",
    { distance_mm: B, edges: { kind: "axis_parallel", axis: "Z" } },
  ],
  [
    "shell",
    "submitShell",
    { thickness_mm: B, faces: { kind: "faces", refs: [] } },
  ],
  [
    "hole",
    "submitHole",
    {
      face: FACE,
      position: { x: 3, y: 2, z: 20 },
      diameter_mm: A,
      depth: { kind: "blind", depth_mm: B },
      type: { kind: "counterbore", cbore_diameter_mm: 40, cbore_depth_mm: 2.1 },
      face_x_mm: B,
      face_y_mm: -A,
    },
  ],
  [
    "pattern",
    "submitPattern",
    {
      pattern: {
        kind: "linear",
        direction: { x: 1, y: 0, z: 0 },
        spacing_mm: B,
        count: 4,
      },
      scope: { kind: "body" },
    },
  ],
  [
    "datum",
    "submitDatum",
    { kind: "offset", base: "XY", offset_mm: -B, flip: false },
  ],
  [
    "draft",
    "submitDraft",
    {
      angle_deg: 3.123456789,
      faces: { kind: "faces", refs: [FACE] },
      neutral_plane: { kind: "datum", base: "XZ", offset_mm: B, flip: true },
    },
  ],
  [
    "sheet_metal_base_flange",
    "submitBaseFlange",
    {
      profile: ref("sk"),
      thickness_mm: B,
      bend_radius_mm: A,
      k_factor: 0.4123456789,
      direction: "normal",
      merge: true,
    },
  ],
  [
    "sheet_metal_edge_flange",
    "submitEdgeFlange",
    {
      edge: EDGE,
      flange_length_mm: A,
      bend_angle_deg: 87.123456789,
      width_mm: 20.123456789012,
      offset_mm: B,
      bend_radius_mm: B,
      k_factor: 0.4123456789,
    },
  ],
  [
    "sheet_metal_hem",
    "submitHem",
    {
      edge: EDGE,
      length_mm: B,
      hem_type: "open",
      bend_radius_mm: A,
      k_factor: 0.4123456789,
    },
  ],
  [
    "sheet_metal_corner_relief",
    "submitCornerRelief",
    {
      bend_a: ref("f1"),
      bend_b: ref("f2"),
      relief_ratio: 1.123456789012,
      relief_type: "rectangular",
      size_mm: B,
    },
  ],
  [
    "pipe",
    "submitPipe",
    {
      path: [{ kind: "sketch_curve", sketch: ref("sk"), entity: "a" }],
      outer_diameter_mm: A,
      wall_thickness_mm: 2.123456789012,
      operation: "add",
      merge: true,
    },
  ],
  [
    "rib",
    "submitRib",
    {
      profile: ref("sk"),
      direction: "normal",
      thickness_mm: B,
      side: "one_side",
      extent: "distance",
      distance_mm: A,
      flip: true,
      draft_angle_deg: 1.123456789,
      thickness_at: "base",
    },
  ],
];

const row = (id: string, type: string, params: object) =>
  ({
    id,
    name: id,
    part_id: "p",
    order_index: 0,
    created_at: "2026-09-25T00:00:00Z",
    updated_at: "2026-09-25T00:00:00Z",
    rolled_back: false,
    feature: { type, version: 1, params },
  }) as unknown as FeatureResponse;

const option = (id: string) => ({ id, name: id, provenance: "datum" });

/** The seat around `feature`'s editor; the hooks behind it stand still. */
function seat(feature: FeatureResponse) {
  const features = [
    row("sk", "sketch", {
      plane: { kind: "datum_plane", plane: "XY" },
      entities: [
        { id: "a", kind: "line", start: { x: 0, y: 0 }, end: { x: 9, y: 0 } },
      ],
      constraints: [],
    }),
    ...["body", "f1", "f2"].map((id) => row(id, "extrude", STORED[0]![2])),
    feature,
  ];
  const editor = editorForFeature(feature, "mm", features);
  expect(editor).not.toBeNull();
  // What the page arms the picker with when the editor opens.
  const { initialPicked = [], initialPickedFaces = [] } = editor as {
    initialPicked?: never[];
    initialPickedFaces?: never[];
  };
  useFacePickStore.setState({ picked: initialPickedFaces });
  useEdgePickStore.setState({ picked: initialPicked });
  const submits: Record<string, ReturnType<typeof vi.fn>> = {};
  const still = (known: object) =>
    new Proxy(known, {
      get: (target, key: string) => {
        if (key in target) return target[key as never];
        if (key.startsWith("submit")) return (submits[key] ??= vi.fn());
        return /^(set|toggle|on|close)[A-Z]/.test(key) ? noop : null;
      },
    });
  const profiles = [option("sk")];
  const props = {
    editorFormulas: still({}),
    partDocument: still({ mode: "off", evaluation: { data: undefined } }),
    partBody: still({ editor, hasBody: true }),
    featureCatalog: still({
      sketchProfiles: profiles,
      closedProfiles: profiles,
      axesByProfile: {
        sk: [
          {
            id: originAxisId("Z"),
            label: "Z axis",
            reason: null,
            construction: false,
            kind: "origin_axis",
            ref: { kind: "origin_axis", axis: "Z" },
          },
        ],
      },
      pathsByProfile: {},
      smDefaults: { thickness_mm: 1, bend_radius_mm: 1, k_factor: 0.44 },
      edgeFlangeOpts: [option("f1"), option("f2")],
      datumPlaneOptions: [],
      bodies: [],
      bodyNaming: new Map(),
      features,
      cutBodiesByFeature: new Map(),
    }),
    featureSubmit: still({}),
    editorRepick: still({}),
    editorSeat: still({ editorSaving: false }),
    rebuildNotices: still({}),
    solvedSketches: still({ profileEntities: new Map() }),
    pickOverlays: still({ pickAnchorFeatureId: "body" }),
    pickState: still({}),
    holePicking: still({}),
    pickSessions: still({}),
    actionFlags: still({ datumEditorRefs: [], datumSketchLines: [] }),
    datumFacePicking: still({}),
  } as unknown as SeatProps;
  const view = (unit: LengthUnit) => (
    <DocumentUnitProvider unit={unit}>
      <FeatureEditorSeat {...props} />
    </DocumentUnitProvider>
  );
  return { view, submits };
}
const noop = () => undefined;

describe("the unit changes while an editor is open", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(STORED)("%s: OK untouched saves what was stored", (...one) => {
    const [type, submit, params] = one;
    const { view, submits } = seat(row("edited", type, params));
    const { container, rerender } = render(view("mm"));
    const texts = () =>
      [...container.ownerDocument.querySelectorAll("input")].map(
        (input) => input.value,
      );
    const before = texts();
    rerender(view("in"));
    expect(texts()).toEqual(before);
    const ok = container.ownerDocument.querySelector<HTMLElement>(
      '[data-testid$="-submit"]',
    );
    fireEvent.click(ok as HTMLElement);
    // The rib waits for its preview's word.
    act(() => useRibPreviewStore.setState({ settled: true }));
    const saved = submits[submit]?.mock.calls[0]?.[0] as object | undefined;
    expect(saved).toMatchObject(params);
  });

  it("the label stays with the number, and the next opening follows", () => {
    const stored = row("edited", "extrude", STORED[0]![2]);
    const { view } = seat(stored);
    const { rerender, unmount } = render(view("mm"));
    rerender(view("in"));
    expect(screen.getByTestId("extrude-distance")).toHaveValue("25.4");
    expect(screen.getByTestId("extrude-editor")).toHaveTextContent("mm");
    unmount();
    render(seat(stored).view("in"));
    expect(screen.getByTestId("extrude-editor")).toHaveTextContent("in");
  });
});
