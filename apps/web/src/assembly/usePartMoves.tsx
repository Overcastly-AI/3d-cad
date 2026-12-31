/**
 * Across the line between an assembly and the files around it: "Save as its own
 * part" makes one of the assembly's parts a file it links to, "Make a copy here"
 * gives it a copy of a linked part. Both take every component of the part, and
 * each is one undo step.
 */
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useCallback, useState } from "react";

import {
  type AssemblyGraphResponse,
  copyPartHere,
  type InstanceResponse,
  savePartOut,
} from "../api/assemblies";
import { SavePartOutDialog } from "../components/SavePartOutDialog";
import {
  type GraphEdit,
  partCopied,
  partSavedOut,
  saveGraphEdit,
} from "./saveGraphEdit";

/** What a component's menu offers for its part: one of the two. */
export interface PartFileActions {
  saveOut?: (() => void) | undefined;
  copyHere?: (() => void) | undefined;
  /** How many components of the assembly show the part. */
  count: number;
}

export interface PartMoves {
  /** A move is being saved, until the assembly has been read again. */
  busy: boolean;
  /** Null for a sub-assembly, which stays where it is. */
  of: (instance: InstanceResponse) => PartFileActions | null;
  dialog: ReactNode;
}

interface Asked {
  partId: string;
  name: string;
  count: number;
}

export function usePartMoves({
  assemblyId,
  graph,
  refreshGraph,
  onError,
}: {
  assemblyId: string;
  graph: AssemblyGraphResponse | undefined;
  refreshGraph: () => Promise<unknown>;
  onError: (message: string | null) => void;
}): PartMoves {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [refused, setRefused] = useState<string | null>(null);

  /** Why it was not done, or null once it was. */
  const run = async (
    edit: GraphEdit,
    send: (version: number) => Promise<{ doc_version: number }>,
    failure: string,
  ): Promise<string | null> => {
    if (graph === undefined) return failure;
    setBusy(true);
    onError(null);
    let why: string | null = null;
    try {
      await saveGraphEdit(assemblyId, edit, graph, send);
    } catch (error) {
      why = error instanceof Error ? error.message : failure;
    }
    try {
      // The start page lists the part from now on.
      void queryClient.invalidateQueries({ queryKey: ["parts"] });
      await refreshGraph();
    } finally {
      setBusy(false);
    }
    return why;
  };

  const countOf = (partId: string) =>
    graph?.instances.filter((row) => row.ref_document_id === partId).length ??
    0;
  const copyHere = async (partId: string) => {
    const why = await run(
      partCopied(partId),
      (version) => copyPartHere(assemblyId, partId, version),
      "The part could not be copied here.",
    );
    if (why !== null) onError(why);
  };
  const saveOut = async (
    partId: string,
    name: string,
    folder: string | null,
  ) => {
    setRefused(null);
    const why = await run(
      partSavedOut(partId),
      (version) => savePartOut(assemblyId, partId, version, name, folder),
      "The part could not be saved.",
    );
    if (why === null) setAsked(null);
    else setRefused(why);
  };

  const cancel = useCallback(() => {
    setAsked(null);
    setRefused(null);
  }, []);
  return {
    busy,
    of: ({ ref_document_id: partId, ref_document_kind: kind }) => {
      if (kind !== "part") return null;
      const own = graph?.own_parts?.find((part) => part.id === partId);
      const count = countOf(partId);
      return own === undefined
        ? { count, copyHere: () => void copyHere(partId) }
        : { count, saveOut: () => setAsked({ partId, name: own.name, count }) };
    },
    dialog:
      asked === null ? null : (
        <SavePartOutDialog
          assemblyName={graph?.assembly.name ?? ""}
          defaultName={asked.name}
          count={asked.count}
          pending={busy}
          error={refused}
          onSave={(name, folder) => void saveOut(asked.partId, name, folder)}
          onCancel={cancel}
        />
      ),
  };
}
