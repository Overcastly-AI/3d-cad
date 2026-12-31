/**
 * Another window turns the part to inches while a formula typed in millimeters
 * is on its way: the save says "mm", or the server reads its bare numbers in
 * inches (`W + 5` was saved as 177.8 mm where 55.8 was typed). Where nothing
 * changed the formula goes as typed: people read it.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as parameters from "../../api/parameters";
import * as parts from "../../api/parts";
import type { FeatureResponse, LengthUnit } from "../../api/parts";
import { forgetInMemory } from "../../api/ownWrites";
import {
  clearFormulaSession,
  setSessionFormula,
  useParameterScopeStore,
} from "../../features/fieldFormulas";
import type { SketchConstraint } from "../../sketch/constraints";
import { useSketchStore } from "../../sketch/store";
import { useFeatureSubmit } from "./useFeatureSubmit";
import { usePartParameters } from "./usePartParameters";
import { useSketchPersistence } from "./useSketchPersistence";
import { partUnitAt } from "./writeFromFresh";

vi.mock("@tanstack/react-router", async (real) => ({
  ...(await real<object>()),
  useBlocker: () => ({ status: "idle" }),
}));

const W = { name: "W", unit: "length", value: 50.8 } as const;
const row = (type: string, params: object, expressions?: object) =>
  ({
    id: "f",
    name: "One",
    updated_at: "t",
    feature: { type, version: 1, params, expressions },
  }) as unknown as FeatureResponse;

/** The part on the server, and what each accepted write held. */
let server: { version: number; unit: LengthUnit; features: FeatureResponse[] };
let client: QueryClient;
let sent: unknown[];

const treeNow = () =>
  ({ tree_version: server.version, features: server.features }) as never;
const partNow = () =>
  ({ tree_version: server.version, length_unit: server.unit }) as never;
/** Another window: the version moves with the unit. */
const toInches = () => {
  server = { ...server, version: server.version + 1, unit: "in" };
};
const accept = (version: number, body: unknown) => {
  if (version !== server.version) {
    throw new parts.StaleTreeVersionError("stale");
  }
  sent.push(body);
  server.version += 1;
};

