// @vitest-environment jsdom
/**
 * Whatever the order its requests are answered in, late or lost, an assembly
 * settles on the newest stored version, and each version is solved once.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { type ReactNode, useCallback, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StaleAssemblyVersionError } from "../api/assemblies";
import { forgetInMemory, noteOwnVersion } from "../api/ownWrites";
import { deriveAssemblySolve } from "../features/assemblySolve";
import { jointValueEdit, saveGraphEdit } from "./saveGraphEdit";
import { useAssemblyBuild } from "./useAssemblyBuild";
import { useAssemblyHistory } from "./useAssemblyHistory";
import { useGraphVerbs } from "./useGraphVerbs";
import { useMoveSession, useReleaseWhenSolved } from "./useMoveSession";

/** One request on its way. The server acts on it when it is sent: only the
 * answer is late, or lost. */
interface Request {
  name: string;
  answer: () => void;
  lose: () => void;
}
interface Stored {
  instances: { id: string; grounded: boolean; x: number }[];
  angle: number;
}

const server = vi.hoisted(() => ({
  call: (_name: string, ..._args: never[]): Promise<never> =>
    Promise.reject(new Error("no server")),
}));
vi.mock("../api/assemblies", async (original) => {
  const to =
    (name: string) =>
    (...args: never[]) =>
      server.call(name, ...args);
  return {
    ...(await original<typeof import("../api/assemblies")>()),
    fetchAssemblyGraph: to("graph"),
    evaluateCommittedAssembly: to("evaluate"),
    deleteInstance: to("delete"),
    updateInstance: to("change"),
    updateMate: to("joint"),
    undoAssembly: to("undo"),
    redoAssembly: to("redo"),
  };
});
vi.mock("../features/assemblyPartDocs", () => ({
  fetchAssemblyPartDocs: (ids: never) => server.call("parts", ids),
}));

const placement = (x: number) => ({
  position: { x, y: 0, z: 0 },
  orientation: { w: 1, x: 0, y: 0, z: 0 },
});

