/**
 * Mirror components in the assembly workspace (ASM-MIRROR-COMPONENT): the
 * dialog's state and writes, the tree section and the band's Mirror button,
 * owned here so the workspace page only mounts what this returns.
 *
 * A mirror is created or replaced with ONE write and deleted with one, each an
 * undo step; the workspace then re-reads the graph, whose new version re-solves
 * the assembly and draws the twins. A viewport face pick (the mirror plane)
 * goes through `usePatternPickStore`'s "plane" target.
 */
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  type ComponentMirror,
  createMirror,
  deleteMirror,
  type MirrorResponse,
  type MirrorState,
  updateMirror,
} from "../api/mirrors";
import { MirrorPanel } from "../components/MirrorPanel";
import { MirrorTreeSection } from "../components/MirrorTreeSection";
import { useLastCommandStore } from "../shortcuts/lastCommand";
import type { AssemblyCommand } from "./assemblyCommands";
import {
  buildMirror,
  formFromMirror,
  type MirrorForm,
  newMirrorForm,
} from "./mirrors";
import { usePatternPickStore } from "./patternStore";
import {
  acknowledge,
  type Basis,
  basisOf,
  ChangedElsewhereError,
} from "../lib/saveOver";
import { movedOn } from "../lib/saveEdit";
import { mirrorRemoval, saveGraphEdit } from "./saveGraphEdit";
import { saveOverGraph } from "./saveOverGraph";
import type { CopyToolInput } from "./usePatterns";

export interface UseMirrorsInput extends CopyToolInput {
  mirrors: readonly MirrorResponse[];
}

interface DialogState {
  mirrorId: string | null;
  form: MirrorForm;
  /** The stored mirror a save replaces. */
  basis: Basis<ComponentMirror>;
}

export interface Mirrors {
  /** The dialog, as the workspace's one-command rule sees it. */
  command: AssemblyCommand;
  /** A mirror write is in flight. */
  writing: boolean;
  /** The band's Mirror button. */
  band: { active: boolean; blocker: string | null; onToggle: () => void };
  /** Open it on this component, whatever is selected. */
  createFrom: (instanceId: string) => void;
  hud: ReactNode;
  treeSection: ReactNode;
}

export function useMirrors(input: UseMirrorsInput): Mirrors {
  const {
    assemblyId,
    docVersion,
    mirrors,
    instances,
    evaluation,
    selectedInstanceId,
    refreshGraph,
    onError,
  } = input;
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picking = usePatternPickStore((s) => s.picking === "plane");
  const pickedFace = usePatternPickStore((s) => s.pickedFace);
  const arm = usePatternPickStore((s) => s.arm);
  const clearPick = usePatternPickStore((s) => s.clear);

  // A finished viewport pick lands in the form.
  useEffect(() => {
    if (pickedFace === null) return;
    setDialog((current) =>
      current === null
        ? current
        : { ...current, form: { ...current.form, face: pickedFace } },
    );
    clearPick();
  }, [pickedFace, clearPick]);

  const close = useCallback(() => {
    setDialog(null);
    setError(null);
    clearPick();
  }, [clearPick]);

  const openCreate = useCallback((seed: string | null) => {
    setError(null);
    useLastCommandStore.getState().note("assembly", "mirror");
    setDialog({
      mirrorId: null,
      form: newMirrorForm(seed === null ? [] : [seed]),
      basis: basisOf<ComponentMirror>(null),
    });
  }, []);

  const openEdit = useCallback((mirror: MirrorResponse) => {
    setError(null);
    setDialog({
      mirrorId: mirror.id,
      form: formFromMirror(mirror.mirror),
      basis: basisOf(mirror.mirror),
    });
  }, []);

  const submit = useCallback(() => {
    if (dialog === null || writing) return;
    const built = buildMirror(dialog.form);
    if ("error" in built) {
      setError(built.error);
      return;
    }
    setWriting(true);
    setError(null);
    void (async () => {
      try {
        await saveOverGraph<ComponentMirror>({
          assemblyId,
          what: "This mirror",
          basis: dialog.basis,
          docVersion,
          shown: { mirrors: [...mirrors] },
          id: dialog.mirrorId,
          rows: (graph) =>
            (graph.mirrors ?? []).map((row) => ({
              id: row.id,
              object: row.mirror,
            })),
          payload: () => built.mirror,
          send: (version, mirror, id) =>
            id === null
              ? createMirror(assemblyId, mirror, version)
              : updateMirror(assemblyId, id, mirror, version),
        });
        await refreshGraph();
        close();
      } catch (failure) {
        if (failure instanceof ChangedElsewhereError) {
          // The next OK is from a user who knows.
          acknowledge(dialog.basis, failure.now as ComponentMirror | null);
        }
        if (movedOn(failure)) void refreshGraph();
        setError(
          failure instanceof Error
            ? failure.message
            : "The mirror could not be saved.",
        );
      } finally {
        setWriting(false);
      }
    })();
  }, [dialog, writing, mirrors, assemblyId, docVersion, refreshGraph, close]);

  const remove = useCallback(
    (mirror: MirrorResponse) => {
      setWriting(true);
      onError(null);
      void (async () => {
        try {
          await saveGraphEdit(
            assemblyId,
            mirrorRemoval(mirror.id),
            { doc_version: docVersion, mirrors: [...mirrors] },
            (version) => deleteMirror(assemblyId, mirror.id, version),
          );
          await refreshGraph();
        } catch (failure) {
          if (movedOn(failure)) void refreshGraph();
          onError(
            failure instanceof Error
              ? failure.message
              : "The mirror could not be removed.",
          );
        } finally {
          setWriting(false);
        }
      })();
    },
    [assemblyId, docVersion, mirrors, refreshGraph, onError],
  );

  const states = useMemo(
    () =>
      new Map<string, MirrorState>(
        (evaluation?.mirror_states ?? []).map((s) => [s.mirror_id, s]),
      ),
    [evaluation],
  );

  const blocker = instances.length === 0 ? "Add a part first" : null;
  return {
    command: {
      name: "mirror",
      open: dialog !== null,
      cancel: close,
      back: () => {
        if (picking) arm(null);
        else if (!writing) close();
      },
      ok: submit,
    },
    writing,
    band: {
      active: dialog !== null,
      blocker,
      onToggle: () =>
        dialog !== null ? close() : openCreate(selectedInstanceId),
    },
    createFrom: openCreate,

    hud:
      dialog === null ? null : (
        <MirrorPanel
          mode={dialog.mirrorId === null ? "create" : "edit"}
          form={dialog.form}
          onChange={(form) => setDialog({ ...dialog, form })}
          instances={instances}
          nameOf={input.nameOf}
          picking={picking}
          onPick={(armed) => arm(armed ? "plane" : null)}
          submitting={writing}
          error={error}
          onSubmit={submit}
          onCancel={close}
        />
      ),
    treeSection: (
      <MirrorTreeSection
        mirrors={mirrors}
        instances={instances}
        states={states}
        stale={input.stale}
        busy={input.busy || writing}
        onEdit={openEdit}
        onDelete={remove}
      />
    ),
  };
}
