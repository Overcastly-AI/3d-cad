/**
 * Saving the fastener dialog. The server works out what each fastener becomes,
 * so an edit whose reply was lost is known by reading the stored fasteners back
 * into the dialog: they are what it says.
 */
import { fetchAssemblyGraph } from "../api/assemblies";
import type { FastenerEditResponse } from "../api/fasteners";
import { type FeatureTreeResponse, fetchFeatureTree } from "../api/parts";
import { changedElsewhereMessage } from "../lib/changedElsewhere";
import { saveEdit } from "../lib/saveEdit";
import type { Basis } from "../lib/saveOver";
import { formOf, type PlacedFastener, placedFastener } from "./fastenerEdits";
import type { FastenerForm } from "./fasteners";
import { fastenersIn, type GraphPart } from "./saveGraphEdit";

type Trees = ReadonlyMap<string, Pick<FeatureTreeResponse, "fastener">>;

export async function saveFasteners({
  assemblyId,
  placed,
  form,
  basis,
  current,
  partTrees,
  send,
}: {
  assemblyId: string;
  /** The fasteners the edit is of. */
  placed: readonly PlacedFastener[];
  form: FastenerForm;
  /** The assembly as the dialog was opened on it. */
  basis: Basis<GraphPart>;
  current: GraphPart;
  partTrees: Trees | undefined;
  send: (version: number) => Promise<FastenerEditResponse>;
}): Promise<void> {
  const ids = placed.flatMap((row) => row.members);
  const trees = new Map(partTrees ?? []);
  await saveEdit<GraphPart, unknown>({
    doc: assemblyId,
    edit: {
      what: "This fastener",
      message: changedElsewhereMessage("This fastener"),
      of: (graph) => fastenersIn(graph, ids),
      done: (graph) =>
        placed.every(({ instanceId }) => {
          const row = placedFastener(
            instanceId,
            graph.instances ?? [],
            graph.mates ?? [],
            trees,
          );
          return (
            row !== null && JSON.stringify(formOf(row)) === JSON.stringify(form)
          );
        }),
    },
    shown: basis.opened ?? current,
    basis,
    current,
    version: current.doc_version,
    versionOf: (graph) => graph.doc_version,
    fetch: async () => {
      const graph = await fetchAssemblyGraph(assemblyId);
      // The size it was changed to may be a part this window has not read.
      const wanted = new Set(
        placed.flatMap(({ instanceId }) =>
          graph.instances
            .filter((row) => row.id === instanceId)
            .map((row) => row.ref_document_id),
        ),
      );
      await Promise.all(
        [...wanted]
          .filter((id) => !trees.has(id))
          .map(async (id) => trees.set(id, await fetchFeatureTree(id))),
      );
      return graph;
    },
    send,
    landed: () => null,
  });
}
