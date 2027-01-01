/** What is asked for, and when, as a part changes (`rebuild`). */
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { evaluatePart, fetchFeatureTree } from "../../api/parts";
import {
  isSuperseded,
  keepBuild,
  rebuildQuery,
  useForgetMovedLinks,
} from "./rebuild";
import { useTreeWrites } from "./useTreeWrites";

vi.mock("../../api/parts", async (original) => ({
  ...(await original<object>()),
  evaluatePart: vi.fn(),
  fetchFeatureTree: vi.fn(),
  fetchPart: vi.fn(() => new Promise(() => {})),
}));

interface Running {
  signal: AbortSignal;
  answer: (result: object) => void;
  fail: (why: Error) => void;
}

/** The server: its tree, and the rebuilds it was asked for. */
const server = { version: 1, features: [] as object[], trees: 0 };
const plain = () => [{ id: "a", feature: { type: "extrude", params: {} } }];
/** A part whose sketch has a circle linked to an assembly's, last seen at *y*. */
const linked = (y: number) => [
  {
    id: "s",
    feature: {
      type: "sketch",
      params: {
        entities: [
          {
            id: "c1",
            kind: "circle",
            projection: {
              in_context: { occurrence_id: "o", resolved: { center: { y } } },
            },
          },
        ],
      },
    },
  },
];
let asked: Running[] = [];
const built = (version: number, mesh = `mesh-${version}`) => ({
  tree_version: version,
  mesh_glb_id: mesh,
  features: [],
});

beforeEach(() => {
  Object.assign(server, { version: 1, features: plain(), trees: 0 });
  asked = [];
  vi.mocked(fetchFeatureTree).mockImplementation(async () => {
    server.trees += 1;
    return {
      tree_version: server.version,
      features: [...server.features],
    } as never;
  });
  vi.mocked(evaluatePart).mockImplementation(
    (_part, _client, _before, signal) =>
      new Promise((resolve, reject) => {
        const aborted = () => reject(new DOMException("", "AbortError"));
        signal!.addEventListener("abort", aborted);
        asked.push({
          signal: signal!,
          answer: resolve as never,
          fail: reject,
        });
      }),
  );
});

/** The page's own two queries, and its writes. */
async function page(features: object[] = server.features) {
  server.features = features;
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    () => {
      const tree = useQuery({
        queryKey: ["features", "p"],
        queryFn: () => fetchFeatureTree("p"),
      });
      const evaluation = useQuery({
        ...rebuildQuery("p", tree.data?.tree_version, tree.data?.features),
        enabled:
          tree.data !== undefined &&
          tree.data.features.length > 0 &&
          !isSuperseded(client, "p", tree.data.tree_version),
      });
      useForgetMovedLinks(client, "p", tree.data?.features);
      const writes = useTreeWrites({
        partId: "p",
        queryClient: client,
        part: { data: undefined } as never,
        tree: tree as never,
      });
      const { data: built, error } = evaluation;
      return { built, error, writes };
    },
    { wrapper },
  );
  await waitFor(() => expect(asked).toHaveLength(1));
  await act(async () => asked[0]!.answer(built(1)));
  await waitFor(() => expect(view.result.current.built?.tree_version).toBe(1));
  /** A save is answered: what every writer does next. */
  const saved = () => {
    server.version += 1;
    let done = Promise.resolve();
    act(() => {
      view.result.current.writes.noteWrittenTreeVersion(
        server.version,
        server.features as never,
      );
      done = view.result.current.writes.refreshTreeAndBody();
    });
    return done;
  };
  const shown = () => view.result.current.built?.tree_version;
  return { client, view, saved, shown };
}

