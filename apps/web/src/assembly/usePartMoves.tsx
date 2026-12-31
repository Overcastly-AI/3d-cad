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
  PartSaveOutError,
  savePartOut,
} from "../api/assemblies";
import { fetchPart } from "../api/parts";
import {
  type SaveOutRefusal,
  SavePartOutDialog,
} from "../components/SavePartOutDialog";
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

const codeOf = (error: unknown) =>
  error instanceof PartSaveOutError ? error.code : null;

/** What to say of a part that became its own without this window hearing that its
 * save did it: null if it is as asked, so the save landed and its answer was lost. */
async function savedElsewhere(
  partId: string,
  name: string,
  folder: string | null,
): Promise<string | null> {
  const part = await fetchPart(partId).catch(() => null);
  if (part === null) {
    return "This part is already its own part, but its name could not be read. Look for it in Parts.";
  }
  if (part.name !== name) {
    return `This part was already saved in another window, as ${part.name}. To name it ${name}, rename it in Parts.`;
  }
  return (part.folder_id ?? null) === folder
    ? null
    : "This part was already saved in another window, in another folder. Move it in Parts.";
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
  const [refused, setRefused] = useState<SaveOutRefusal | null>(null);

  /** The error that kept it from being done, or null once it was. */
  const run = async (
    edit: GraphEdit,
    send: (version: number) => Promise<{ doc_version: number }>,
    failure: string,
  ): Promise<Error | null> => {
    if (graph === undefined) return new Error(failure);
    setBusy(true);
    onError(null);
    let why: Error | null = null;
    try {
      await saveGraphEdit(assemblyId, edit, graph, send);
    } catch (error) {
      why = error instanceof Error ? error : new Error(failure);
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
    if (why !== null) onError(why.message);
  };
  const saveOut = async (
    partId: string,
    name: string,
    folder: string | null,
  ) => {
    setRefused(null);
    let answered = false;
    const why = await run(
      partSavedOut(partId),
      async (version) => {
        const now = await savePartOut(
          assemblyId,
          partId,
          version,
          name,
          folder,
        );
        answered = true;
        return now;
      },
      "The part could not be saved.",
    );
    const code = codeOf(why);
    if (code === "folder_not_found") {
      void queryClient.invalidateQueries({ queryKey: ["folders", "part"] });
      setRefused({ field: "folder", message: "Folder not found." });
      return;
    }
    let message = why?.message ?? null;
    if ((why === null && !answered) || code === "part_is_linked") {
      message = await savedElsewhere(partId, name, folder);
    }
    if (message === null) setAsked(null);
    else setRefused({ field: "name", message });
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
