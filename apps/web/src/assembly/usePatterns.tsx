/**
 * Component patterns in the assembly workspace (ASM-A3-PATTERN): the dialog's
 * state and writes, the tree section and the band's Pattern button, owned here
 * so the workspace page only mounts what this returns.
 *
 * A pattern is created or replaced with ONE write and deleted with one, each
 * an undo step; the workspace then re-reads the graph, whose new version
 * re-solves the assembly and draws the copies. A viewport edge pick (the
 * direction, axis or a hole of the set) goes through `usePatternPickStore`.
 * While the dialog is open the server solves its pattern on every change
 * (`usePatternPreview`), so the copies are seen before OK.
 */
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  type EvaluateAssemblyRequest,
  type EvaluateAssemblyResult,
  type InstanceResponse,
  type MateResponse,
} from "../api/assemblies";
import {
  type ComponentPattern,
  createPattern,
  deletePattern,
  type PatternCount,
  type PatternResponse,
  updatePattern,
} from "../api/patterns";
import { PatternPanel } from "../components/PatternPanel";
import { PatternTreeSection } from "../components/PatternTreeSection";
import { useLastCommandStore } from "../shortcuts/lastCommand";
import type { AssemblyCommand } from "./assemblyCommands";
import { withWholeStacks } from "./fastenerStacks";
import {
  buildPattern,
  formFromPattern,
  newPatternForm,
  type PatternForm,
} from "./patterns";
import { usePatternPickStore } from "./patternStore";
import type { PreviewedPart } from "../viewport/PlacementPreviewLayer";
import type { InstanceGeometry } from "../viewport/useInstanceGeometries";
import {
  acknowledge,
  type Basis,
  basisOf,
  ChangedElsewhereError,
} from "../lib/saveOver";
import { movedOn } from "../lib/saveEdit";
import { patternRemoval, saveGraphEdit } from "./saveGraphEdit";
import { saveOverGraph } from "./saveOverGraph";
import { usePatternPreview } from "./usePatternPreview";

/** What the pattern and mirror dialogs both read. */
export interface CopyToolInput {
  assemblyId: string;
  docVersion: number;
  instances: readonly InstanceResponse[];
  evaluation: EvaluateAssemblyResult | undefined;
  /** The solve on screen is superseded: counts are not claimed. */
  stale: boolean;
  selectedInstanceId: string | null;
  nameOf: (instanceId: string) => string;
  refreshGraph: () => Promise<unknown>;
  onError: (message: string | null) => void;
  /** Another write is in flight: the tree's actions hold. */
  busy: boolean;
}

export interface UsePatternsInput extends CopyToolInput {
  patterns: readonly PatternResponse[];
  /** The joints, which say what belongs to one bolted stack. */
  mates: readonly MateResponse[];
  /** The stored assembly's evaluate request, and what it was built from. */
  evaluateRequest: EvaluateAssemblyRequest | null;
  worldKey: string;
  /** The meshes on screen, by content address. */
  byMeshId: ReadonlyMap<string, InstanceGeometry>;
}

interface DialogState {
  mode: "create" | "edit";
  patternId: string | null;
  form: PatternForm;
  /** The stored pattern a save replaces. */
  basis: Basis<ComponentPattern>;
}

export interface Patterns {
  /** The dialog, as the workspace's one-command rule sees it. */
  command: AssemblyCommand;
  /** A pattern write is in flight. */
  writing: boolean;
  /** A viewport edge pick is armed (the page fetches overlays for it). */
  picking: boolean;
  /** The band's Pattern button. */
  band: { active: boolean; blocker: string | null; onToggle: () => void };
  /** Open it on this component, whatever is selected. */
  createFrom: (instanceId: string) => void;
  hud: ReactNode;
  treeSection: ReactNode;
  /** The copies the open dialog would make. */
  previewed: readonly PreviewedPart[];
  /** The stored pattern whose own copies the preview replaces, or null. */
  replacedPatternId: string | null;
  /** Components a hole pick looks through: the ones being repeated. */
  seeThrough: ReadonlySet<string>;
}

const NO_COMPONENTS: ReadonlySet<string> = new Set();