describe("a change of the tree", () => {
  it("asks for one rebuild, before the tree has been read", async () => {
    const { saved, shown } = await page();
    let release = () => {};
    vi.mocked(fetchFeatureTree).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () =>
            resolve({ tree_version: 2, features: server.features } as never);
        }),
    );
    const done = saved();
    await waitFor(() => expect(asked).toHaveLength(2));
    // The part as it was stays up meanwhile.
    expect(shown()).toBe(1);
    await act(async () => release());
    await act(async () => {
      asked[1]!.answer(built(2));
      await done;
    });
    await waitFor(() => expect(shown()).toBe(2));
    expect(asked).toHaveLength(2);
    expect(asked[1]!.signal.aborted).toBe(false);
  });

  it("lets a second one win over the rebuild of the first", async () => {
    const { saved, shown } = await page();
    const first = saved();
    await waitFor(() => expect(asked).toHaveLength(2));
    const second = saved();
    await waitFor(() => expect(asked).toHaveLength(3));
    expect(asked[1]!.signal.aborted).toBe(true);
    await act(async () => {
      asked[2]!.answer(built(3));
      // Late, and of no interest any more.
      asked[1]!.answer(built(2));
      await Promise.all([first, second]);
    });
    await waitFor(() => expect(shown()).toBe(3));
    expect(asked).toHaveLength(3);
  });

  it("rebuilds nothing when the save failed", async () => {
    const { view, shown } = await page();
    await act(() => view.result.current.writes.refreshTreeAndBody());
    expect(server.trees).toBe(2);
    expect(asked).toHaveLength(1);
    expect(shown()).toBe(1);
  });

  it("loads another window's change, once", async () => {
    const { view, shown } = await page();
    server.version = 5;
    let done = Promise.resolve();
    act(() => {
      done = view.result.current.writes.refreshTreeAndBody();
    });
    await waitFor(() => expect(asked).toHaveLength(2));
    await act(async () => {
      asked[1]!.answer(built(5));
      await done;
    });
    await waitFor(() => expect(shown()).toBe(5));
    expect(asked).toHaveLength(2);
  });

  it("has nothing to rebuild once the last feature is gone", async () => {
    const { saved } = await page();
    server.features = [];
    await act(() => saved());
    expect(asked).toHaveLength(1);
  });

  it("shows a rebuild that failed, and asks again on Retry", async () => {
    const { view, saved } = await page();
    const done = saved();
    await waitFor(() => expect(asked).toHaveLength(2));
    vi.useFakeTimers();
    try {
      // Every try of a service that is down.
      for (let at = 1; at < 5; at += 1) {
        await act(async () => asked[at]!.fail(new Error("Down.")));
        await act(() => vi.advanceTimersByTimeAsync(31_000));
      }
    } finally {
      vi.useRealTimers();
    }
    await act(() => done);
    await waitFor(() =>
      expect(view.result.current.error?.message).toBe("Down."),
    );
    expect(asked).toHaveLength(5);
    act(() => void view.result.current.writes.refreshTreeAndBody());
    await waitFor(() => expect(asked).toHaveLength(6));
    await act(async () => asked[5]!.answer(built(2)));
    await waitFor(() =>
      expect(view.result.current.built?.tree_version).toBe(2),
    );
  });

  it("rebuilds for a mesh the server no longer has", async () => {
    const { client, view } = await page();
    await client.prefetchQuery({
      queryKey: ["mesh", "p", "mesh-1"],
      queryFn: () => Promise.reject(new Error("gone")),
    });
    act(() => void view.result.current.writes.refreshTreeAndBody());
    await waitFor(() => expect(asked).toHaveLength(2));
  });
});

