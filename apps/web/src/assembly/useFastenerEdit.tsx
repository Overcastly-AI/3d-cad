/**
 * Change a placed fastener in place (FASTENER-RESIZE): the insert dialog's
 * card on a fastener that is already there, for it alone or for every one like
 * it. The server applies the edit to an unstored copy of the assembly and the
 * preview solves that, so what is shown is what OK writes: one write, one undo
 * step, the same instances.
 */
import { useQuery } from "@tanstack/react-query";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type {
  InstancePlacementResult,
  InstanceResponse,
} from "../api/assemblies";
import {
  editFasteners,
  fetchFastenerCatalog,
  previewFastenerEdit,
} from "../api/fasteners";
import { FastenerPanel } from "../components/FastenerPanel";
import { movedOn } from "../lib/saveEdit";
import { acknowledge, basisOf, ChangedElsewhereError } from "../lib/saveOver";
import { useSettled } from "../lib/useSettled";
import type { PreviewedPart } from "../viewport/PlacementPreviewLayer";
import type { AssemblyCommand } from "./assemblyCommands";
import {
  editBody,
  editProblem,
  formOf,
  identicalFasteners,
  partsWithout,
  placedFastener,
  placedHoles,
} from "./fastenerEdits";
import { type FastenerForm, NEW_FASTENER, planFastener } from "./fasteners";
import { useFastenerPickStore } from "./fastenerStore";
import { saveFasteners } from "./saveFasteners";
import type { GraphPart } from "./saveGraphEdit";
import { PREVIEW_DEBOUNCE_MS, useFastenerSolve } from "./useFastenerSolve";
import { type FastenerToolInput, useStackParts } from "./useStackParts";

const NOTHING: ReadonlySet<string> = new Set();

export type FastenerScope = "this" | "identical";

export interface FastenerEditApi {
  command: AssemblyCommand;
  writing: boolean;
  hud: ReactNode;
  previewed: readonly PreviewedPart[];
  /** Components the preview stands in for (their copies too). */
  replaced: ReadonlySet<string>;
  /** Whether `instance` is a library fastener (or in the stack of one). */
  editable: (instance: InstanceResponse) => boolean;
  openEdit: (instance: InstanceResponse) => void;
}

/** The component a drawn row is of: its own, or the one it is a copy of. */
const ownerOf = (row: InstancePlacementResult) =>
  row.pattern?.seed_instance_id ??
  row.mirror?.seed_instance_id ??
  row.instance_id;

