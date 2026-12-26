/**
 * Insert fastener in the assembly workspace (FASTENER-LIBRARY): the dialog's
 * state, its server-solved preview and the one write, owned here so the page
 * only mounts what this returns.
 *
 * The preview evaluates the assembly with the unstored fasteners of every
 * picked hole (`fastenerPreview`), and runs the same interference check Clash does,
 * so a screw too long for its hole says so before it is inserted. OK sends one
 * write: one undo step takes every fastener back.
 */
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useRef,
} from "react";

import { movedOn } from "../lib/saveEdit";
import type { InstancePlacementResult } from "../api/assemblies";
import {
  type FastenerPreview,
  type FastenerRole,
  fetchFastenerCatalog,
  insertFasteners,
  previewFastener,
} from "../api/fasteners";
import { FastenerPanel } from "../components/FastenerPanel";
import type { PreviewedPart } from "../viewport/PlacementPreviewLayer";
import type { AssemblyCommand } from "./assemblyCommands";
import {
  fastenerPreviewRequest,
  previewFastenerId,
  previewMembers,
  previewPatternId,
  seatOrigin,
} from "./fastenerPreview";
import { type FastenerForm, NEW_FASTENER, planFastener } from "./fasteners";
import { useFastenerPickStore } from "./fastenerStore";
import { useFastenerSolve } from "./useFastenerSolve";
import { type FastenerToolInput, useStackParts } from "./useStackParts";

/** What every previewed fastener's, and pattern's, id starts with. */
const PREVIEW_IDS = previewFastenerId(0).slice(0, -4);
const PREVIEW_PATTERNS = previewPatternId(0).slice(0, -4);

const NOTHING: ReadonlySet<string> = new Set();

/** A previewed fastener, or its pattern's copy. */
const isOurs = (row: InstancePlacementResult) =>
  row.instance_id.startsWith(PREVIEW_IDS) ||
  row.pattern?.pattern_id.startsWith(PREVIEW_PATTERNS) === true;

import type { Mate } from "../api/assemblies";
import { type Basis, ChangedElsewhereError, holdsSent } from "../lib/saveOver";
import { addToGraph, mateRows } from "./saveGraphEdit";

export interface FastenerInsertApi {
  /** The dialog, as the workspace's one-command rule sees it. */
  command: AssemblyCommand;
  writing: boolean;
  band: { active: boolean; blocker: string | null; onToggle: () => void };
  hud: ReactNode;
  previewed: readonly PreviewedPart[];
}

