/**
 * WHAT THE WORKSPACE KNOWS ABOUT THE BODY ON SCREEN — one derivation, read by
 * every cell that makes a claim about it.
 *
 * The defect this module exists to make impossible (AUDIT-ENGINEERING J2,
 * 2026-07-30): on a part with one broken feature the same screen said three
 * different things at the same moment —
 *
 *   Solve  "Failed"      from `features.some(f => f.status === "error")`  (true)
 *   Status "Up to date"  from whether a request was in flight              (unentitled)
 *   Export "Ready"       from `hasBody ? undefined : "No body"`            (unentitled)
 *
 * ...and the third one is not a wrong label, it is a wrong FILE: a failed
 * feature is skipped and the rest still builds (RESEARCH §39), so there is a
 * `mesh_glb_id` and "Ready" hands the user a STEP of a body that is missing the
 * failed feature and every feature that waits for it (`skipped`).
 *
 * The cure is not three better local expressions — three local expressions are
 * how they drifted. It is ONE fact object, derived here from the wire, that the
 * Solve cell, the Status cell, the Export strip, the tree's SKIP rows and the
 * viewport notice all read. That is the DRY rule applied to state: fix the
 * derivation, never the instance.
 *
 * Every input is a value the server actually sent. Nothing here is inferred
 * from TanStack Query's in-flight flags except the three transient states that
 * genuinely ARE request states (solving / regenerating / mesh unavailable), and
 * those are kept in their own axis (`activity`) so they can never again stand in
 * for a claim about the model.
 */
import type {
  EvaluateTreeResult,
  FeatureTreeResponse,
  PartEvalScope,
  PartEvalState,
  PartLastEvalStatus,
  PartResponse,
} from "../api/parts";
import { barSlotIndex } from "./rollback";

/** A feature named as a cause, a boundary, or a casualty. */
export interface BuildFeatureRef {
  readonly id: string;
  /** The user's own name for it ("Hole 1") — never a UUID on a surface. */
  readonly name: string;
  /** 1-based build order: the ordinal the tree row and timeline chip show. */
  readonly ordinal: number;
}

/** A feature that was not built because one it depends on failed. */
export interface WaitingFeature extends BuildFeatureRef {
  /** The feature that FAILED, however long the chain; null if not reported. */
  readonly waitsFor: BuildFeatureRef | null;
}

/**
 * What the displayed body covers, relative to the tree it came from.
 *
 * `"partial"` is the finding: a body that exists but lacks features — either one
 * failed (unintended) or the travel stop is set (intended). That is not the
 * part, and no surface may present it as one.
 */
export type BodyScope = "none" | "whole" | "partial";

/** The only three things request state is entitled to say, plus rest. */
export type BuildActivity = "idle" | "solving" | "regenerating" | "mesh-error";

/** The Solve cell's verdict over the evaluation as a whole. */
export type SolveVerdict = "unknown" | "solving" | "solved" | "failed";

export interface PartBuild {
  /** Transient request state — never a claim about the model. */
  readonly activity: BuildActivity;
  /** `EvaluateTreeResult.tree_version`: the version the body was BUILT FROM. */
  readonly builtFromTreeVersion: number | null;
  /** The newest tree version any authority has reported (the denominator). */
  readonly currentTreeVersion: number | null;
  /** Raw provenance fact: built-from differs from current. */
  readonly stale: boolean;
  /**
   * Staleness worth REPORTING: stale and nothing is in flight to resolve it.
   * While a rebuild is running the honest word is "Solving…", not "Unverified".
   */
  readonly unverified: boolean;
  /** Any evaluated feature returned an error (the Solve cell's own test). */
  readonly failed: boolean;
  /** The FIRST failure in build order: the one to fix first. */
  readonly failure: BuildFeatureRef | null;
  /** Every feature that failed, in build order. */
  readonly failures: readonly BuildFeatureRef[];
  /** Features not built because they depend on one that failed. */
  readonly waiting: readonly WaitingFeature[];
  /** Features held below the travel stop — never evaluated, deliberately. */
  readonly rolledBack: readonly BuildFeatureRef[];
  /** `last_good_feature_id` resolved to a row: the last feature that built.
   * Earlier ones may have failed, so it never says where a broken body stops. */
  readonly lastGood: BuildFeatureRef | null;
  /** The evaluation produced a body (mesh and/or mass properties). */
  readonly hasBody: boolean;
  readonly scope: BodyScope;
  readonly solve: SolveVerdict;
}