export function useFastenerEdit(input: FastenerToolInput): FastenerEditApi {
  const { assemblyId, docVersion, instances, mates, partTrees } = input;
  const editing = useFastenerPickStore((s) => s.editing);
  const setEditing = useFastenerPickStore((s) => s.setEditing);
  // Leaving the workspace ends the edit.
  useEffect(() => () => setEditing(null), [setEditing]);
  const [scope, setScope] = useState<FastenerScope>("this");
  const [form, setForm] = useState<FastenerForm>(NEW_FASTENER);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const one = useMemo(
    () =>
      editing === null
        ? null
        : placedFastener(editing, instances, mates, partTrees),
    [editing, instances, mates, partTrees],
  );
  const open = one !== null;
  const identical = useMemo(
    () =>
      one === null ? [] : identicalFasteners(one, instances, mates, partTrees),
    [one, instances, mates, partTrees],
  );
  const placed = useMemo(
    () => (scope === "identical" ? identical : identical.slice(0, 1)),
    [scope, identical],
  );

  const catalogQuery = useQuery({
    queryKey: ["fastener-catalog"],
    enabled: open,
    queryFn: () => fetchFastenerCatalog(),
    staleTime: Infinity,
  });
  const catalog = catalogQuery.data;

  const parts = useStackParts(open, input);
  const { sceneInstances, nameOf } = input;
  const { loading } = input.overlays;
  const reading = useMemo(() => {
    // Until the parts can be read, the hole says nothing: not a length to offer.
    if (catalog === undefined || !open || loading) return null;
    const seeds = new Map(sceneInstances.map((s) => [s.id, s.groupId]));
    const holes = placedHoles(placed, parts);
    const plan = planFastener(
      form,
      holes.filter((hole) => hole !== null),
      partsWithout(parts, placed, (id) => seeds.get(id)),
      catalog,
    );
    const turn = form.flip !== (placed[0]?.seat?.flip ?? false);
    return {
      plan,
      body: editBody(placed, holes, plan, turn),
      holes,
    };
  }, [catalog, open, loading, form, placed, parts, sceneInstances]);

  // Opened on the fastener as it is: nothing to preview until it differs.
  const unchanged =
    one !== null && JSON.stringify(form) === JSON.stringify(formOf(one));
  const refused =
    unchanged || reading === null
      ? null
      : editProblem(placed, reading.holes, reading.plan, form, nameOf);
  const key =
    reading === null || unchanged || refused !== null
      ? null
      : JSON.stringify(reading.body);
  const pending = useMemo(
    () =>
      key === null || reading === null ? null : { key, body: reading.body },
    // `reading.body` is what `key` spells.
    [key],
  );
  const settled = useSettled(pending, PREVIEW_DEBOUNCE_MS);
  const editQuery = useQuery({
    queryKey: ["fastener-edit", assemblyId, docVersion, settled?.key ?? ""],
    enabled: settled !== null,
    queryFn: () =>
      previewFastenerEdit(assemblyId, {
        ...(settled as NonNullable<typeof settled>).body,
        expected_version: docVersion,
      }),
    staleTime: Infinity,
    retry: false,
  });
  const after =
    settled !== null && settled.key === key ? editQuery.data : undefined;
  const { request, changed, placedBy } = useMemo(() => {
    if (after === undefined || key === null) {
      return { request: null, changed: NOTHING, placedBy: NOTHING };
    }
    const ids = new Set(after.instance_ids);
    return {
      request: { key, body: after.request },
      changed: ids,
      placedBy: new Set([
        ...(after.request.mates ?? []).flatMap(({ mate_id, mate }) =>
          mate.type === "joint" && ids.has(mate.b.instance_id) ? [mate_id] : [],
        ),
        ...(after.request.patterns ?? []).flatMap((row) =>
          row.pattern.seed_instance_ids.some((id) => ids.has(id))
            ? [row.pattern_id]
            : [],
        ),
      ]),
    };
  }, [after, key]);
  const isOurs = useCallback(
    (row: InstancePlacementResult) => changed.has(ownerOf(row)),
    [changed],
  );
  const solve = useFastenerSolve({
    open,
    assemblyId,
    docVersion,
    request,
    isOurs,
    placedBy,
    nameOf: input.nameOf,
  });
  const problem = refused ?? editQuery.error?.message ?? solve.problem;

  const members = useMemo(
    () => new Set(placed.flatMap((row) => row.members)),
    [placed],
  );
  const showing = solve.previewed.length > 0 && request !== null;

  // The assembly as the dialog was opened on it.
  const basis = useRef(basisOf<GraphPart>(null));
  const close = useCallback(() => {
    setEditing(null);
    setError(null);
  }, []);
  const openEdit = useCallback(
    (instance: InstanceResponse) => {
      const found = placedFastener(instance.id, instances, mates, partTrees);
      if (found === null) return;
      basis.current = basisOf<GraphPart>({
        doc_version: docVersion,
        instances: [...instances],
        mates: [...mates],
      });
      setForm(formOf(found));
      setScope("this");
      setError(null);
      setEditing(found.instanceId);
    },
    [docVersion, instances, mates, partTrees],
  );
  const editable = useCallback(
    (instance: InstanceResponse) =>
      placedFastener(instance.id, instances, mates, partTrees) !== null,
    [instances, mates, partTrees],
  );
  // Its fastener was removed, or undone away, under the dialog.
  useEffect(() => {
    if (editing !== null && !instances.some((i) => i.id === editing)) close();
  }, [editing, instances, close]);

  const canSubmit = solve.ready && problem === null && request !== null;
  const { refreshGraph } = input;
  const submit = useCallback(() => {
    if (!canSubmit || writing || pending === null) return;
    setWriting(true);
    setError(null);
    void (async () => {
      try {
        const current = {
          doc_version: docVersion,
          instances: [...instances],
          mates: [...mates],
        };
        await saveFasteners({
          assemblyId,
          placed,
          form,
          basis: basis.current,
          current,
          partTrees,
          send: (version) =>
            editFasteners(assemblyId, {
              ...pending.body,
              expected_version: version,
            }),
        });
        await refreshGraph();
        close();
      } catch (failure) {
        // The next OK is from a user who knows.
        if (failure instanceof ChangedElsewhereError) {
          acknowledge(basis.current, failure.now as GraphPart);
        }
        if (movedOn(failure)) void refreshGraph();
        setError(
          failure instanceof Error
            ? failure.message
            : "The fastener could not be changed.",
        );
      } finally {
        setWriting(false);
      }
    })();
  }, [
    canSubmit,
    writing,
    pending,
    assemblyId,
    docVersion,
    instances,
    mates,
    partTrees,
    placed,
    form,
    refreshGraph,
    close,
  ]);

  // Named as the parts list will: from the edit itself once it is known.
  const named = (after?.request.instances ?? []).filter((row) =>
    changed.has(row.instance_id),
  );
  const first = named.slice(0, reading?.plan.members.length ?? 0);
  const plan = reading?.plan ?? null;
  const copies = sceneInstances.filter(
    (row) => row.patternCopy === true && members.has(row.groupId ?? ""),
  ).length;
  const leads = new Set(placed.map((row) => row.instanceId));
  const filled =
    placed.length +
    sceneInstances.filter(
      (row) => row.patternCopy === true && leads.has(row.groupId ?? ""),
    ).length;

  return {
    command: {
      name: "fastener-edit",
      open,
      cancel: close,
      back: () => {
        if (!writing) close();
      },
      ok: submit,
    },
    writing,
    hud: open ? (
      <FastenerPanel
        catalog={catalog ?? null}
        catalogError={catalogQuery.error?.message ?? null}
        form={form}
        onChange={setForm}
        plan={plan}
        designation={
          first[0]?.fastener?.designation ??
          partTrees?.get(
            instances.find((i) => i.id === one.instanceId)?.ref_document_id ??
              "",
          )?.fastener?.designation ??
          null
        }
        stackDesignations={first
          .slice(1)
          .flatMap((row) => row.fastener?.designation ?? [])}
        filled={filled}
        nameOf={input.nameOf}
        editing={{
          scope,
          onScope: setScope,
          identical: identical.length,
          copies,
          unchanged,
        }}
        previewing={!unchanged && !solve.ready && problem === null}
        previewCount={solve.previewed.length}
        problem={problem}
        clashesWith={solve.clashesWith}
        canInsert={canSubmit}
        submitting={writing}
        error={error}
        onSubmit={submit}
        onCancel={close}
      />
    ) : null,
    previewed: solve.previewed,
    replaced: showing ? members : NOTHING,
    editable,
    openEdit,
  };
}