describe("a rename", () => {
  it("keeps what was built, at the version the rename made", async () => {
    const { client, view, shown } = await page();
    keepBuild(client, "p", 1, 2);
    server.version = 2;
    await act(() => view.result.current.writes.refreshTreeAndBody());
    await waitFor(() => expect(shown()).toBe(2));
    expect(view.result.current.built?.mesh_glb_id).toBe("mesh-1");
    expect(asked).toHaveLength(1);
  });

  it("does not keep a build that a moved link has made out of date", async () => {
    const { client, view, shown } = await page(linked(40));
    server.features = linked(45);
    act(() => void view.result.current.writes.refreshTreeAndBody());
    await waitFor(() => expect(asked).toHaveLength(2));
    // Renamed before the new one is built.
    keepBuild(client, "p", 1, 2);
    server.version = 2;
    act(() => void view.result.current.writes.refreshTreeAndBody());
    await waitFor(() => expect(asked).toHaveLength(3));
    await act(async () => asked[2]!.answer(built(2)));
    await waitFor(() => expect(shown()).toBe(2));
    expect(view.result.current.built?.mesh_glb_id).toBe("mesh-2");
  });

  it("of a part with links keeps its build, until a value it never saw", async () => {
    const { client, view, shown } = await page(linked(40));
    // Another window's check stored 45, and nothing here has heard of it.
    keepBuild(client, "p", 1, 2);
    server.version = 2;
    await act(() => view.result.current.writes.refreshTreeAndBody());
    await waitFor(() => expect(shown()).toBe(2));
    expect(asked).toHaveLength(1);
    server.features = linked(45);
    act(() => void view.result.current.writes.refreshTreeAndBody());
    await waitFor(() => expect(asked).toHaveLength(2));
  });

  it("over another window's change rebuilds that change", async () => {
    const { client, view } = await page();
    // The rename went in at 2, which this window never built.
    keepBuild(client, "p", 2, 3);
    server.version = 3;
    act(() => void view.result.current.writes.refreshTreeAndBody());
    await waitFor(() => expect(asked).toHaveLength(2));
  });
});

describe("a part with links into an assembly", () => {
  it("is built again when a value moved while its first build ran", async () => {
    const { client, view } = await page(linked(40));
    // As the page opens: asked for at 40, and no answer yet.
    client.removeQueries({ queryKey: ["evaluate", "p"] });
    act(() => void view.result.current.writes.refreshTreeAndBody());
    await waitFor(() => expect(asked).toHaveLength(2));
    server.features = linked(45);
    act(() => void view.result.current.writes.refreshTreeAndBody());
    await waitFor(() => expect(asked).toHaveLength(3));
    await act(async () => {
      asked[1]!.answer(built(1, "at-40"));
      asked[2]!.answer(built(1, "at-45"));
    });
    await waitFor(() =>
      expect(view.result.current.built?.mesh_glb_id).toBe("at-45"),
    );
  });

  it("is built again when a value moves back", async () => {
    const { view } = await page(linked(40));
    for (const [y, count] of [
      [45, 2],
      [40, 3],
    ] as const) {
      server.features = linked(y);
      act(() => void view.result.current.writes.refreshTreeAndBody());
      // The build kept under 40 may have been made when 45 was stored.
      await waitFor(() => expect(asked).toHaveLength(count));
      await act(async () => asked[count - 1]!.answer(built(1, `at-${y}`)));
      await waitFor(() =>
        expect(view.result.current.built?.mesh_glb_id).toBe(`at-${y}`),
      );
    }
  });

  it("is built once per edit, after its tree was read", async () => {
    const { saved, shown } = await page(linked(40));
    const done = saved();
    expect(asked).toHaveLength(1);
    await waitFor(() => expect(asked).toHaveLength(2));
    expect(server.trees).toBe(2);
    await act(async () => {
      asked[1]!.answer(built(2));
      await done;
    });
    await waitFor(() => expect(shown()).toBe(2));
    expect(asked).toHaveLength(2);
  });

  it("is not built again when its tree is read and no value moved", async () => {
    const { view } = await page(linked(40));
    server.features = linked(40);
    await act(() => view.result.current.writes.refreshTreeAndBody());
    expect(server.trees).toBe(2);
    expect(asked).toHaveLength(1);
  });

  it("gives an edit that makes its first link one build", async () => {
    const { client, saved } = await page();
    server.features = linked(40);
    // The save's answer is put in the tree at once (`writeOverFeature`).
    client.setQueryData(["features", "p"], {
      tree_version: 1,
      features: server.features,
    });
    const done = saved();
    await waitFor(() => expect(asked).toHaveLength(2));
    await act(async () => {
      asked[1]!.answer(built(2));
      await done;
    });
    expect(asked).toHaveLength(2);
  });
});