export interface PartBuildInput {
  /** The feature tree; `undefined` while it loads. */
  tree: FeatureTreeResponse | undefined;
  /** The evaluate result the screen is currently showing. */
  evaluation: EvaluateTreeResult | undefined;
  /** The part row — `tree_version` is the staleness denominator. */
  part: PartResponse | undefined;
  /** An evaluate is in flight (TanStack `isFetching`). */
  evaluating: boolean;
  /** The tree itself is refetching — an answer is coming, so don't cry stale. */
  treeFetching: boolean;
  /**
   * A tree write the client ISSUED and has not yet resolved (QA-R4).
   *
   * The first thing a user does after typing a new dimension is read the mass
   * off the panel, and from the instant the app sends the write it KNOWS the
   * body on screen is superseded — it is holding the mutation. Nothing in the
   * two caches below knows that yet, so without this input the whole window
   * between the click and the refetch reads as a settled, current body.
   */
  writing: boolean;
  /**
   * The newest `tree_version` a WRITE RESPONSE reported, or null.
   *
   * The server's answer to a feature write carries the version it produced
   * (`FeatureMutationResponse.tree_version`), which is the earliest moment the
   * new denominator exists anywhere in the client — earlier than the tree
   * refetch that will eventually carry it, and much earlier than the part row.
   */
  writtenTreeVersion: number | null;
  /** A `mesh_not_found` re-evaluate is in flight (§7.8 LRU eviction). */
  regenerating: boolean;
  /** That retry already ran and the mesh is still unservable. */
  regenFailed: boolean;
  /** The body's GLB is still downloading. */
  meshPending: boolean;
}

/**
 * THE staleness comparison, once, on this side of the wire.
 *
 * The rule and its wording come from `loft_wire.parts.is_stale_for_tree`,
 * which `derive_part_eval_state` folds through server-side; this is that same
 * comparison applied to the two numbers the API hands the browser
 * (`EvaluateTreeResult.tree_version` against `PartResponse.tree_version`), so a
 * body readout and the register's four-state verdict cannot disagree about what
 * "stale" means.
 *
 * INEQUALITY, not `<`: undo/redo also bumps `tree_version`, so a result stamped
 * with a version the part never reached is exactly as unusable as an old one.
 */
export function isStaleForTree({
  builtFromTreeVersion,
  treeVersion,
}: {
  builtFromTreeVersion: number;
  treeVersion: number;
}): boolean {
  return builtFromTreeVersion !== treeVersion;
}

/**
 * The tree version to compare AGAINST: the newest any authority has reported.
 *
 * THREE sources carry it — the part row (`PartResponse.tree_version`, refetched
 * on focus, so it is the one that can LEARN about a concurrent edit), the
 * feature tree (refetched after every local mutation, so it is the one that is
 * fresh while you model), and the WRITE RESPONSE the workspace just received
 * (`writtenTreeVersion`, which precedes both of those by the length of a
 * refetch). Monotonic in the same transaction as every tree write
 * (feature-tree.md §1.2), so "newest" is well defined and taking the max cannot
 * invent staleness out of one source merely lagging the other.
 *
 * The third source is the QA-R4 fix. Both caches are refreshed AFTER a write
 * lands, so for the length of that refresh both of them still hold the
 * PRE-write version — the denominator equalled the numerator, `stale` was
 * false, and every readout in the app said "up to date" about a body the server
 * had already superseded (measured at ~600-840 ms; QA-REVIEW 2026-08-27).
 * Provenance has to come from the freshest authority that has spoken, and after
 * a write that is the write's own reply.
 */
