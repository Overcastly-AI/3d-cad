/**
 * The sketch's persistence: the serialized write chain, the FLOW-A2 draft
 * and leave guard, the live debounce loop and the solve feedback.
 * Split out of `PartPage.tsx` (SPLIT-PARTPAGE); behaviour unchanged.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "@tanstack/react-router";

import {
  createFeature,
  type FeatureResponse,
  type FeatureTreeResponse,
  type LengthUnit,
  sketchFeatureCreate,
  sketchFeatureUpdate,
  updateFeature,
} from "../../api/parts";
import { FeatureWriteError } from "../../api/envelope";
import {
  describeInputError,
  INPUT_ERROR_CODES,
} from "../../features/fieldFormulas";
import { constraintsReadInMm } from "../../sketch/formulaUnits";
import { type SolveInfo } from "../../sketch/solveFeedback";
import { planeRefFromSpec } from "../../sketch/plane";
import { useOffsetStatusStore } from "../../sketch/offsetStatus";
import { isProjected } from "../../sketch/project";
import { useSketchStore } from "../../sketch/store";
import {
  clearSketchDraft,
  draftBasis,
  readSketchDraft,
  writeSketchDraft,
} from "../sketchDraft";
import { acknowledge, basisOf, MaybeAddedError } from "../../lib/saveOver";
import { SYNC_DEBOUNCE_MS } from "./openEditor";
import { startRebuild, withSaved } from "./rebuild";
import type { PartDocument } from "./usePartDocument";
import { FeatureChangedError, writeOverFeature } from "./writeFromFresh";

type SketchPersistenceParams = Pick<
  PartDocument,
  | "partId"
  | "queryClient"
  | "mode"
  | "revision"
  | "featureId"
  | "userConstrained"
  | "entityCount"
  | "constraintCount"
  | "treeVersion"
  | "evaluation"
>;

const storedConstraints = (stored: FeatureResponse | null) =>
  stored?.feature.type === "sketch"
    ? (stored.feature.params.constraints ?? [])
    : [];

/** The live sketch, if it holds work that is not in the part. */
function unsavedBuffer(lastSynced: number) {
  const state = useSketchStore.getState();
  if (
    state.mode !== "draw" ||
    state.plane === null ||
    state.entities.length === 0 ||
    (state.featureId !== null && state.revision <= lastSynced)
  ) {
    return null;
  }
  return {
    plane: state.plane,
    entities: [...state.entities],
    constraints: [...state.constraints],
    featureId: state.featureId,
    nextIdIndex: state.nextIdIndex,
    revision: state.revision,
    userConstrained: state.userConstrained,
  };
}

