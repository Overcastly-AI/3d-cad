/**
 * One-click edits of an assembly: its menus' verbs, a move, a drag of a joint.
 * Never over what another window did to the same thing (`lib/saveEdit.ts`).
 */
import {
  type AssemblyGraphResponse,
  fetchAssemblyGraph,
  type InstanceResponse,
  type MateResponse,
} from "../api/assemblies";
import {
  addNew,
  type EditOf,
  type LastAdd,
  type NewOf,
  saveEdit,
} from "../lib/saveEdit";
import { holdsSent } from "../lib/saveOver";

/** What the edits read of an assembly. */
export type GraphPart = Partial<
  Pick<
    AssemblyGraphResponse,
    "instances" | "mates" | "patterns" | "mirrors" | "own_parts"
  >
> & { doc_version: number };

export type GraphEdit = EditOf<GraphPart>;

const instanceIn = (graph: GraphPart, id: string) =>
  graph.instances?.find((row) => row.id === id);

/** What makes up a component, without its row number, which others' edits move. */
const componentIn = (graph: GraphPart, id: string) => {
  const row = instanceIn(graph, id);
  return row === undefined
    ? null
    : [
        row.name,
        row.grounded,
        // A held one's place is found by the server, without an edit.
        row.hold == null ? row.placement : row.hold.face,
        row.ref_document_id,
      ];
};

/** Rows of a list that name one of *ids*. */
const naming = <T extends { id: string }>(
  rows: readonly T[] | undefined,
  ids: readonly string[],
  content: (row: T) => unknown,
) =>
  (rows ?? []).flatMap((row) => {
    const said = content(row);
    const text = JSON.stringify(said);
    return ids.some((id) => text.includes(id)) ? [[row.id, said]] : [];
  });

const usesOf = (graph: GraphPart, ids: readonly string[]) => [
  naming(graph.mates, ids, (row) => row.mate),
  naming(graph.patterns, ids, (row) => row.pattern),
  naming(graph.mirrors, ids, (row) => row.mirror),
];

/** A component goes with its joints and its place in patterns and mirrors. */
export const instanceRemoval = (id: string): GraphEdit => ({
  what: "This component",
  of: (graph) => {
    const row = componentIn(graph, id);
    return row === null ? null : [row, usesOf(graph, [id])];
  },
  done: (graph) => instanceIn(graph, id) === undefined,
});

/** Several at once, all or none. */
export const severalRemoval = (ids: readonly string[]): GraphEdit => ({
  what: "One of these components",
  of: (graph) => [ids.map((id) => componentIn(graph, id)), usesOf(graph, ids)],
  done: (graph) => ids.every((id) => instanceIn(graph, id) === undefined),
});

export const severalGrounded = (
  ids: readonly string[],
  grounded: boolean,
): GraphEdit => ({
  what: "One of these components",
  of: (graph) => ids.map((id) => instanceIn(graph, id)?.grounded),
  done: (graph) =>
    ids.every((id) => instanceIn(graph, id)?.grounded === grounded),
});

/** *was* is the name the field opened on: another window may have changed it
 * while the user typed. */
export const componentRename = (
  id: string,
  was: string,
  name: string,
): GraphEdit => ({
  what: "This component",
  of: (graph) => instanceIn(graph, id)?.name,
  was: () => was,
  done: (graph) => instanceIn(graph, id)?.name === name,
});

/** Fasteners, as an edit of them replaces them: their parts and their joints. */
export const fastenersIn = (graph: GraphPart, ids: readonly string[]) => [
  ids.map((id) => instanceIn(graph, id)?.ref_document_id),
  naming(graph.mates, ids, (row) => row.mate),
];

export const groundedEdit = (id: string, grounded: boolean): GraphEdit => ({
  what: "This component",
  of: (graph) => instanceIn(graph, id)?.grounded,
  done: (graph) => instanceIn(graph, id)?.grounded === grounded,
});

export const releasedEdit = (id: string): GraphEdit => ({
  what: "This component",
  of: (graph) => {
    const hold = instanceIn(graph, id)?.hold;
    // Not its last place there, which the server moves by itself.
    return hold == null ? null : [hold.face, hold.host_part_id];
  },
  done: (graph) => {
    const row = instanceIn(graph, id);
    return row !== undefined && row.hold == null;
  },
});