function newestTreeVersion(
  part: PartResponse | undefined,
  tree: FeatureTreeResponse | undefined,
  writtenTreeVersion: number | null,
): number | null {
  const known = [
    part?.tree_version,
    tree?.tree_version,
    writtenTreeVersion,
  ].filter((v): v is number => typeof v === "number");
  return known.length === 0 ? null : Math.max(...known);
}

/** Fold the wire + the three real request states into one set of facts. */
export function derivePartBuild({
  tree,
  evaluation,
  part,
  evaluating,
  treeFetching,
  regenerating,
  regenFailed,
  meshPending,
  writing,
  writtenTreeVersion,
}: PartBuildInput): PartBuild {
  const features = tree?.features ?? [];
  const resultById = new Map(
    (evaluation?.features ?? []).map((f) => [f.feature_id, f]),
  );
  const barSlot = barSlotIndex(features, tree?.rollback_feature_id ?? null);

  const ref = (index: number): BuildFeatureRef => {
    const feature = features[index];
    return {
      id: feature?.id ?? "",
      name: feature?.name ?? "",
      ordinal: index + 1,
    };
  };

  const failures: BuildFeatureRef[] = [];
  const waiting: WaitingFeature[] = [];
  const rolledBack: BuildFeatureRef[] = [];
  features.forEach((feature, index) => {
    if (index > barSlot) {
      rolledBack.push(ref(index));
      return;
    }
    const result = resultById.get(feature.id);
    if (result?.status === "error") failures.push(ref(index));
    // `skipped`: a feature it depends on failed. A `suppressed` feature is NOT
    // here — the user held that one out on purpose and the row says so.
    if (result?.status === "skipped") {
      const cause = features.findIndex(
        (f) => f.id === result.error?.upstream_feature_id,
      );
      waiting.push({
        ...ref(index),
        waitsFor: cause === -1 ? null : ref(cause),
      });
    }
  });
  const failure = failures[0] ?? null;

  const lastGoodId = evaluation?.last_good_feature_id ?? null;
  const lastGoodIndex =
    lastGoodId === null ? -1 : features.findIndex((f) => f.id === lastGoodId);
  const lastGood = lastGoodIndex === -1 ? null : ref(lastGoodIndex);

  const builtFromTreeVersion = evaluation?.tree_version ?? null;
  const currentTreeVersion = newestTreeVersion(part, tree, writtenTreeVersion);
  const stale =
    builtFromTreeVersion !== null &&
    currentTreeVersion !== null &&
    isStaleForTree({ builtFromTreeVersion, treeVersion: currentTreeVersion });

  // A REBUILD IS UNDER WAY — the one condition that entitles a surface to say a
  // transient word instead of a claim about the model. Three ways in, and the
  // first two are the QA-R4 window, before and after the server replies:
  //
  //  - `writing`   the app is holding a write it knows supersedes this body;
  //  - stale + the tree refetching — the answer is on its way (this was already
  //    the reason `unverified` carried a `!treeFetching` term; expressing it
  //    here instead means the STATUS cell stops falling through to "Up to date"
  //    in exactly that window, which is the same lie one branch further down);
  //  - `evaluating` the evaluate itself is in flight.
  const rebuilding = writing || evaluating || (stale && treeFetching);
  const activity: BuildActivity = regenFailed
    ? "mesh-error"
    : regenerating || meshPending
      ? "regenerating"
      : rebuilding
        ? "solving"
        : "idle";

  const failed = (evaluation?.features ?? []).some((f) => f.status === "error");
  const hasBody =
    (evaluation?.mesh_glb_id ?? null) !== null ||
    (evaluation?.properties ?? null) !== null;
  const scope: BodyScope = !hasBody
    ? "none"
    : failed || rolledBack.length > 0
      ? "partial"
      : "whole";
  // SOLVE READS THE SAME ACTIVITY ITS NEIGHBOUR DOES (QA-R4, second half).
  // It used to test `evaluating` alone, so the two cells of the title block
  // disagreed by construction: measured at t+2288 ms after a feature edit,
  // STATUS said "Regenerating…" while SOLVE still said "Solved" — one cell
  // reporting a rebuild the other denied. `mesh-error` is deliberately NOT
  // included: there the evaluation DID return a verdict and only the mesh is
  // unservable, which STATUS already says in its own words.
  const solve: SolveVerdict =
    activity === "solving" || activity === "regenerating"
      ? "solving"
      : evaluation === undefined
        ? "unknown"
        : failed
          ? "failed"
          : "solved";

  return {
    activity,
    builtFromTreeVersion,
    currentTreeVersion,
    stale,
    // Unchanged in meaning: staleness nothing is working on. The `treeFetching`
    // term that used to live here is now inside `rebuilding` above, where it
    // also stops the STATUS cell falling through to "Up to date".
    unverified: stale && activity === "idle",
    failed,
    failure,
    failures,
    waiting,
    rolledBack,
    lastGood,
    hasBody,
    scope,
    solve,
  };
}

