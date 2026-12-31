/**
 * In-viewport solve diagnostic — the drawing-stamp language the viewport
 * already uses for rejected meshes (border-flag, tracked eyebrow, one plain
 * instruction). Appears only when the bound sketch's solve is sick
 * (conflicting / over-constrained / diverged); a healthy solve renders
 * nothing. Never a silent failure.
 *
 * An OVER-DEFINED sketch gets the question SolidWorks and Fusion 360 ask
 * instead (SKETCH-OVERDEFINE): what is wrong together, and which to make
 * driven or delete.
 */
import { Button, readoutUnit } from "@loft/design";
import { useEffect, useRef, useState } from "react";

import { formatLength } from "../lib/format";
import { useReadoutUnits } from "../units/documentUnit";
import {
  formatDegrees,
  makeDriven,
  overDefinedMembers,
  useOverDefinedStore,
  useOverDefinition,
  type OverDefinedMember,
  type OverDefinition,
} from "../sketch/overDefined";
import { useLiveReadouts } from "../sketch/liveReadouts";
import { solveDiagnostic } from "../sketch/solveFeedback";
import { useSketchStore } from "../sketch/store";
import { useOverDefinedCheck } from "../sketch/useOverDefinedCheck";

export function SolveDiagnostic() {
  useOverDefinedCheck();
  const mode = useSketchStore((state) => state.mode);
  const solve = useSketchStore((state) => state.solve);
  // A verdict on the sketch as it was, before the edit that may have mended it.
  const stale = useSketchStore(
    (state) => state.solveRevision !== state.revision,
  );
  const over = useOverDefinition();
  if (mode !== "draw") return null;
  if (over?.asking === true) return <OverDefinedCard over={over} />;
  const diagnostic = stale ? null : solveDiagnostic(solve);
  if (diagnostic === null) return null;
  return (
    <div
      role="status"
      data-testid="solve-diagnostic"
      className="absolute bottom-3 right-3 max-w-sm border border-flag bg-anvil px-3 py-2"
    >
      <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
        {diagnostic.title}
      </span>
      <span className="mt-1 block font-body text-xs text-mist">
        {diagnostic.body}
      </span>
    </div>
  );
}

const ROW_ACTION =
  "min-h-target-dense rounded-sm px-1.5 font-body text-xs text-brass hover:text-brass-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:text-gauge disabled:opacity-50";

