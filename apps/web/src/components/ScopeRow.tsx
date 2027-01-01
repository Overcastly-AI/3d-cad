/**
 * The scope row — the one line in the pattern / mirror editor that says WHAT the
 * feature acts on: `This body` or the feature the tree named (`Hole1`).
 *
 * It is deliberately a two-state ruled toggle (three for a stored feature that
 * still copies a cut, docs/RESEARCH.md §42) in the existing SegmentedControl
 * idiom rather than a new chip-list widget: this editor authors exactly one
 * subject, and a control that can hold a set implies a set is expected. The
 * second segment carries the feature's OWN NAME, so the control reads as a
 * sentence with the note beneath it — "REPEATS · THIS BODY | HOLE1", then
 * "Repeats Hole1's cut at every placement" — instead of a caption plus an
 * abstract enum.
 *
 * Shared by both editors on its SECOND real use (the DRY rule), because a
 * pattern and a mirror ask the user the identical question and must not ask it
 * two different ways (docs/design/pattern-scope.md §2).
 */
import { Checkbox, SegmentedControl, type SegmentOption } from "@loft/design";
import { useMemo } from "react";

import { usePublishedScope } from "../features/commandActions";
import {
  type ScopeFeature,
  type ScopeMode,
  type ScopeVerb,
  scopeNote,
  scopeRefusal,
  scopeSubject,
  toggleScopeFeature,
} from "../features/patternScope";

export interface ScopeRowProps {
  /** Which verb is asking — only the copy differs. */
  verb: ScopeVerb;
  /** The current reading. */
  mode: ScopeMode;
  /**
   * The named subject the `features` reading acts on. Kept populated while the
   * row sits on `body` so flipping back restores the same subject rather than
   * making the user re-state it — the pick is a suggestion, never a commitment.
   */
  features: readonly ScopeFeature[];
  onChange: (mode: ScopeMode) => void;
  /**
   * The cut a stored feature copies under the older rule. It adds a third
   * segment, so the row says what the feature does and a flip can be undone.
   * Absent for a new feature, and where the older rule copies the body anyway.
   */
  olderCut?: ScopeFeature | null;
  /**
   * The features this verb could name, in tree order. Given (with
   * `onFeaturesChange`), the `features` reading lists them as ticks so one
   * feature can repeat several sources at once (PATTERN-GRID; SolidWorks'
   * Features to Pattern). Absent, the row names the one seeded subject.
   */
  candidates?: readonly ScopeFeature[];
  onFeaturesChange?: (features: ScopeFeature[]) => void;
}

export function ScopeRow({
  verb,
  mode,
  features,
  olderCut = null,
  onChange,
  candidates,
  onFeaturesChange,
}: ScopeRowProps) {
  // ECHO THE SUBJECT WHERE THE USER IS LOOKING (REACH-2-FLOW P1-2). This row
  // names `HOLE1` in a panel at the edge of the frame; on a plate with two
  // identical holes that name settles nothing on its own. Publishing the LIVE
  // reading — not the tree selection — lets the tree row, the timeline chip and
  // the viewport mark the actual subject, and stop marking it the instant the
  // user flips back to `This body`.
  //
  // Published from the ROW rather than from each editor because both editors
  // ask the identical question through this one control, so there is exactly
  // one place the answer is known (the same reason this component exists).
  const scopedIds = useMemo(
    () =>
      mode === "features"
        ? features.map((f) => f.id)
        : mode === "older" && olderCut !== null
          ? [olderCut.id]
          : [],
    [mode, features, olderCut],
  );
  usePublishedScope(scopedIds);

  // Nothing in this tree can be repeated on its own (a body of nothing but
  // modifiers): the body reading is the only honest one, so the control holds
  // there and the note says why rather than offering a dead segment.
  const nameable = features.length > 0;
  const subject = nameable ? scopeSubject(features) : "A feature";
  const verbWord = verb === "pattern" ? "Repeats" : "Reflects";
  const options: ReadonlyArray<SegmentOption<ScopeMode>> = [
    ...(olderCut === null
      ? []
      : [
          {
            value: "older" as const,
            label: "Last cut",
            "data-testid": `${verb}-scope-older`,
            "aria-label": `${verbWord} ${olderCut.name}'s cut, as it was saved`,
          },
        ]),
    {
      value: "body",
      label: "This body",
      "data-testid": `${verb}-scope-body`,
      "aria-label": `${verbWord} the whole body`,
    },
    {
      value: "features",
      label: subject,
      "data-testid": `${verb}-scope-features`,
      "aria-label": `${verbWord} ${subject}`,
    },
  ];

  return (
    <div className="flex flex-col gap-1" data-testid={`${verb}-scope`}>
      {/* Default size, not `dense`: this control sits directly above the
          linear/circular one and a shorter twin would read as a lesser
          question, when it is the more important of the two. */}
      <SegmentedControl
        label={verbWord}
        value={mode === "older" && olderCut === null ? "body" : mode}
        options={options}
        disabled={!nameable}
        onChange={onChange}
      />
      <p
        className="font-body text-xs text-gauge"
        data-testid={`${verb}-scope-note`}
      >
        {nameable
          ? scopeNote(verb, mode, features, olderCut?.name)
          : scopeRefusal()}
      </p>
      {mode === "features" &&
      onFeaturesChange !== undefined &&
      candidates !== undefined &&
      candidates.length > 1 ? (
        <ul
          aria-label={`Features to ${verb}`}
          data-testid={`${verb}-scope-list`}
          className="flex max-h-[8rem] min-w-0 flex-col overflow-y-auto"
        >
          {candidates.map((candidate) => (
            <li key={candidate.id}>
              <Checkbox
                label={candidate.name}
                data-testid={`${verb}-scope-feature-${candidate.name}`}
                checked={scopedIds.includes(candidate.id)}
                onChange={(on) =>
                  onFeaturesChange(
                    toggleScopeFeature(features, candidate, on, candidates),
                  )
                }
              />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