export function useSketchPersistence({
  partId,
  queryClient,
  mode,
  revision,
  featureId,
  userConstrained,
  entityCount,
  constraintCount,
  treeVersion,
  evaluation,
}: SketchPersistenceParams) {
  // ---------------------------------------------------------------------
  // Persistence — one serialized write chain (create binds, update PATCHes;
  // stale tree versions refetch + retry once, so debounced edits never race
  // each other into 422s).
  // ---------------------------------------------------------------------
  const [syncPending, setSyncPending] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const lastSynced = useRef(0);
  const failedRevision = useRef<number | null>(null);
  const treeVersionRef = useRef<number | undefined>(undefined);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const inFlight = useRef(0);
  // A create for the still-unbound sketch is in flight. Guards the double-fire
  // that used to mint duplicate "Sketch1" features (double-Escape during the
  // async save — UI-REVIEW 2026-07-16, Track C P2). A finish requested while a
  // create runs is remembered and lands once the feature binds.
  const creatingRef = useRef(false);
  const pendingExitRef = useRef(false);

  useEffect(() => {
    if (treeVersion !== undefined) treeVersionRef.current = treeVersion;
  }, [treeVersion]);

  // The stored sketch this buffer was opened from, or last saved as.
  const base = useRef(basisOf<FeatureResponse>(null));
  /** What another window made of it (null: ours may be there already), once
   * the user has been told. */
  const replaces = useRef<{ now: FeatureResponse | null } | null>(null);
  // The next sketch is another one, whatever became of this.
  useEffect(() => {
    if (mode !== "off" || useSketchStore.getState().mode !== "off") return;
    replaces.current = null;
    base.current = basisOf<FeatureResponse>(null);
  }, [mode]);
  useEffect(() => {
    if ((base.current.opened?.id ?? null) === featureId) return;
    replaces.current = null;
    base.current = basisOf(
      queryClient
        .getQueryData<FeatureTreeResponse>(["features", partId])
        ?.features.find((feature) => feature.id === featureId),
    );
  }, [featureId, partId, queryClient]);

  /**
   * Is the browser actually holding the draft? `writeSketchDraft` reports it
   * rather than swallowing it, because the middle rung of the exit prompt
   * PROMISES the entities come back — and a promise storage quietly declined to
   * keep (quota, private mode) would be a new ambiguous exit inside the fix for
   * ambiguous exits. When this is false the prompt says so instead.
   */
  const [draftHeld, setDraftHeld] = useState(true);
  /** Write the live buffer to disk while it is not in the part. */
  const keepDraft = useCallback(() => {
    const draft = unsavedBuffer(lastSynced.current);
    // Only the mirror below may tell "saved" from "left".
    if (draft === null) return;
    const { opened, sent, sentAt, known } = base.current;
    setDraftHeld(
      writeSketchDraft(partId, {
        ...draft,
        base: draft.featureId === null ? null : opened,
        sent,
        sentAt,
        ...(known === undefined ? {} : { known }),
      }),
    );
  }, [partId]);

  const persistBuffer = useCallback(
    (exitAfter: boolean) => {
      const state = useSketchStore.getState();
      if (state.plane === null || state.entities.length === 0) {
        if (exitAfter) state.exit();
        return;
      }
      const payload = {
        plane: state.plane,
        entities: state.entities,
        constraints: state.constraints,
        featureId: state.featureId,
        revision: state.revision,
      };
      const isCreate = payload.featureId === null;
      // Idempotent finish: a create for this unbound sketch is already running —
      // don't enqueue a second (the duplicate-"Sketch1" bug). Defer the exit so
      // the finish still lands the moment the in-flight create binds.
      if (isCreate && creatingRef.current) {
        if (exitAfter) pendingExitRef.current = true;
        return;
      }
      if (isCreate) creatingRef.current = true;
      if (exitAfter && replaces.current !== null) {
        // Told, and finishing anyway: this sketch replaces the other change.
        acknowledge(base.current, replaces.current.now);
        replaces.current = null;
      }
      inFlight.current += 1;
      setSyncPending(true);
      const basis = base.current;
      chain.current = chain.current
        .then(async () => {
          // Everything that can throw — including plane resolution — lives inside
          // the try so the `finally` ALWAYS clears `creatingRef`. A throw before
          // the try (the old shape) skipped the finally and wedged the create
          // guard on, hard-locking the user in sketch mode (worse than the soft
          // sync error it replaced).
          try {
            const planeRef = planeRefFromSpec(payload.plane);
            const constraintsIn = (unit: LengthUnit) =>
              unit === "mm"
                ? payload.constraints
                : constraintsReadInMm(
                    payload.constraints,
                    storedConstraints(basis.opened),
                  );
            const body = (version: number, unit: LengthUnit) =>
              sketchFeatureUpdate(
                planeRef,
                payload.entities,
                constraintsIn(unit),
                version,
              );
            const inUnit = (unit: LengthUnit) =>
              body(0, unit).feature as FeatureResponse["feature"];
            // The unit matters to a formula typed here, and to nothing else.
            const anyTyped = constraintsIn("in").some(
              (constraint, index) => constraint !== payload.constraints[index],
            );
            const response = await writeOverFeature(
              partId,
              queryClient,
              basis,
              anyTyped ? inUnit : inUnit("mm"),
              (version, tree, unit) => {
                const id = basis.opened?.id ?? payload.featureId;
                if (id !== null)
                  return updateFeature(partId, id, body(version, unit));
                // The name numbers off the tree it is added to, never an older
                // one: first sketch "Sketch1", next "Sketch2", never a dupe.
                const count = (tree?.features ?? []).filter(
                  (f) => f.feature.type === "sketch",
                ).length;
                return createFeature(
                  partId,
                  sketchFeatureCreate(
                    `Sketch${count + 1}`,
                    planeRef,
                    payload.entities,
                    constraintsIn(unit),
                    version,
                  ),
                );
              },
              treeVersionRef.current,
              () => {
                if (basis !== base.current) return;
                // Stored after all, when the reply to its creation was lost.
                const live = useSketchStore.getState();
                if (
                  basis.opened !== null &&
                  live.mode === "draw" &&
                  live.featureId === null
                )
                  live.bind(basis.opened.id);
                // On disk too, before it is sent: the tab may die waiting.
                keepDraft();
              },
            );
            Object.assign(basis, basisOf(response.feature));
            treeVersionRef.current = response.tree_version;
            startRebuild(
              queryClient,
              partId,
              response.tree_version,
              withSaved(queryClient, partId, response.feature),
            );
            lastSynced.current = Math.max(lastSynced.current, payload.revision);
            failedRevision.current = null;
            setSyncError(null);
            const now = useSketchStore.getState();
            if (now.mode === "draw") {
              if (isCreate && now.featureId === null)
                now.bind(response.feature.id);
              if (exitAfter || pendingExitRef.current) now.exit();
            }
            await queryClient.invalidateQueries({
              queryKey: ["features", partId],
            });
          } catch (error) {
            failedRevision.current = payload.revision;
            if (error instanceof MaybeAddedError) {
              replaces.current = { now: null };
              setSyncError(
                "The last save got no answer, and the part has changed since, so this sketch may be in it already. Save the sketch to add it, or exit if it is there.",
              );
              await queryClient.invalidateQueries({
                queryKey: ["features", partId],
              });
              return;
            }
            if (error instanceof FeatureChangedError) {
              replaces.current = { now: error.now };
              setSyncError(
                `${error.now.name} was changed in another window, so your changes here are not saved. Save the sketch to replace that change with yours, or exit to keep it.`,
              );
              await queryClient.invalidateQueries({
                queryKey: ["features", partId],
              });
              return;
            }
            setSyncError(
              error instanceof Error
                ? error.message
                : "The sketch could not be saved — reload and try again.",
            );
            // A dimension formula documents refuses at write (an unknown
            // name, a cycle, a unit clash: PART-PARAMETERS step 4) never
            // reaches the solver, so it takes the same diagnostic stamp a
            // formula the solver refuses does, in the field's words.
            if (
              error instanceof FeatureWriteError &&
              error.code?.startsWith("expression_") === true
            ) {
              useSketchStore.getState().adoptSolved(null, {
                status: "invalid",
                dof: null,
                conflicting: [],
                redundant: [],
                message: describeInputError(error.message),
              });
            }
          } finally {
            if (isCreate) {
              creatingRef.current = false;
              pendingExitRef.current = false;
            }
            inFlight.current -= 1;
            if (inFlight.current === 0) setSyncPending(false);
          }
        })
        .catch(() => {
          // Belt-and-suspenders: the inner try/catch/finally already handles
          // every expected failure, so this only fires if something truly
          // unexpected throws. Never let a freak error wedge the create guard
          // (which hard-locks sketch mode) or leave the chain permanently
          // rejected for all later saves.
          creatingRef.current = false;
          pendingExitRef.current = false;
        });
    },
    [partId, queryClient, keepDraft],
  );

  /** Strip action: first save persists + closes; bound = finish (flush). */
  const finishSketch = useCallback(() => {
    const state = useSketchStore.getState();
    if (state.featureId !== null && state.revision <= lastSynced.current) {
      state.exit();
      return;
    }
    persistBuffer(true);
  }, [persistBuffer]);

  // ---------------------------------------------------------------------
  // FLOW-A2 — THE THREE ORDINARY EXITS, AND THE DRAFT BEHIND THEM.
  //
  // AUDIT-FLOW-2026-09 A2: Back, the breadcrumb and a reload each destroyed a
  // four-entity, nine-constraint sketch with no prompt and no recovery. There
  // was no navigation guard of any kind in the app.
  //
  // Two halves, and they are not interchangeable. The GUARD (`useBlocker` —
  // the router's own primitive, so in-app pushes and the popstate of the Back
  // button go through one code path, and `enableBeforeUnload` covers the
  // reload the router cannot see) stops the silent exit. The DRAFT
  // (`sketchDraft.ts`) is what lets the guard say something other than a
  // threat: a tab that dies unasked still gets its entities back, so the
  // prompt explains the difference between work that is IN THE PART and work
  // that is only in this browser.
  //
  // Why the unsaved test is `featureId === null || revision > lastSynced` and
  // not "are there entities": a BOUND sketch debounce-saves every edit, so its
  // work is already in the part between keystrokes and prompting on the way
  // out would be a lie. An UNBOUND one has never been written anywhere.
  // ---------------------------------------------------------------------
  /**
   * Read at EVENT time by the blocker, not at registration time — the router
   * registers the blocker once and calls it later, so the flag has to be a ref.
   * The one effect below owns both it and the stored bytes, so a guard that
   * fires and a draft that exists can never disagree about whether there is
   * unsaved work.
   */
  const unsavedSketchRef = useRef(false);
  const [restoredDraft, setRestoredDraft] = useState<{
    entities: number;
    savedAt: number;
  } | null>(null);
  const [leaveSaving, setLeaveSaving] = useState(false);

  /**
   * Which part this page last looked for a draft under. Not a boolean: it has
   * to detect the route swapping parts beneath one mounted page, and it is what
   * lets the mirror below know the restore has already had its look.
   *
   * NOTE it deliberately does NOT gate the restore itself. StrictMode mounts,
   * tears down and re-mounts every effect in dev, and the workspace's own
   * `exit()`-on-unmount cleanup fires in that teardown — so a restore that
   * refused to run twice restored the buffer, watched it be wiped, and then
   * declined to put it back. Measured: the "Draft restored" note appeared over
   * an empty part, which is the worst of both answers.
   */
  const restoreCheckedFor = useRef<string | null>(null);

  /**
   * RESTORE ON RE-ENTRY, AND IT MUST RUN BEFORE THE MIRROR BELOW. A draft only
   * exists while there is work outside the part, so finding one means the last
   * session ended without saving — by Back, by the breadcrumb, or by the tab
   * dying.
   *
   * The ordering is not a style choice and it is stated twice on purpose (here,
   * and as the `restoreCheckedFor` gate the mirror reads). On mount the store
   * is at `mode: "off"`, which the mirror correctly reads as "nothing to keep"
   * — so a mirror that ran first would DELETE the very draft this effect is
   * about to load, every single time. Measured: with the two effects the other
   * way round, all three exits prompted correctly and not one of them ever
   * restored anything.
   *
   * `setState` rather than an action because the store has no verb for this:
   * `beginEdit` re-opens a sketch that is already a FEATURE (it demands an id),
   * and the case that hurts is the buffer that never became one. Writing the
   * fields directly is also the correct history behaviour — a restore is a
   * session STARTING, not an edit, so it must not become an undo step.
   *
   * Every transient field (tool, selection, hint, solve readouts, the undo
   * stacks) is already at its initial value here: reaching the write requires
   * `mode === "off"`, which the store is only ever in via `INITIAL` or
   * `freshSession`. So the payload is all that needs writing.
   */
  useEffect(() => {
    // Swapping parts under one mounted page: whatever is in the store belongs
    // to the part being left, and mirroring it under THIS part's key would file
    // one part's geometry under another part's name.
    const switching =
      restoreCheckedFor.current !== null &&
      restoreCheckedFor.current !== partId;
    if (switching && useSketchStore.getState().mode !== "off") {
      useSketchStore.getState().exit();
    }
    restoreCheckedFor.current = partId;
    setRestoredDraft(null);
    if (useSketchStore.getState().mode !== "off") return;
    const draft = readSketchDraft(partId);
    if (draft === null) return;
    // Saved over what it was drawn on, not over whatever is stored by now.
    base.current = draftBasis(draft);
    replaces.current = null;
    useSketchStore.setState({
      mode: "draw",
      plane: draft.plane,
      entities: draft.entities,
      constraints: draft.constraints,
      featureId: draft.featureId,
      nextIdIndex: draft.nextIdIndex,
      revision: draft.revision,
      userConstrained: draft.userConstrained,
    });
    setRestoredDraft({
      entities: draft.entities.length,
      savedAt: draft.savedAt,
    });
  }, [partId]);

  /**
   * THE MIRROR — the live buffer, kept on disk while it is not in the part.
   * Runs AFTER the restore above; see there for why that is load-bearing.
   */
  useEffect(() => {
    // Never clear a draft the restore has not had its chance to read. The hook
    // order already guarantees this; the gate says so out loud, so a later
    // reshuffle of these effects fails loudly rather than silently eating
    // everybody's in-progress sketches.
    if (restoreCheckedFor.current !== partId) return;
    unsavedSketchRef.current = unsavedBuffer(lastSynced.current) !== null;
    if (!unsavedSketchRef.current) {
      // Nothing to keep: either the buffer is in the part now (saved) or the
      // user threw it away (the strip's discard). Both are deliberate ends to
      // the session, so the draft goes with them.
      //
      // THE UNMOUNT DISCARD CANNOT REACH HERE, which is the whole reason this
      // is an effect and not a store subscription: leaving the workspace fires
      // `exit()` from a cleanup, and an effect of an unmounting component does
      // not run again. A subscription would see that `exit()`, read it as a
      // discard, and delete the draft at exactly the moment it is needed.
      clearSketchDraft(partId);
      setDraftHeld(true);
      return;
    }
    keepDraft();
  }, [
    partId,
    mode,
    revision,
    featureId,
    entityCount,
    constraintCount,
    // Not read directly — it is the render that a completed save produces, and
    // therefore the only reactive signal that `lastSynced` has moved.
    syncPending,
    keepDraft,
  ]);

  /** Stable by construction — the router registers the blocker exactly once. */
  const shouldBlockLeave = useCallback(() => unsavedSketchRef.current, []);
  const leaveGuard = useBlocker({
    shouldBlockFn: shouldBlockLeave,
    enableBeforeUnload: shouldBlockLeave,
    withResolver: true,
  });

  /**
   * Where the blocked navigation was heading, in the user's words. The Back
   * button is the exit people press without knowing where it goes, so the
   * prompt says — an unnamed destination is half of what makes an exit
   * ambiguous.
   */
  const leaveDestination = useMemo(() => {
    const path = leaveGuard.next?.pathname ?? "";
    if (path === "/") return "Parts";
    if (path.startsWith("/assemblies")) return "Assemblies";
    if (path.startsWith("/drawings")) return "Drawings";
    if (path.startsWith("/settings")) return "Settings";
    if (path.startsWith("/parts/")) return "another part";
    return "the page you asked for";
  }, [leaveGuard.next]);

  /**
   * The top rung: put the work in the part, then go. The save is the existing
   * exit-after-persist chain, so this cannot drift from what the strip's Save
   * does; the completion is watched below rather than awaited, because
   * `persistBuffer` owns its own serialized chain.
   */
  const saveAndLeave = useCallback(() => {
    setSyncError(null);
    setLeaveSaving(true);
    persistBuffer(true);
  }, [persistBuffer]);

  useEffect(() => {
    if (!leaveSaving) return;
    if (syncError !== null) {
      // No dead end: the prompt stays up wearing the reason, and the other two
      // rungs still work — the draft has the entities either way.
      setLeaveSaving(false);
      return;
    }
    if (mode === "off" && leaveGuard.status === "blocked") {
      setLeaveSaving(false);
      leaveGuard.proceed();
    }
  }, [leaveSaving, mode, syncError, leaveGuard]);

  // The live loop: debounce-save every edit once constraints exist or the
  // sketch is bound. Plain entity drawing before the first save stays local
  // (the explicit SAVE action owns that moment), unless a projected curve in it
  // still needs the solve that fits it to its edge.
  const projectedCurve = useSketchStore((state) =>
    state.entities.some((e) => e.kind === "spline" && isProjected(e)),
  );
  useEffect(() => {
    if (mode !== "draw") return;
    if (revision === 0 || revision <= lastSynced.current) return;
    if (revision === failedRevision.current) return; // next edit retries
    // One at a time: this runs again when the save under way is answered. The
    // same edit queued behind it could outlive a refusal and withdraw it.
    if (inFlight.current > 0) return;
    if (featureId === null && !userConstrained && !projectedCurve) return;
    const timer = window.setTimeout(
      () => persistBuffer(false),
      SYNC_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [
    mode,
    revision,
    featureId,
    userConstrained,
    projectedCurve,
    syncPending,
    persistBuffer,
  ]);

  // Feed the solve back in: adopt solved positions + diagnosis for the
  // bound feature (only when the buffer is clean — indices and positions
  // must refer to what was actually solved).
  useEffect(() => {
    if (mode !== "draw" || featureId === null || evaluation.data === undefined)
      return;
    const store = useSketchStore.getState();
    const clean =
      store.revision <= lastSynced.current && inFlight.current === 0;
    if (!clean) return;
    const result = evaluation.data.features.find(
      (f) => f.feature_id === featureId,
    );
    if (result === undefined) return;
    if (result.status === "ok" && result.data?.kind === "solved_sketch") {
      const info: SolveInfo = {
        status: result.data.status,
        dof: result.data.dof ?? null,
        conflicting: result.data.conflicting_constraints ?? [],
        redundant: result.data.redundant_constraints ?? [],
      };
      // The per-dimension readouts line each glyph up with its authored
      // constraint (a driving dim's evaluated value / a driven dim's measured).
      // BOTH lists, always: the solver reports linear and angular separately so
      // no consumer can read a degree out of `value_mm`, and passing only the
      // linear half is QA-R2 — an expression-driven angle whose glyph kept the
      // placeholder 30 while the model moved to 45.
      store.adoptSolved(
        result.data.entities,
        info,
        result.data.dimensions ?? [],
        result.data.angles ?? [],
        // Which projected entities followed their edge, and which went sick.
        result.data.projections ?? [],
      );
      // And which offsets followed their chain (SKETCH-OFFSET-CHAIN).
      useOffsetStatusStore.getState().setStatuses(result.data.offsets ?? []);
      return;
    }
    if (result.status === "error" && result.error != null) {
      // A bad expression / cycle / unknown-or-driven ref / div-by-zero comes
      // back as `sketch_invalid` — surface the server's message in the
      // diagnostic stamp (never swallow it), keeping the last-good geometry.
      // A formula over the part's parameters that no longer resolves (a name
      // gone, a value out of range) is the sketch's `input_error`
      // (SKETCH-STAMP-UNRESOLVED) and takes the same stamp, in the field's
      // words.
      if (
        result.error.code === "sketch_invalid" ||
        INPUT_ERROR_CODES.has(result.error.code)
      ) {
        store.adoptSolved(null, {
          status: "invalid",
          dof: null,
          conflicting: [],
          redundant: [],
          message:
            result.error.code === "sketch_invalid"
              ? result.error.message
              : describeInputError(result.error.message),
        });
        return;
      }
      if (result.error.code === "sketch_conflicting") {
        // BACKLOG #6: read the offending ids from the TYPED diagnosis, not by
        // regex-parsing the human message (brittle, now removed).
        const diag = result.error.sketch_diagnosis;
        store.adoptSolved(null, {
          status: "conflicting",
          dof: null,
          conflicting: diag?.conflicting_constraints ?? [],
          redundant: diag?.redundant_constraints ?? [],
        });
        return;
      }
      if (result.error.code === "sketch_diverged") {
        store.adoptSolved(null, {
          status: "diverged",
          dof: null,
          conflicting: [],
          redundant: [],
        });
      }
    }
  }, [mode, featureId, evaluation.data]);
  return {
    syncPending,
    syncError,
    setSyncError,
    lastSynced,
    failedRevision,
    finishSketch,
    draftHeld,
    restoredDraft,
    setRestoredDraft,
    leaveSaving,
    leaveGuard,
    leaveDestination,
    saveAndLeave,
  };
}

export type SketchPersistence = ReturnType<typeof useSketchPersistence>;