/** The server of one assembly, with its history. */
function startServer() {
  const waiting: Request[] = [];
  const solved: number[] = [];
  let version = 1;
  let at = 0;
  const history: Stored[] = [
    {
      instances: ["a", "b", "c", "d"].map((id, n) => ({
        id,
        grounded: n === 0,
        x: n,
      })),
      angle: 0,
    },
  ];
  const now = () => history[at] as Stored;
  const graph = () => ({
    doc_version: version,
    can_undo: at > 0,
    can_redo: at < history.length - 1,
    assembly: { id: "asm", name: "Unit" },
    instances: now().instances.map((row) => ({
      id: row.id,
      name: row.id,
      grounded: row.grounded,
      placement: placement(row.x),
      ref_document_id: `part-${row.id}`,
      ref_document_kind: "part",
      ref_pinned_version: null,
    })),
    mates: [
      {
        id: "j",
        order_index: 0,
        mate: { type: "revolute", value: now().angle },
      },
    ],
  });
  const store = (next: Stored) => {
    history.splice(at + 1, Infinity, next);
    at += 1;
    version += 1;
  };
  const write = (expected: number, own: () => void) => {
    if (expected !== version) throw new StaleAssemblyVersionError("stale");
    const before = version;
    own();
    const made = version;
    return () => {
      if (made !== before) noteOwnVersion("asm", made);
    };
  };
  const without = (id: string): Stored => ({
    ...now(),
    instances: now().instances.filter((row) => row.id !== id),
  });
  const act_ = (name: string, args: unknown[]): [unknown, () => void] => {
    const body = args.at(-1) as Record<string, never>;
    let note = () => {};
    switch (name) {
      case "graph":
        return [graph(), note];
      case "parts": {
        const ids = args[0] as string[];
        return [
          {
            trees: new Map(ids.map((id) => [id, { features: [] }])),
            materials: new Map(),
            colours: new Map(),
            stamp: ids.join("|"),
          },
          note,
        ];
      }
      case "evaluate": {
        const request = args[0] as { version: number; instances: unknown[] };
        solved.push(request.version);
        return [
          { version: request.version, count: request.instances.length },
          note,
        ];
      }
      case "delete":
        note = write(args[2] as number, () => store(without(String(args[1]))));
        break;
      case "change":
        note = write(body.expected_version as never, () =>
          store({
            ...now(),
            instances: now().instances.map((row) =>
              row.id !== args[1]
                ? row
                : {
                    ...row,
                    ...("grounded" in body ? { grounded: body.grounded } : {}),
                    ...("placement" in body
                      ? {
                          x: (body.placement as { position: { x: never } })
                            .position.x,
                        }
                      : {}),
                  },
            ),
          }),
        );
        break;
      case "joint":
        note = write(body.expected_version as never, () =>
          store({ ...now(), angle: body.value as never }),
        );
        break;
      default:
        note = write(args[1] as number, () => {
          const to = at + (name === "undo" ? -1 : 1);
          if (history[to] === undefined) return;
          at = to;
          version += 1;
        });
    }
    return [graph(), note];
  };
  server.call = (name, ...args) =>
    new Promise((resolve, reject) => {
      let answer: () => void;
      try {
        const [result, note] = act_(name, args);
        answer = () => {
          note();
          resolve(result as never);
        };
      } catch (error) {
        answer = () => reject(error as Error);
      }
      const request: Request = {
        name,
        answer: () => {
          waiting.splice(waiting.indexOf(request), 1);
          answer();
        },
        lose: () => {
          waiting.splice(waiting.indexOf(request), 1);
          reject(new TypeError("Failed to fetch"));
        },
      };
      waiting.push(request);
    });
  return {
    waiting,
    solved,
    version: () => version,
    count: () => now().instances.length,
    /** Another window changes the assembly. */
    elsewhere: () =>
      store({
        ...now(),
        instances: now().instances.map((r) => ({ ...r, x: r.x + 1 })),
      }),
  };
}

/** The page's reads, edits and history, wired as the page wires them. */
function openPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retryDelay: 0 } },
  });
  const refreshGraph = () =>
    client.invalidateQueries({ queryKey: ["assembly", "asm"] });
  const view = renderHook(
    () => {
      const build = useAssemblyBuild("asm");
      const { graph, docVersion, instances } = build;
      const [error, onError] = useState<string | null>(null);
      const [turning, setTurning] = useState(false);
      const shared = { assemblyId: "asm", refreshGraph: stable, onError };
      const verbs = useGraphVerbs({ ...shared, graph });
      const move = useMoveSession({ ...shared, docVersion, instances });
      /** As `useJointDrive` saves a drag of a joint. */
      const turn = async (angle: number) => {
        if (graph === undefined) return;
        setTurning(true);
        try {
          await saveGraphEdit(
            "asm",
            jointValueEdit("j", angle as never),
            graph,
            (expected_version) =>
              server.call(
                "joint",
                ...([
                  "asm",
                  "j",
                  { expected_version, value: angle },
                ] as never[]),
              ),
          );
        } catch (failure) {
          onError(String(failure));
        }
        await refreshGraph();
        setTurning(false);
      };
      const writing = verbs.busy || move.committing || turning;
      const history = useAssemblyHistory({
        assemblyId: "asm",
        graph,
        writing,
        writeError: error,
        refreshGraph: stable,
        onRestored: useCallback(() => {}, []),
      });
      const solve = deriveAssemblySolve({
        writing: writing || history.historyStep !== null,
        loading:
          build.graphQuery.isFetching ||
          build.partDocsQuery.isFetching ||
          build.subs.fetching,
        evaluating: build.evalQuery.isFetching,
        solvable: build.solvable,
        placeholder: build.evalQuery.isPlaceholderData,
        failed: build.evalQuery.isError,
        drawing: false,
        evaluation: build.evaluation,
      });
      useReleaseWhenSolved(move, docVersion, !solve.stale);
      return { build, verbs, move, turn, history, solve, writing };
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  function stable() {
    return refreshGraph();
  }
  return { page: () => view.result.current, refreshGraph };
}

/** Let everything that is ready run. */
const settle = () =>
  act(async () => {
    for (let n = 0; n < 4; n += 1)
      await new Promise((next) => setTimeout(next));
  });

/** The same numbers for the same seed (mulberry32). */
const numbers = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  forgetInMemory();
});