/** The SOLVE cell of the feature-tree title block (unchanged vocabulary). */
export function solveSummary(build: PartBuild): string {
  switch (build.solve) {
    case "solving":
      return "Solving…";
    case "unknown":
      return "—";
    case "failed":
      return "Failed";
    case "solved":
      return "Solved";
  }
}

/** The one word the STATUS cell spends, plus the sentence underneath it. */
export type BodyStatus =
  | "up-to-date"
  | "partial"
  | "rolled-back"
  | "unverified"
  | "evaluating"
  | "regenerating"
  | "error";

export interface BodyStatusReadout {
  readonly status: BodyStatus;
  /** Tracked-caps cell value. */
  readonly label: string;
  /** What it means, in the user's terms — null when there is nothing to add. */
  readonly detail: string | null;
  /** An established exception (flag) vs. one that is merely not established. */
  readonly tone: "quiet" | "flag" | "indeterminate";
}

/**
 * STATUS, derived from PROVENANCE — never from `isFetching`.
 *
 * Precedence is deliberate: the three transient states first (a request in
 * flight is the most useful thing to say while it is happening), then the
 * claims about the model, most specific first. "Up to date" is the LAST branch
 * and now means what it says: this body was built from the tree as it stands,
 * with nothing excluded.
 *
 * THE INVARIANT (QA-R4, asserted in `partBuild.test.ts`): `stale` implies the
 * status is never `up-to-date`. Reaching the final branch requires `activity`
 * to be idle, and a stale build with an idle activity is `unverified` by
 * definition — so the two ways a stale body used to reach the all-clear (the
 * denominator not yet knowing about the write, and the `!treeFetching` term
 * cancelling the "Unverified" branch without cancelling this one) are both
 * closed structurally rather than by a fourth condition here.
 *
 * `detail` is a title-block REGISTER LINE, not prose: one tabular clause naming
 * the cause and the state the body reflects. The full sentence belongs to the
 * viewport notice, which has the room for it — a panel that spends four lines on
 * a paragraph pushes the EXPORT strip below the fold at 1366x768, and the gated
 * export is the most important thing on this panel when a feature has failed.
 */
