/**
 * Saving a joint, pattern or mirror from its dialog: over the object the dialog
 * was opened from, at the assembly's newest version (see `lib/saveOver.ts`).
 */
import {
  type AssemblyGraphResponse,
  fetchAssemblyGraph,
} from "../api/assemblies";
import { isRefusal, isStale } from "../api/envelope";
import { sameStored } from "../lib/changedElsewhere";
import {
  type Basis,
  ChangedElsewhereError,
  holdsSent,
  type Row,
  saveOver,
} from "../lib/saveOver";

type GraphLists = Pick<AssemblyGraphResponse, "mates" | "patterns" | "mirrors">;

export function saveOverGraph<T extends object>({
  assemblyId,
  what,
  basis,
  docVersion,
  shown,
  id,
  rows,
  payload,
  send,
}: {
  assemblyId: string;
  /** The object in the refusal: "This pattern". */
  what: string;
  basis: Basis<T>;
  /** The assembly on screen. */
  docVersion: number;
  shown: Partial<GraphLists>;
  /** The object, or null for a new one. */
  id: string | null;
  /** All of its kind in an assembly. */
  rows: (graph: Partial<GraphLists>) => Row<T>[];
  payload: (now: T | null) => T;
  /** Create it when *id* is null. A new object whose reply was lost has one. */
  send: (
    version: number,
    payload: T,
    id: string | null,
  ) => Promise<{ doc_version: number }>;
}): Promise<{ doc_version: number }> {
  const known = () => id ?? basis.id ?? null;
  const at = (version: number, graph: Partial<GraphLists>) => {
    const all = rows(graph);
    const now = all.find((row) => row.id === known())?.object ?? null;
    return { version, now, rows: all };
  };
  return saveOver<T, T, { doc_version: number }>({
    doc: assemblyId,
    basis,
    cached: at(docVersion, shown),
    fetch: async () => {
      const graph = await fetchAssemblyGraph(assemblyId);
      return at(graph.doc_version, graph);
    },
    changed: (opened, now) => !sameStored(opened, now),
    holds: holdsSent,
    payload,
    send: (version, body) => send(version, body, known()),
    landed: ({ version }) => ({ doc_version: version }),
    refusal: (now) => new ChangedElsewhereError(what, now),
    // A refusal for any other reason is the user's to read. A lost reply
    // is worth a look.
    retry: (error) => isStale(error) || !isRefusal(error),
  });
}