export function useFastenerInsert(input: FastenerToolInput): FastenerInsertApi {
  const { assemblyId, docVersion, evaluateRequest, refreshGraph } = input;
  const open = useFastenerPickStore((s) => s.active);
  const holes = useFastenerPickStore((s) => s.holes);
  const setActive = useFastenerPickStore((s) => s.setActive);
  const toggleHole = useFastenerPickStore((s) => s.toggleHole);
  const [form, setForm] = useState<FastenerForm>(NEW_FASTENER);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // What an OK with no answer sent, for as long as the dialog is open.
  const last = useRef<Basis<unknown> | null>(null);
  const lastChosen = useRef("");

  const catalogQuery = useQuery({
    queryKey: ["fastener-catalog"],
    enabled: open,
    queryFn: () => fetchFastenerCatalog(),
    staleTime: Infinity,
  });
  const catalog = catalogQuery.data;

  const { instances } = input;
  const parts = useStackParts(open, input);

  const plan = useMemo(
    () =>
      catalog === undefined ? null : planFastener(form, holes, parts, catalog),
    [form, holes, parts, catalog],
  );

  // One expanded fastener per member; the two washers are one request.
  const memberKey = JSON.stringify(
    (plan?.members ?? []).map((m) => [m.role, m.spec, m.offset]),
  );
  const { previews, previewError } = useQueries({
    queries: (plan?.members ?? []).map((member) => ({
      queryKey: ["fastener-preview", JSON.stringify(member.spec)],
      enabled: open,
      queryFn: () => previewFastener(member.spec),
      staleTime: Infinity,
      retry: false,
    })),
    combine: (results) => {
      const byRole = new Map<FastenerRole, FastenerPreview>();
      results.forEach((result, i) => {
        const role = plan?.members[i]?.role;
        if (role !== undefined && result.data !== undefined) {
          byRole.set(role, result.data);
        }
      });
      return {
        previews: byRole,
        previewError:
          results.find((result) => result.error !== null)?.error?.message ??
          null,
      };
    },
  });
  const previewsReady =
    plan !== null && plan.members.every((m) => previews.has(m.role));

  // The seats as text, so a re-render with the same holes is the same request.
  const seats = plan?.seats ?? [];
  const holesKey = JSON.stringify([
    seats.map((s) => [
      s.near.instanceId,
      s.near.rim.index,
      s.far?.instanceId,
      s.far?.rim.index,
    ]),
    plan?.flip,
    form.everyHole,
  ]);
  const request = useMemo(
    () =>
      !open ||
      evaluateRequest === null ||
      plan === null ||
      !previewsReady ||
      plan.seats.length === 0
        ? null
        : {
            key: `${memberKey}|${holesKey}`,
            placedBy: new Set([
              ...previewMembers(plan).map((m) => m.jointId),
              ...plan.seats.map((_, i) => previewPatternId(i)),
            ]),
            body: fastenerPreviewRequest(
              evaluateRequest,
              previews,
              plan,
              form.everyHole,
            ),
          },
    // `plan` and `previews` are covered by the keys.
    [open, evaluateRequest, previewsReady, memberKey, holesKey],
  );
  const {
    solved,
    ready,
    previewed,
    problem: unsolved,
    clashesWith,
  } = useFastenerSolve({
    open,
    assemblyId,
    docVersion,
    request,
    isOurs,
    placedBy: request?.placedBy ?? NOTHING,
    nameOf: input.nameOf,
  });
  const problem = previewError ?? unsolved;

  /** Holes the whole insert fills, its patterns' included. */
  const filled = seats.reduce((sum, _, i) => {
    const state = form.everyHole
      ? solved?.pattern_states?.find(
          (s) => s.pattern_id === previewPatternId(i),
        )
      : undefined;
    return sum + (state?.count ?? 1);
  }, 0);

  const close = useCallback(() => {
    last.current = null;
    setActive(false);
    setError(null);
  }, [setActive]);
  const start = () => {
    // The washers and nut stay as last chosen, as Toolbox keeps its stacks.
    setForm(({ headWasher, far }) => ({ ...NEW_FASTENER, headWasher, far }));
    setError(null);
    setActive(true);
  };
  // Leaving the workspace ends the pick.
  useEffect(() => () => setActive(false), [setActive]);

  const canInsert = ready && problem === null && seats.length > 0;
  const submit = useCallback(() => {
    if (!canInsert || writing || plan === null) return;
    const poses = new Map(
      (solved?.instances ?? []).map((row) => [row.instance_id, row.placement]),
    );
    const members = previewMembers(plan);
    const placed = (seat: number, role: FastenerRole) =>
      poses.get(
        members.find(
          (row) => row.seatIndex === seat && row.member.role === role,
        )?.id ?? "",
      );
    setWriting(true);
    setError(null);
    void (async () => {
      try {
        const seated = plan.seats.map((seat, i) => ({
          origin: seatOrigin(seat.near, plan.flip),
          far: seat.far === null ? null : seatOrigin(seat.far, false),
          every_hole: form.everyHole,
          placement: placed(i, "screw") ?? null,
          stack_placements: Object.fromEntries(
            plan.members.flatMap(({ role }) => {
              const pose = role === "screw" ? undefined : placed(i, role);
              return pose === undefined ? [] : [[role, pose]];
            }),
          ),
        }));
        const chosen = JSON.stringify([plan.spec, plan.withStack]);
        const sent = last.current?.sentAt == null ? chosen : lastChosen.current;
        await addToGraph<Mate, unknown>(
          assemblyId,
          last,
          {
            rows: mateRows,
            // The same holes: another size after a lost reply is not a second
            // fastener in each.
            body: seated.map(({ origin, far }) => [origin, far]),
            is: (mate) =>
              mate.type === "joint" &&
              seated.some(({ origin }) => holdsSent(origin, mate.a, mate.a)),
          },
          undefined,
          (version) => {
            lastChosen.current = chosen;
            return insertFasteners(
              assemblyId,
              plan.spec,
              plan.withStack,
              seated,
              version,
            );
          },
          () => {
            if (sent === chosen) return null;
            throw new ChangedElsewhereError(
              "",
              null,
              "The last try did put these fasteners in, as they were chosen then. Close this and edit them to change them.",
            );
          },
        );
        await refreshGraph();
        close();
      } catch (failure) {
        // The holes may have moved: preview them again before a second OK.
        if (movedOn(failure)) void refreshGraph();
        setError(
          failure instanceof Error
            ? failure.message
            : "The fasteners could not be inserted.",
        );
      } finally {
        setWriting(false);
      }
    })();
  }, [
    canInsert,
    writing,
    plan,
    solved,
    assemblyId,
    form.everyHole,
    docVersion,
    refreshGraph,
    close,
  ]);

  return {
    command: {
      name: "fastener",
      open,
      cancel: close,
      back: () => {
        if (!writing) close();
      },
      ok: submit,
    },
    writing,
    band: {
      active: open,
      blocker: instances.length === 0 ? "Add a part first" : null,
      onToggle: () => (open ? close() : start()),
    },
    hud: open ? (
      <FastenerPanel
        catalog={catalog ?? null}
        catalogError={catalogQuery.error?.message ?? null}
        form={form}
        onChange={setForm}
        plan={plan}
        designation={previews.get("screw")?.designation ?? null}
        stackDesignations={(plan?.members ?? []).flatMap(({ role }) =>
          role === "screw" ? [] : (previews.get(role)?.designation ?? []),
        )}
        filled={filled}
        nameOf={input.nameOf}
        onRemoveHole={(hole) =>
          toggleHole(hole.instanceId, hole.index, hole.signature)
        }
        previewing={seats.length > 0 && !ready && problem === null}
        previewCount={previewed.length}
        problem={problem}
        clashesWith={clashesWith}
        canInsert={canInsert}
        submitting={writing}
        error={error}
        onSubmit={submit}
        onCancel={close}
      />
    ) : null,
    previewed,
  };
}