export function bodyStatusReadout(build: PartBuild): BodyStatusReadout {
  if (build.activity === "mesh-error") {
    return {
      status: "error",
      label: "Error",
      detail: "Mesh unavailable · re-evaluate",
      tone: "flag",
    };
  }
  if (build.activity === "regenerating") {
    return {
      status: "regenerating",
      label: "Regenerating…",
      detail: null,
      tone: "quiet",
    };
  }
  if (build.activity === "solving") {
    return {
      status: "evaluating",
      label: "Solving…",
      detail: null,
      tone: "quiet",
    };
  }
  if (build.failed) {
    return {
      status: "partial",
      label: "Partial",
      detail: `${build.failure?.name ?? "A feature"} failed · ${leftOutCount(
        missingFromFile(build),
      )}`,
      tone: "flag",
    };
  }
  if (build.unverified) {
    return {
      status: "unverified",
      label: "Unverified",
      detail: "Tree moved since this build · re-evaluate",
      tone: "indeterminate",
    };
  }
  if (build.rolledBack.length > 0) {
    return {
      status: "rolled-back",
      label: "Rolled back",
      detail: `Travel stop at ${
        build.lastGood?.name ?? "the start of the build"
      } · ${excludedCount(build.rolledBack.length)}`,
      tone: "quiet",
    };
  }
  return {
    status: "up-to-date",
    label: "Up to date",
    detail: null,
    tone: "quiet",
  };
}

/** "4 features left out": the failed ones, and those that wait for them. */
function leftOutCount(count: number): string {
  return `${count} feature${count === 1 ? "" : "s"} left out`;
}

/**
 * What the body on screen, and any file of it, is missing: one name where one
 * is enough, else the count and why. The viewport notice and the export strip
 * both say this, so they cannot disagree (J2).
 */
function leftOut(build: PartBuild): string {
  const missing = missingFromFile(build);
  const first = build.failure?.name ?? null;
  if (missing === 1) {
    return first === null
      ? "1 feature, which failed"
      : `${first}, which failed`;
  }
  const others = build.failures.length - 1;
  const failed =
    first === null
      ? "one or more failed"
      : others > 0
        ? `${first} and ${others} more failed`
        : `${first} failed`;
  const waits = build.waiting.length;
  const parts = [
    failed,
    ...(waits > 0
      ? [
          `${waits} ${waits === 1 ? "waits" : "wait"} for ${
            others > 0 ? "those" : "it"
          }`,
        ]
      : []),
    ...(build.rolledBack.length > 0
      ? [`${build.rolledBack.length} past the travel stop`]
      : []),
  ];
  return `${missing} features (${parts.join(", ")})`;
}

/** The register form of the same count: "1 feature excluded". */
function excludedCount(count: number): string {
  return `${count} feature${count === 1 ? "" : "s"} excluded`;
}

/**
 * What follows "Breather boss failed." in the notice pinned above the browser:
 * what else failed, what waits for it, and what that leaves out of the part.
 */
export function failureSentence(build: PartBuild): string {
  const others = build.failures.length - 1;
  const [first] = build.waiting;
  const waits =
    first === undefined
      ? ""
      : `${
          build.waiting.length === 1
            ? `${first.name} waits`
            : `${build.waiting.length} features wait`
        } for ${others > 0 ? "them" : "it"}. `;
  const more =
    others > 0
      ? `So did ${others === 1 ? build.failures[1]?.name : `${others} more`}. `
      : "";
  const without = others > 0 || build.waiting.length > 0 ? "them" : "it";
  return `${more}${waits}${
    build.hasBody
      ? `The part is shown and exported without ${without}.`
      : "There is no body to show or export."
  }`;
}

