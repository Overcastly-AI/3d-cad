/**
 * Saving a joint, pattern or mirror from its dialog: over the object the dialog
 * was opened from, at the assembly's newest version (see `lib/saveOver.ts`).
 */
import {
  type AssemblyGraphResponse,
  fetchAssemblyGraph,
  StaleAssemblyVersionError,
} from "../api/assemblies";
import { sameStored } from "../lib/changedElsewhere";
import {
  type Basis,
  ChangedElsewhereError,
  holdsSent,
  saveOver,
} from "../lib/saveOver";

type GraphLists = Pick<AssemblyGraphResponse, "mates" | "patterns" | "mirrors">;

export function saveOverGraph<T extends object>({
  assemblyId,
  what,
  basis,
  docVersion,
  shown,
  find,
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
  /** The object in an assembly, or nothing for a new one. */
  find: (graph: Partial<GraphLists>) => T | null | undefined;
  payload: (now: T | null) => T;
  send: (version: number, payload: T) => Promise<{ doc_version: number }>;
}): Promise<{ doc_version: number }> {
  return saveOver<T, T, { doc_version: number }>({
    basis,
    cached: { version: docVersion, now: find(shown) ?? null },
    fetch: async () => {
      const graph = await fetchAssemblyGraph(assemblyId);
      return { version: graph.doc_version, now: find(graph) ?? null };
    },
    changed: (opened, now) => !sameStored(opened, now),
    holds: holdsSent,
    payload,
    send,
    landed: ({ version }) => ({ doc_version: version }),
    refusal: (now) => new ChangedElsewhereError(what, now),
    // A refusal for any other reason is the user's to read. A lost reply
    // (fetch's TypeError) is worth a look, but a new object may be stored.
    retry: (error) =>
      error instanceof StaleAssemblyVersionError ||
      (basis.opened !== null && error instanceof TypeError),
  });
}
