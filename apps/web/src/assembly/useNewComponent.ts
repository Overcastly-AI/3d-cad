/**
 * New component: an empty part that belongs to this assembly, opened in place
 * to be drawn (Fusion's New Component). With something in the assembly already
 * it first asks for a flat face, as SolidWorks does: the component starts there,
 * with a sketch on it, and is held there. Or it starts at the origin.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import {
  type AssemblyGraphResponse,
  type ComponentStart,
  createComponent,
  type EvaluateAssemblyResult,
  type InstanceResponse,
} from "../api/assemblies";
import type { LastAdd } from "../lib/saveEdit";
import { askFirstSketch } from "../routes/part/firstSketch";
import { useLastCommandStore } from "../shortcuts/lastCommand";
import type { AssemblyCommand } from "./assemblyCommands";
import { useEditInPlace } from "./InContextIssues";
import { type PickedFace, usePatternPickStore } from "./patternStore";
import { addToGraph, ownComponentRows } from "./saveGraphEdit";

/** The start on *face*, or why it cannot be one. */
export function startOn(
  face: PickedFace,
  evaluation: EvaluateAssemblyResult | undefined,
): ComponentStart | { refused: string } {
  const row = evaluation?.instances.find(
    (instance) => instance.instance_id === face.instanceId,
  );
  if (row === undefined)
    return {
      refused: "That face is no longer in the assembly. Pick it again.",
    };
  if (row.pattern != null || row.mirror != null)
    return {
      refused:
        "That is a copy made by a pattern or a mirror. Pick the face on the original.",
    };
  return {
    face: {
      kind: "face",
      instance_id: face.instanceId,
      signature: face.signature,
    },
    host_placement: row.placement,
  };
}

export interface NewComponent {
  making: boolean;
  /** It is asking for a face. */
  asking: boolean;
  /** The command's button: ask, or stop asking. */
  start: () => void;
  atOrigin: () => void;
  cancel: () => void;
  command: AssemblyCommand;
}

export function useNewComponent({
  assemblyId,
  graph,
  evaluation,
  refreshGraph,
  onError,
}: {
  assemblyId: string;
  graph: AssemblyGraphResponse | undefined;
  evaluation: EvaluateAssemblyResult | undefined;
  refreshGraph: () => Promise<unknown>;
  onError: (message: string | null) => void;
}): NewComponent {
  const editInPlace = useEditInPlace(assemblyId);
  const note = useLastCommandStore((state) => state.note);
  const arm = usePatternPickStore((state) => state.arm);
  const asking = usePatternPickStore((state) => state.picking === "start");
  const face = usePatternPickStore((state) => state.startFace);
  const clear = usePatternPickStore((state) => state.clear);
  const [making, setMaking] = useState(false);
  const running = useRef(false);
  // Sent and perhaps not answered: a second press must not make it twice.
  const last: LastAdd = useRef(null);

  const make = useCallback(
    (on?: ComponentStart) => {
      if (graph === undefined || running.current) return;
      running.current = true;
      setMaking(true);
      onError(null);
      const there = graph.instances.map((instance) => instance.id);
      void (async () => {
        try {
          const made = await addToGraph<
            InstanceResponse,
            Pick<InstanceResponse, "id" | "ref_document_id">
          >(
            assemblyId,
            last,
            {
              rows: ownComponentRows,
              body: { there, on },
              is: (row) => !there.includes(row.id),
            },
            graph,
            async (version) =>
              (await createComponent(assemblyId, version, on)).instance,
            (row) => row,
          );
          // Read first, so the way back shows it.
          await refreshGraph();
          if (on !== undefined) askFirstSketch(made.ref_document_id);
          editInPlace(made.ref_document_id, made.id);
        } catch (error) {
          void refreshGraph();
          onError(
            error instanceof Error
              ? error.message
              : "The component could not be made.",
          );
        } finally {
          running.current = false;
          setMaking(false);
        }
      })();
    },
    [assemblyId, graph, refreshGraph, onError, editInPlace],
  );

  const atOrigin = useCallback(() => {
    clear();
    make();
  }, [clear, make]);
  const start = useCallback(() => {
    if (asking) {
      clear();
      return;
    }
    note("assembly", "new-component");
    onError(null);
    // With no body there is no face to ask for.
    if (evaluation?.instances.some((row) => row.part_mesh_glb_id !== null))
      arm("start");
    else make();
  }, [asking, clear, note, onError, evaluation, arm, make]);

  useEffect(() => {
    if (face === null) return;
    clear();
    const on = startOn(face, evaluation);
    if ("refused" in on) {
      onError(on.refused);
      arm("start");
    } else make(on);
  }, [face, clear, evaluation, onError, arm, make]);

  return {
    making,
    asking,
    start,
    atOrigin,
    cancel: clear,
    command: {
      name: "new component",
      open: asking,
      cancel: clear,
      ok: atOrigin,
    },
  };
}