/**
 * EXPORT — the cell where a wrong label becomes a wrong file.
 *
 * TWO AXES, and keeping them apart is the whole design. `state` names the
 * CAUSE; `partial` says whether the artifact lacks features of the tree. A cause
 * is not a permission — that conflation is what EXPORT-3 was.
 *
 * The gate refuses only when it cannot vouch for a file:
 *
 *  - **no body** — nothing was ever built, so there is nothing to write. The
 *    server says the same thing (a 422 `tree_export_failed`), measured.
 *  - **stale provenance** — the server exports the CURRENT tree, and we do not
 *    know what that is. Worse than blocking, we could not honestly NAME what
 *    is missing, and a wrong claim about that is the defect this module exists
 *    to prevent. Wait for the rebuild rather than guess.
 *
 * Everything else exports, because a prefix that BUILT is a real body and a
 * user is entitled to it. Two events produce one:
 *
 *  - **the travel stop** is deliberate, with a control on screen holding it;
 *  - **a feature error** is an accident — the user did not ask for a truncated
 *    body and has no reason to suspect the file is one.
 *
 * They differ in TONE and in WORDING, never in permission. EXPORT-3 (audit R-6,
 * flagged live across two passes) is what the old asymmetry cost: after `Hole1`
 * failed, all four formats went inert over a part that had built cleanly
 * through `Revolve1` — "what I would send a machinist for a first look," in the
 * auditor's words — while the gateway would have served that exact body. The
 * client was the only thing saying no. Measured on the real stack 2026-08-28:
 * the STEP exported from the broken tree is BYTE-IDENTICAL (sha256 7231e86e…,
 * 15383 B) to exporting the healthy prefix on its own.
 *
 * Refusing was never the honest option; it was the SILENT one. The J2 concern
 * that earned the refusal — "a wrong label is a wrong FILE" — is answered by
 * telling the truth in three places at once, not by withholding the file:
 * the status cell spends the word (`Partial`), the notice names the failure and
 * counts what is missing, and `markFilenamePartial` stamps the
 * DOWNLOAD, because a file outlives the screen that explained it.
 */
export interface ExportGate {
  /** Why the file is what it is. NOT a permission — read `blockedReason`. */
  readonly state:
    "ready" | "no-body" | "feature-error" | "unverified" | "partial";
  /** Set = the row is inert; this is the cell's text and the cells' reason. */
  readonly blockedReason?: string;
  /** Allowed, but the artifact lacks features: the filename is marked. */
  readonly partial: boolean;
  /** The sentence rendered under the row (blocked or partial). */
  readonly notice: string | null;
  /**
   * The same truth in a clause, for a surface with no room for the sentence.
   *
   * The command band is the export surface that survives a collapsed Inspector
   * (EXPORT-1), so it cannot be the one that stays quiet about a truncated
   * file — it rides each cell's caption and accessible name instead.
   */
  readonly qualifier: string | null;
}

/** Everything kept out of the file: what failed, what waits, what is held back. */
function missingFromFile(build: PartBuild): number {
  // No tree yet means no rows to count, and still at least one failure.
  const failed = Math.max(1, build.failures.length);
  return failed + build.waiting.length + build.rolledBack.length;
}