const showing = (graph: GraphPart, partId: string) =>
  (graph.instances ?? [])
    .filter((row) => row.ref_document_id === partId)
    .map((row) => row.id);
const ownPart = (graph: GraphPart, id: string) =>
  graph.own_parts?.find((part) => part.id === id);

/** One of the assembly's own parts becomes a file; its components stay. */
export const partSavedOut = (partId: string): GraphEdit => ({
  what: "This part",
  of: (graph) => [ownPart(graph, partId)?.name, showing(graph, partId)],
  done: (graph) =>
    ownPart(graph, partId) === undefined && showing(graph, partId).length > 0,
});

/** Every component of a linked part shows a copy; the part is not touched. */
export const partCopied = (partId: string): GraphEdit => ({
  what: "This part",
  of: (graph) => [ownPart(graph, partId) !== undefined, showing(graph, partId)],
  done: (graph) => showing(graph, partId).length === 0,
});

export const placementEdit = (
  id: string,
  placement: InstanceResponse["placement"],
): GraphEdit => ({
  what: "This component",
  of: (graph) => instanceIn(graph, id)?.placement,
  done: (graph) => holdsSent(placement, instanceIn(graph, id)?.placement),
});

export const mateRemoval = (id: string): GraphEdit => ({
  what: "This joint",
  of: (graph) => graph.mates?.find((row) => row.id === id)?.mate,
  done: (graph) => !graph.mates?.some((row) => row.id === id),
});

const valueIn = (graph: GraphPart, id: string) => {
  const mate: MateResponse["mate"] | undefined = graph.mates?.find(
    (row) => row.id === id,
  )?.mate;
  return mate !== undefined && "value" in mate ? mate.value : null;
};

export const jointValueEdit = (id: string, value: object): GraphEdit => ({
  what: "This joint",
  of: (graph) => valueIn(graph, id),
  done: (graph) => holdsSent(value, valueIn(graph, id)),
});

export const patternRemoval = (id: string): GraphEdit => ({
  what: "This pattern",
  of: (graph) => graph.patterns?.find((row) => row.id === id)?.pattern,
  done: (graph) => !graph.patterns?.some((row) => row.id === id),
});

export const mirrorRemoval = (id: string): GraphEdit => ({
  what: "This mirror",
  of: (graph) => graph.mirrors?.find((row) => row.id === id)?.mirror,
  done: (graph) => !graph.mirrors?.some((row) => row.id === id),
});

/** Send *edit*, made on *shown*; *current* is the graph this window has now. */
export function saveGraphEdit<R extends { doc_version: number }>(
  assemblyId: string,
  edit: GraphEdit,
  shown: GraphPart,
  send: (version: number) => Promise<R>,
  current: GraphPart = shown,
): Promise<{ doc_version: number }> {
  return saveEdit<GraphPart, { doc_version: number }>({
    doc: assemblyId,
    edit,
    shown,
    current,
    version: current.doc_version,
    versionOf: (graph) => graph.doc_version,
    fetch: () => fetchAssemblyGraph(assemblyId),
    send,
    landed: (graph) => ({ doc_version: graph.doc_version }),
  });
}

/** Add something new to an assembly, wherever its version has got to. *shown*
 * is the assembly on screen, with the list it is added to. */
export const addToGraph = <T, R>(
  assemblyId: string,
  last: LastAdd,
  add: NewOf<GraphPart, T>,
  shown: GraphPart | undefined,
  send: (version: number) => Promise<R>,
  landed: (row: T) => R,
): Promise<R> =>
  addNew<GraphPart, T, R>({
    doc: assemblyId,
    last,
    add,
    shown,
    versionOf: (graph) => graph.doc_version,
    fetch: () => fetchAssemblyGraph(assemblyId),
    send,
    landed: (row) => landed(row.object),
  });

/** The components of an assembly, as things one can be added to. */
export const componentRows = (graph: GraphPart) =>
  (graph.instances ?? []).map((row) => ({ id: row.id, object: row }));

/** Those whose part belongs to the assembly itself. */
export const ownComponentRows = (graph: GraphPart) => {
  const own = new Set(graph.own_parts?.map((part) => part.id));
  return componentRows(graph).filter((row) =>
    own.has(row.object.ref_document_id),
  );
};

export const mateRows = (graph: GraphPart) =>
  (graph.mates ?? []).map((row) => ({ id: row.id, object: row.mate }));