beforeEach(() => {
  sent = [];
  server = { version: 1, unit: "mm", features: [] };
  useParameterScopeStore.setState({ parameters: [W] });
  vi.spyOn(parts, "fetchFeatureTree").mockImplementation(async () => treeNow());
  vi.spyOn(parts, "fetchPart").mockImplementation(async () => partNow());
  const write = async (body: {
    expected_tree_version: number;
    feature?: unknown;
  }) => {
    accept(body.expected_tree_version, body.feature);
    return { feature: server.features[0], tree_version: server.version };
  };
  vi.spyOn(parts, "updateFeature").mockImplementation(
    async (_, __, body) => (await write(body)) as never,
  );
  vi.spyOn(parts, "createFeature").mockImplementation(
    async (_, body) => (await write(body)) as never,
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  forgetInMemory();
  clearFormulaSession();
  useSketchStore.getState().exit();
  useParameterScopeStore.setState({ parameters: null });
});

/** Mount a hook in a window that has read the part as it is now. */
function mount<T>(hook: () => T) {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["features", "p"], treeNow());
  client.setQueryData(["part", "p"], partNow());
  return renderHook(hook, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
}
const writes = () => ({
  refreshTreeAndBody: vi.fn(async () => {
    client.setQueryData(["features", "p"], treeNow());
  }),
  beginTreeWrite: vi.fn(),
  endTreeWrite: vi.fn(),
  noteWrittenTreeVersion: vi.fn(),
});

/** OK on an extrude whose distance is the formula *text*. */
async function extrude(text: string, before: () => void, seed = {}) {
  const params = { distance_mm: 55.8 };
  server.features = [row("extrude", params, seed)];
  const session = { key: "extrude:f", seed, inputError: null };
  const editor = { kind: "extrude", mode: "edit", featureId: "f" };
  const props = {
    partId: "p",
    lengthUnit: "mm" as const,
    formulaSession: session,
    editor: editor as never,
    features: server.features,
    setSelectedFeatureId: vi.fn(),
    setSavingEditor: vi.fn(),
    onClosedFailure: vi.fn(),
    setEditorError: vi.fn(),
    setEditor: vi.fn(),
    ...writes(),
  };
  const { result } = mount(() => useFeatureSubmit(props));
  setSessionFormula(session, "/distance_mm", text);
  before();
  act(() => result.current.submitExtrude(params as never));
  await waitFor(() => expect(props.setEditor).toHaveBeenCalledWith(null));
  return sent.map(
    (body) =>
      (body as FeatureResponse["feature"]).expressions?.["/distance_mm"],
  );
}

describe("a feature's formula", () => {
  it("says mm once the part is in inches", async () => {
    expect(await extrude("W + 5", toInches)).toEqual(["W + 5 mm"]);
  });

  it("does so when this window has the new version but not the new unit", async () => {
    const seen = () => {
      toInches();
      client.setQueryData(["features", "p"], treeNow());
    };
    expect(await extrude("W + 5", seen)).toEqual(["W + 5 mm"]);
  });

  it("goes as typed when the unit is the same", async () => {
    const renamed = () => {
      server.version += 1;
    };
    expect(await extrude("W + 5", renamed)).toEqual(["W + 5"]);
  });

  it("goes as stored when nobody typed it", async () => {
    const seed = { "/distance_mm": "W + 5" };
    expect(await extrude("W + 5", toInches, seed)).toEqual(["W + 5"]);
  });
});

describe("a formula another window has replaced", () => {
  const params = { distance_mm: 55.8, taper_deg: 5 };
  const stored = (distance: string) => ({
    "/distance_mm": distance,
    "/taper_deg": "1 + 4",
  });

  /** OK, refused because the other window saved `W + 7 mm`, then OK again. */
  async function twice(touched: boolean, reread: boolean) {
    server = { version: 1, unit: "in", features: [] };
    server.features = [row("extrude", params, stored("W + 5"))];
    const features = server.features;
    const setEditor = vi.fn();
    const setEditorError = vi.fn();
    const editor = { kind: "extrude", mode: "edit", featureId: "f" } as never;
    const session = (distance: string) => ({
      key: "extrude:f",
      seed: stored(distance),
      inputError: null,
    });
    const still = {
      setSelectedFeatureId: vi.fn(),
      setSavingEditor: vi.fn(),
      onClosedFailure: vi.fn(),
      setEditorError,
      setEditor,
      ...writes(),
    };
    let formulaSession = session("W + 5");
    const { result, rerender } = mount(() =>
      useFeatureSubmit({
        partId: "p",
        lengthUnit: "in",
        formulaSession,
        editor,
        features,
        ...still,
      }),
    );
    if (touched) setSessionFormula(formulaSession, "/taper_deg", "2 + 4");
    server.features = [
      {
        ...row("extrude", params, stored("W + 7 mm")),
        updated_at: "later",
      },
    ];
    server.version += 1;
    act(() => result.current.submitExtrude(params as never));
    await waitFor(() =>
      expect(setEditorError).toHaveBeenLastCalledWith(
        expect.stringMatching(/Press OK again/),
      ),
    );
    await waitFor(() => expect(still.endTreeWrite).toHaveBeenCalled());
    expect(sent).toEqual([]);
    if (reread) formulaSession = session("W + 7 mm");
    rerender();
    act(() => result.current.submitExtrude(params as never));
    await waitFor(() => expect(setEditor).toHaveBeenCalledWith(null));
    return (sent[0] as FeatureResponse["feature"]).expressions;
  }

  it("means the mm it was stored in, not the part's inches", async () => {
    expect(await twice(false, false)).toMatchObject({
      "/distance_mm": "W + 5 mm",
    });
  });

  it("does so once the other window's is on hand too", async () => {
    expect(await twice(true, true)).toMatchObject({
      "/distance_mm": "W + 5 mm",
      "/taper_deg": "2 + 4",
    });
  });
});

it("says so when the part's unit cannot be read", async () => {
  vi.mocked(parts.fetchPart).mockRejectedValue(new TypeError("fetch failed"));
  const client = new QueryClient();
  await expect(partUnitAt("p", client, 1)).rejects.toThrow(
    "Not saved. Loft could not check the part's unit. Try again.",
  );
});

/** Save a sketch with a dimension *text*, stored before as *stored*. */
async function sketch(
  text: string,
  before: () => void,
  stored: string | null = null,
) {
  const dimension = (expression: string | null) =>
    ({
      kind: "distance",
      entity: "a",
      value_mm: 55.8,
      expression,
      name: "width",
      driving: null,
    }) as SketchConstraint;
  server.features = [
    row("sketch", { entities: [], constraints: [dimension(stored)] }),
  ];
  act(() =>
    useSketchStore.setState({
      mode: "draw",
      plane: { kind: "origin", plane: "XY" } as never,
      entities: [
        {
          id: "a",
          kind: "line",
          construction: false,
          start: { x: 0, y: 0 },
          end: { x: 55.8, y: 0 },
        },
      ],
      constraints: [dimension(text)],
      featureId: "f",
      revision: 1,
    }),
  );
  const { result } = mount(() =>
    useSketchPersistence({
      partId: "p",
      queryClient: client,
      mode: "draw",
      revision: 0,
      featureId: "f",
      userConstrained: true,
      entityCount: 1,
      constraintCount: 1,
      treeVersion: 1,
      evaluation: { data: undefined } as never,
    }),
  );
  before();
  act(() => result.current.finishSketch());
  await waitFor(() => expect(sent).toHaveLength(1));
  const { params } = sent[0] as { params: { constraints: object[] } };
  return (params.constraints[0] as { expression: string }).expression;
}

describe("a sketch dimension's formula", () => {
  it("says mm once the part is in inches", async () => {
    expect(await sketch("W + 5", toInches)).toBe("W + 5 mm");
  });
  it("goes as typed when the unit is the same", async () => {
    expect(await sketch("W + 5", () => undefined)).toBe("W + 5");
  });
  it("goes as stored when nobody typed it", async () => {
    expect(await sketch("W + 5", toInches, "W + 5")).toBe("W + 5");
  });
});

describe("a parameter", () => {
  const stored = () => ({
    tree_version: server.version,
    parameters: [
      {
        id: "1",
        name: "W",
        expression: "50.8",
        unit: "length" as const,
        value: 50.8,
        comment: "",
      },
    ],
  });

  it.each([
    ["5", "5 mm"],
    ["3 + 5", "3 mm + 5 mm"],
  ])("typed in mm and refused, %s goes out as %s", async (typed, saved) => {
    vi.spyOn(parameters, "fetchPartParameters").mockImplementation(async () =>
      stored(),
    );
    vi.spyOn(parameters, "putPartParameters").mockImplementation(
      async (_, body, version) => {
        accept(version, body);
        return stored();
      },
    );
    const { result, rerender } = mount(() =>
      usePartParameters({
        partId: "p",
        queryClient: client,
        tree: { data: { tree_version: server.version } } as never,
        mode: "off",
        lengthUnit: server.unit,
        editor: null,
        ...writes(),
      }),
    );
    act(() => result.current.openPanel());
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    toInches();
    act(() => result.current.commitCell("1", "expression", typed, "mm"));
    await waitFor(() => expect(result.current.stale).toBe(true));
    rerender();
    await waitFor(() => expect(client.isFetching()).toBe(0));
    act(() => result.current.retry());
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject([{ expression: saved }]);
  });
});