export function exportGate(build: PartBuild): ExportGate {
  // ── REFUSED ───────────────────────────────────────────────────────────────
  // Provenance first: a body we cannot place in the tree cannot be described,
  // and every allowed state below makes a claim about WHAT the file lacks.
  if (build.unverified) {
    return {
      state: "unverified",
      blockedReason: "Unverified",
      partial: false,
      notice:
        "The tree changed after this body was built. Re-evaluate before " +
        "exporting so the file matches the part.",
      qualifier: null,
    };
  }
  if (!build.hasBody) {
    // THE NEGATIVE CONTROL (EXPORT-3): exporting a prefix needs a prefix that
    // BUILT. Naming the cause beats naming the symptom — "Fillet1 failed" tells
    // the user where to go; "No body" makes them hunt for it.
    //
    // "No body" is also MISLEADING of a part whose body has been rolled away by
    // the travel stop: the modeller has a body, they have parked the stop in
    // front of it, and the fix is a control on screen (UI-REVIEW 2026-07-30 P3).
    const byTravelStop = !build.failed && build.rolledBack.length > 0;
    const failureName = build.failure?.name ?? null;
    return {
      state: "no-body",
      blockedReason: build.failed
        ? failureName === null
          ? "Feature error"
          : `${failureName} failed`
        : byTravelStop
          ? "Rolled back"
          : "No body",
      partial: false,
      notice: build.failed
        ? `${
            failureName ?? "A feature"
          } failed and nothing else made a body, so there is nothing to export. Fix ${
            failureName ?? "it"
          } to get a file.`
        : byTravelStop
          ? "The travel stop is before the first feature that makes a body. " +
            "Move it forward to export."
          : null,
      qualifier: null,
    };
  }

  // ── ALLOWED, AND NOT THE WHOLE PART ────────────────────────────────────────────────
  // A failure outranks the travel stop in the WORDING because it is the thing
  // the user did not choose; both write the same marked file.
  if (build.failed) {
    return {
      state: "feature-error",
      partial: true,
      notice: `The file leaves out ${leftOut(build)}. Its name will say partial.`,
      qualifier: `${leftOutCount(missingFromFile(build))}, marked partial`,
    };
  }
  if (build.rolledBack.length > 0) {
    return {
      state: "partial",
      partial: true,
      notice: `${excludedCount(
        build.rolledBack.length,
      )} by the travel stop. The file will be the rolled-back body, and its name will say partial.`,
      qualifier: "marks the file partial",
    };
  }
  return { state: "ready", partial: false, notice: null, qualifier: null };
}

/**
 * THE DRAWER-LEVEL TWIN of `bodyStatusReadout` — what a REGISTER ROW is
 * entitled to say about a part it has not opened.
 *
 * The open part derives its verdict from a tree it holds (`derivePartBuild`
 * above). A register row has no tree: all it has is the two fields the server
 * folded for it, and they answer DIFFERENT questions —
 *
 *   `eval_state` — did what ran build?     (`never`/`ok`/`failed`/`stale`)
 *   `eval_scope` — how much of it ran?     (`whole`/`rolled_back`/null)
 *
 * Reading the first without the second is the defect this exists to close
 * (AUDIT-ENGINEERING J3): a part rolled back to feature 2 of 9 evaluates two
 * features, succeeds, records `ok` — and the register said **"Clean"** about
 * seven features nobody looked at. A verdict on a prefix presented as a verdict
 * on the part.
 *
 * The asymmetry is deliberate and is why scope is not a fifth state: a `failed`
 * prefix is a REAL failure (something in the part is broken, wherever the stop
 * is), while an `ok` prefix says nothing about the features beyond the stop. So
 * `failed` keeps its word and gains a clause; `ok` loses its word.
 *
 * Two traps, both encoded below:
 *  - **null is not `whole`.** It means "no live verdict to qualify" or "a row
 *    written before scope tracking". Such a row must render EXACTLY as it did
 *    before this derivation existed — hedging on an unknown is inventing one.
 *  - **`whole` must not be hedged.** A stop parked on the LAST feature excludes
 *    nothing and comes back `whole`; qualifying a part that genuinely did build
 *    is the mirror-image dishonesty.
 */
export type RegisterHealthTone = "quiet" | "flag" | "indeterminate";

export interface RegisterHealthInput {
  /** `PartResponse.eval_state`; absent on kinds with no feature tree. */
  readonly state: PartEvalState | undefined;
  /** `PartResponse.eval_scope` — the second axis. Null ≠ `whole`. */
  readonly scope: PartEvalScope;
  /** `PartResponse.last_eval_status` — the raw record STALE spends. */
  readonly lastStatus: PartLastEvalStatus | undefined;
  /**
   * Pre-formatted age clause for the tooltip (", 20 min ago" / " on 2026-07-30"),
   * empty when the record carries no usable timestamp. Formatting a date is the
   * register's job; deciding what may be CLAIMED is this module's.
   */
  readonly age: string;
}