function OverDefinedCard({ over }: { over: OverDefinition }) {
  const constraints = useSketchStore((state) => state.constraints);
  const { readouts } = useLiveReadouts();
  const removeConstraint = useSketchStore((state) => state.removeConstraint);
  // Mid-chain, the digits belong to the next segment's cells.
  const drawing = useSketchStore((state) => state.tool !== "select");
  const undo = useSketchStore((state) => state.undo);
  const dismiss = useOverDefinedStore((state) => state.dismiss);
  const setPointed = useOverDefinedStore((state) => state.setPointed);
  const { unit, places } = useReadoutUnits();
  const actions = useRef<HTMLDivElement>(null);
  const { revision } = over;

  // Enter takes the offered answer, as it does in both rivals' dialogs.
  useEffect(() => {
    if (drawing) return;
    actions.current
      ?.querySelector<HTMLButtonElement>("[data-testid=over-defined-offer]")
      ?.focus();
  }, [drawing, revision]);

  const members = overDefinedMembers(over.group, constraints, readouts);
  const reading = (member: OverDefinedMember): string | null =>
    member.value === null
      ? null
      : member.unit === "deg"
        ? formatDegrees(member.value)
        : [formatLength(member.value, unit, places), readoutUnit(unit, places)]
            .join(" ")
            .trim();
  const named = (member: OverDefinedMember): string =>
    [member.noun, reading(member)].filter(Boolean).join(" ");

  // Sizes are what somebody chose; the relations that carry them round the
  // sketch are one click away unless they are the whole story.
  const sizes = members.filter((member) => member.value !== null);
  const [relations, setRelations] = useState(false);
  const listed =
    relations || sizes.length < 2
      ? members
      : members.filter(
          (member) => member.value !== null || member.index === over.added,
        );

  const conflicting = over.classification === "conflicting";
  const added = members.find((member) => member.index === over.added);
  // The dimension just typed is the one to give way. Where a relation closed
  // the loop, the newest size in it is.
  const drivable = members.filter((member) => member.canDrive);
  // A size that was CHANGED into a conflict is the one number the user means,
  // so nothing is offered over it: they pick what gives, or undo.
  const offer = over.edited
    ? undefined
    : added !== undefined && (added.canDrive || drivable.length === 0)
      ? added
      : drivable.reduce<OverDefinedMember | undefined>(
          (last, member) =>
            last === undefined || member.index > last.index ? member : last,
          undefined,
        );

  return (
    <div
      role="alertdialog"
      aria-label="Over-defined sketch"
      data-testid="solve-diagnostic"
      data-over-defined={over.classification}
      className="absolute bottom-3 right-3 flex max-h-[60%] w-[21rem] flex-col border border-flag bg-anvil px-3 py-2"
    >
      <span className="block font-display text-2xs uppercase tracking-[0.18em] text-flag">
        {conflicting ? "Solve conflict" : "Over-constrained"}
      </span>
      <p className="mt-1 font-body text-xs text-mist">
        {conflicting
          ? "These cannot all hold; they are flagged in the sketch. Make one driven (measured, shown in brackets) or delete it."
          : added === undefined || added.value === null
            ? "These already fix each other; they are flagged in the sketch. Change one later and the sketch fails. Make one driven (measured, shown in brackets) or delete it."
            : `${named(added)} is already set by the others flagged in the sketch. Make it driven (measured, shown in brackets), or free another.`}
      </p>
      <ul
        className="mt-2 min-h-0 overflow-y-auto border-t border-hairline"
        onPointerLeave={() => setPointed(null)}
      >
        {listed.map((member) => (
          <li
            key={member.index}
            data-testid={`over-defined-${member.index}`}
            className="flex items-center gap-1 border-b border-hairline"
            onPointerEnter={() => setPointed(member.index)}
            onFocus={() => setPointed(member.index)}
          >
            <span className="min-w-0 grow truncate font-body text-xs text-mist">
              {member.noun}{" "}
              <span className="font-data text-brass">{reading(member)}</span>
              {member.index === over.added ? (
                <span className="text-gauge">
                  {over.edited ? " changed" : " new"}
                </span>
              ) : null}
            </span>
            {member.value !== null ? (
              <button
                type="button"
                className={ROW_ACTION}
                disabled={!member.canDrive}
                title={
                  member.canDrive
                    ? undefined
                    : "Another dimension's formula uses this one"
                }
                aria-label={`Make ${named(member)} driven`}
                onClick={() => makeDriven(member.index)}
              >
                Driven
              </button>
            ) : null}
            <button
              type="button"
              className={ROW_ACTION}
              aria-label={`Delete ${named(member)}`}
              onClick={() => removeConstraint(member.index)}
            >
              Delete
            </button>
          </li>
        ))}
        {members.length > listed.length ? (
          <li>
            <button
              type="button"
              className={ROW_ACTION}
              data-testid="over-defined-relations"
              onClick={() => setRelations(true)}
            >
              {`Show ${members.length - listed.length} relations`}
            </button>
          </li>
        ) : null}
      </ul>
      <div ref={actions} className="mt-2 flex justify-end gap-2">
        {over.edited ? (
          <Button data-testid="over-defined-undo" onClick={undo}>
            Undo
          </Button>
        ) : null}
        <Button data-testid="over-defined-leave" onClick={dismiss}>
          Leave it
        </Button>
        {offer !== undefined ? (
          <Button
            variant="solid"
            data-testid="over-defined-offer"
            onClick={() =>
              offer.canDrive
                ? makeDriven(offer.index)
                : removeConstraint(offer.index)
            }
          >
            {offer.canDrive
              ? `Make ${reading(offer) ?? ""} driven`
              : `Delete ${offer.noun.toLowerCase()}`}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