export function usePatterns(input: UsePatternsInput): Patterns {
  const {
    assemblyId,
    docVersion,
    patterns,
    mates,
    instances,
    evaluation,
    selectedInstanceId,
    refreshGraph,
    onError,
  } = input;
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picking = usePatternPickStore((s) => s.picking);
  const picked = usePatternPickStore((s) => s.picked);
  const arm = usePatternPickStore((s) => s.arm);
  const clearPick = usePatternPickStore((s) => s.clear);

  // A finished viewport pick lands in the form.
  useEffect(() => {
    if (picked === null) return;
    const edge = { instanceId: picked.instanceId, signature: picked.signature };
    setDialog((current) =>
      current === null
        ? current
        : {
            ...current,
            form:
              picked.target === "axis"
                ? { ...current.form, axis: "edge", edge }
                : { ...current.form, hole: edge, alsoOn: [] },
          },
    );
    clearPick();
  }, [picked, clearPick]);

  // Leaving the workspace drops any armed pick.
  useEffect(() => () => usePatternPickStore.getState().clear(), []);

  const close = useCallback(() => {
    setDialog(null);
    setError(null);
    clearPick();
  }, [clearPick]);

  const openCreate = useCallback(
    (seed: string | null) => {
      setError(null);
      useLastCommandStore.getState().note("assembly", "pattern");
      setDialog({
        mode: "create",
        patternId: null,
        form: newPatternForm(
          seed === null ? [] : withWholeStacks(mates, [seed]),
        ),
        basis: basisOf<ComponentPattern>(null),
      });
    },
    [mates],
  );

  const openEdit = useCallback((pattern: PatternResponse) => {
    setError(null);
    setDialog({
      mode: "edit",
      patternId: pattern.id,
      form: formFromPattern(pattern.pattern),
      basis: basisOf(pattern.pattern),
    });
  }, []);

  const built = useMemo(
    () => (dialog === null ? null : buildPattern(dialog.form)),
    [dialog],
  );
  const preview = usePatternPreview({
    assemblyId,
    worldKey: input.worldKey,
    evaluateRequest: input.evaluateRequest,
    byMeshId: input.byMeshId,
    pattern: built !== null && "pattern" in built ? built.pattern : null,
    patternId: dialog?.patternId ?? null,
  });
  const refusal = preview.problem;

  const submit = useCallback(() => {
    if (dialog === null || built === null || writing || refusal !== null)
      return;
    if ("error" in built) {
      setError(built.error);
      return;
    }
    setWriting(true);
    setError(null);
    void (async () => {
      try {
        await saveOverGraph<ComponentPattern>({
          assemblyId,
          what: "This pattern",
          basis: dialog.basis,
          docVersion,
          shown: { patterns: [...patterns] },
          id: dialog.patternId,
          rows: (graph) =>
            (graph.patterns ?? []).map((row) => ({
              id: row.id,
              object: row.pattern,
            })),
          payload: () => built.pattern,
          send: (version, pattern, id) =>
            id === null
              ? createPattern(assemblyId, pattern, version)
              : updatePattern(assemblyId, id, pattern, version),
        });
        await refreshGraph();
        close();
      } catch (failure) {
        if (failure instanceof ChangedElsewhereError) {
          // The next OK is from a user who knows.
          acknowledge(dialog.basis, failure.now as ComponentPattern | null);
        }
        if (movedOn(failure)) void refreshGraph();
        setError(
          failure instanceof Error
            ? failure.message
            : "The pattern could not be saved.",
        );
      } finally {
        setWriting(false);
      }
    })();
  }, [
    dialog,
    built,
    writing,
    refusal,
    patterns,
    assemblyId,
    docVersion,
    refreshGraph,
    close,
  ]);

  const remove = useCallback(
    (pattern: PatternResponse) => {
      setWriting(true);
      onError(null);
      void (async () => {
        try {
          await saveGraphEdit(
            assemblyId,
            patternRemoval(pattern.id),
            { doc_version: docVersion, patterns: [...patterns] },
            (version) => deletePattern(assemblyId, pattern.id, version),
          );
          await refreshGraph();
        } catch (failure) {
          if (movedOn(failure)) void refreshGraph();
          onError(
            failure instanceof Error
              ? failure.message
              : "The pattern could not be removed.",
          );
        } finally {
          setWriting(false);
        }
      })();
    },
    [assemblyId, docVersion, patterns, refreshGraph, onError],
  );

  const states = useMemo(
    () =>
      new Map<string, PatternCount>(
        (evaluation?.pattern_states ?? []).map((s) => [s.pattern_id, s]),
      ),
    [evaluation],
  );

  const seeds = dialog?.form.seeds;
  const seeThrough = useMemo(
    () =>
      picking === "hole" && seeds !== undefined
        ? new Set(seeds)
        : NO_COMPONENTS,
    [picking, seeds],
  );

  const blocker = instances.length === 0 ? "Add a part first" : null;
  return {
    command: {
      name: "pattern",
      open: dialog !== null,
      cancel: close,
      back: () => {
        if (picking !== null) arm(null);
        else if (!writing) close();
      },
      ok: submit,
    },
    writing,
    picking: picking !== null,
    band: {
      active: dialog !== null,
      blocker,
      onToggle: () =>
        dialog !== null ? close() : openCreate(selectedInstanceId),
    },
    createFrom: openCreate,

    hud:
      dialog === null ? null : (
        <PatternPanel
          mode={dialog.mode}
          form={dialog.form}
          onChange={(form) => {
            setError(null);
            // Ticking a screw brings its washers and nut; any can be unticked.
            const added = form.seeds.filter(
              (id) => !dialog.form.seeds.includes(id),
            );
            const seeds = withWholeStacks(mates, form.seeds, added);
            setDialog({ ...dialog, form: { ...form, seeds } });
          }}
          instances={instances}
          nameOf={input.nameOf}
          picking={picking}
          onPick={arm}
          submitting={writing}
          error={error ?? refusal}
          refused={refusal !== null}
          warning={preview.warning}
          previewing={preview.pending}
          previewCount={preview.copies.length}
          onSubmit={submit}
          onCancel={close}
        />
      ),
    treeSection: (
      <PatternTreeSection
        patterns={patterns}
        instances={instances}
        states={states}
        stale={input.stale}
        busy={input.busy || writing}
        onEdit={openEdit}
        onDelete={remove}
      />
    ),
    previewed: preview.copies,
    replacedPatternId: preview.replaces,
    seeThrough,
  };
}