export interface RegisterHealthReadout {
  /** The `eval_state` axis, unchanged — the `data-health` QA hook. */
  readonly state: PartEvalState;
  /** The scope axis, unchanged — its own `data-health-scope` hook. */
  readonly scope: PartEvalScope;
  /** The cell's word. */
  readonly label: string;
  /** The sentence behind it — the full claim, with its qualification. */
  readonly title: string;
  readonly tone: RegisterHealthTone;
  /** Appended for screen readers where the label alone under-states it. */
  readonly srSuffix: string | null;
}

export function registerHealthReadout({
  state,
  scope,
  lastStatus,
  age,
}: RegisterHealthInput): RegisterHealthReadout {
  const resolved: PartEvalState = state ?? "never";
  if (resolved === "never") {
    return {
      state: resolved,
      scope: null,
      label: "Not evaluated",
      title:
        "This part has not been evaluated, so nothing is known about whether it rebuilds.",
      tone: "quiet",
      srSuffix: null,
    };
  }

  if (resolved === "ok") {
    // The prefix case: what ran was clean, and what ran was not the part. The
    // dashed phantom stamp is already this product's one vocabulary for "not
    // established" (see `Stamp`), and that is exactly the state of the features
    // past the travel stop — untried, not broken.
    if (scope === "rolled_back") {
      return {
        state: resolved,
        scope: "rolled_back",
        label: "Clean to stop",
        title:
          `Only the features before the travel stop were rebuilt, and none of them errored${age}. ` +
          "The rest of the tree was never attempted, so it is not known whether the whole part builds.",
        tone: "indeterminate",
        srSuffix:
          " — the travel stop held features out, so the rest of the part is untried",
      };
    }
    return {
      state: resolved,
      // Normalised: an absent field and an explicit null are the SAME
      // unqualified row, and neither is `whole`.
      scope: scope ?? null,
      title: `No feature errored when this part was last rebuilt${age}. That is not a claim that it has a body.`,
      label: "Clean",
      tone: "quiet",
      srSuffix: null,
    };
  }

  if (resolved === "failed") {
    return {
      state: resolved,
      scope: scope ?? null,
      label: "Broken",
      title:
        scope === "rolled_back"
          ? `A feature before the travel stop errored when this part was last rebuilt${age}. Open it to see which — features past the stop were never attempted.`
          : `A feature errored when this part was last rebuilt${age}. Open it to see which.`,
      tone: "flag",
      srSuffix: null,
    };
  }

  const wasBroken = lastStatus === "failed";
  return {
    state: "stale",
    // `stale` HAS no live verdict, so there is nothing for a scope to qualify;
    // the server sends null here and the cell must not imply otherwise.
    scope: null,
    label: wasBroken ? "Was broken" : "Was clean",
    title: `The tree changed after the last rebuild${age}, so this part's health is unknown — it ${
      wasBroken ? "had a feature error" : "was clean"
    } then.`,
    tone: "indeterminate",
    srSuffix: " — the tree changed since, so its current health is unknown",
  };
}

/**
 * Why a feature's row says WAIT, naming the feature that failed.
 *
 * A bare badge (N3) made an unbuilt fillet look like a fillet bug. The row
 * carries the cause: the id in `data-blocked-by` for QA, the NAME under the row
 * and in the badge's accessible name.
 */
export function waitingReason(waiting: WaitingFeature): string {
  return waiting.waitsFor === null
    ? "Waiting for a feature that failed"
    : `Waiting for ${waiting.waitsFor.name}`;
}

/** The note under a failed feature that others wait for: how many, and that
 * nothing else was held up. */
export function dependentsNote(
  build: PartBuild,
  failedId: string,
): string | null {
  const count = build.waiting.filter((w) => w.waitsFor?.id === failedId).length;
  if (count === 0) return null;
  return `${
    count === 1 ? "1 feature waits" : `${count} features wait`
  } for this one. Features that do not need it were built.`;
}