const answerAll = async (at: ReturnType<typeof startServer>) => {
  for (let n = 0; n < 200; n += 1) {
    await settle();
    if (at.waiting.length === 0) return;
    act(() => at.waiting[0]?.answer());
  }
  throw new Error("the page never stops asking");
};

describe("an assembly settles on its newest version", () => {
  it("when the answer to an undo never comes", async () => {
    const at = startServer();
    const { page } = openPage();
    await answerAll(at);
    act(() => void page().verbs.toggleGrounded(page().build.instances[0]!));
    await answerAll(at);
    act(() => page().history.undo());
    await settle();
    act(() => at.waiting.find((request) => request.name === "undo")?.lose());
    await answerAll(at);
    expect(page().build.evaluation).toEqual({ version: 3, count: 4 });
    expect(page().solve.stale).toBe(false);
    expect(page().history.historyError?.message).toMatch(/^No answer came/);
  });

  it.each(Array.from({ length: 30 }, (_, seed) => seed))(
    "in random order %i",
    async (seed) => {
      const random = numbers(seed);
      const at = startServer();
      const { page, refreshGraph } = openPage();
      await answerAll(at);
      const lost = new Map<string, number>();
      const log: string[] = [];
      const edits: [string, () => void][] = [
        [
          "delete",
          () => {
            const row = page().build.instances.at(-1);
            if (row !== undefined && page().build.instances.length > 1)
              void page().verbs.removeInstance(row);
          },
        ],
        [
          "ground",
          () => {
            const row = page().build.instances[0];
            if (row !== undefined) void page().verbs.toggleGrounded(row);
          },
        ],
        ["move", () => page().move.start(page().build.instances[0]?.id ?? "")],
        ["turn", () => void page().turn(1 + Math.floor(random() * 1000))],
      ];
      for (let step = 0; step < 40; step += 1) {
        const roll = random();
        if (roll < 0.15 && !page().writing) {
          const [name, edit] = edits[Math.floor(random() * edits.length)]!;
          log.push(name);
          act(edit);
          if (name === "move") {
            act(() =>
              page().move.preview(placement(random() * 50) as never, true),
            );
            act(() => page().move.commit(placement(-1) as never, true));
          }
        } else if (roll < 0.3) {
          const undo = random() < 0.6;
          log.push(undo ? "undo" : "redo");
          act(() => (undo ? page().history.undo() : page().history.redo()));
        } else if (roll < 0.36) {
          log.push("elsewhere");
          at.elsewhere();
          act(() => void refreshGraph());
        } else if (at.waiting.length > 0) {
          const request = at.waiting[Math.floor(random() * at.waiting.length)]!;
          // A read is asked again three times before the page gives up.
          const gone = lost.get(request.name) ?? 0;
          if (random() < 0.2 && gone < 2) {
            lost.set(request.name, gone + 1);
            log.push(`lose ${request.name}`);
            act(request.lose);
          } else {
            log.push(`answer ${request.name}`);
            act(request.answer);
          }
        }
        if (random() < 0.7) await settle();
      }
      await answerAll(at);
      const { build, solve } = page();
      const said = log.join(", ");
      expect(solve.stale, said).toBe(false);
      expect(build.docVersion, said).toBe(at.version());
      expect(build.evaluation, said).toEqual({
        version: at.version(),
        count: at.count(),
      });
      // Once for each version, but for those whose answer was lost.
      const again = at.solved.length - new Set(at.solved).size;
      expect(again, said).toBeLessThanOrEqual(lost.get("evaluate") ?? 0);
    },
  );
});
