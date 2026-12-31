/**
 * The kinds of row the assembly's browser lists. Each takes plain facts, so
 * one part hidden or one joint failing re-renders one row.
 */
import {
  AngleIcon,
  AssemblyIcon,
  BodyIcon,
  CoincidentIcon,
  ConcentricIcon,
  cx,
  DistanceIcon,
  FastenerIcon,
  FixedIcon,
  FolderIcon,
  HazardIcon,
  JointIcon,
  LinkIcon,
  MirrorIcon,
  MoveIcon,
  PatternIcon,
  PinIcon,
  Stamp,
} from "@loft/design";
import { memo, type ReactNode } from "react";

import type { Unmade } from "../../assembly/partFailures";
import type { Mate } from "../../api/assemblies";
import type { VisibilityMode } from "../../viewport/instanceVisibility";
import { BrowserRow, type BrowserRowProps } from "../partBrowser/BrowserRow";

type RowState = Pick<BrowserRowProps, "rowKey" | "level" | "tabStop" | "on"> & {
  selected?: boolean;
  lit?: boolean;
};

export type ComponentKind =
  | "part"
  | "sub-assembly"
  | "fastener"
  /** Rows for several, inside a sub-assembly. */
  | "fasteners"
  | "pattern"
  | "mirror";

const COMPONENT_ICON: Record<ComponentKind, ReactNode> = {
  part: <BodyIcon size={16} />,
  "sub-assembly": <AssemblyIcon size={16} />,
  fastener: <FastenerIcon size={16} />,
  fasteners: <FolderIcon size={16} />,
  pattern: <PatternIcon size={16} />,
  mirror: <MirrorIcon size={16} />,
};
/** Said by the row's name already. */
const NAMED = new Set<ComponentKind>([
  "part",
  "fasteners",
  "pattern",
  "mirror",
]);

/** The word every one of them has, or null where one has none. */
export function sameWord(words: readonly (Unmade | undefined)[]) {
  const [first = null] = words;
  return words.every((word) => word === first) ? first : null;
}

/** What is true of one component, or of every copy behind one row. */
export interface ComponentFacts {
  /** Its document is one of its own, not part of this assembly. */
  linked: boolean;
  /** Its part has no solid yet, and nothing about it is wrong. */
  unmade: Unmade | null;
  /** All of them; "some" when a shared row stands for a mixture. */
  grounded: "all" | "some" | "none";
  /** Under-constrained: it can still move, on a joint it was given or freely. */
  loose: "all" | "some" | "none";
  /** By how much: "Can still move: 1 degree of freedom". */
  moves: string | null;
  /** Its part, a joint inside it or its length is wrong. */
  failed: boolean;
  clash: "measured" | "unverified" | null;
  /** The shape on screen is not of its part as it is now. */
  outOfDate: "updating" | "out of date" | null;
  view: VisibilityMode;
  /** How many of the copies are hidden, when not all are. */
  someHidden: number;
}

const UNVERIFIED = "The exact overlap could not be measured; inspect this pair";

/** "2 grounded", "grounded", or nothing. */
const some = (how: "all" | "some" | "none", word: string) =>
  how === "none" ? "" : how === "some" ? `some ${word}` : word;

export const ComponentRow = memo(function ComponentRow({
  id,
  name,
  fullName,
  kind,
  copies,
  open,
  holdsSelected = false,
  renaming = false,
  inside = false,
  linked,
  unmade,
  grounded,
  loose,
  moves,
  failed,
  clash,
  outOfDate,
  view,
  someHidden,
  ...row
}: RowState &
  ComponentFacts & {
    /** The component's, or the first copy's. */
    id: string;
    name: string;
    fullName: string;
    kind: ComponentKind;
    /** More than one: this row stands for all of them. */
    copies: number;
    open?: boolean | undefined;
    /** Folded over the selected copy, or over a part inside. */
    holdsSelected?: boolean;
    renaming?: boolean;
    /** It belongs to a sub-assembly: *id* is the path down to it. */
    inside?: boolean;
  }) {
  const shared = copies > 1;
  // A mirror of one component still holds a copy, not itself.
  const counted = shared || (NAMED.has(kind) && kind !== "part");
  const prefix = inside ? "inner" : shared ? "copies" : "instance";
  const said = [
    counted ? `${copies} of them` : "",
    NAMED.has(kind) ? "" : kind,
    unmade?.toLowerCase() ?? "",
    linked ? "linked" : "",
    some(grounded, "grounded"),
    some(loose, "under-constrained"),
    failed ? "failed" : "",
    clash === "measured"
      ? "overlaps another part"
      : clash === "unverified"
        ? "overlap not measured"
        : "",
    outOfDate ?? "",
    view === "hidden" ? "hidden" : view === "ghost" ? "see-through" : "",
    someHidden > 0 ? `${someHidden} hidden` : "",
  ];
  return (
    <BrowserRow
      {...row}
      name={name}
      said={said.filter(Boolean).join(", ")}
      title={shared ? undefined : fullName}
      icon={COMPONENT_ICON[kind]}
      open={open}
      marked={holdsSelected}
      renaming={renaming}
      renameTestId="instance-rename"
      bad={failed}
      dim={view === "hidden" || outOfDate !== null}
      view={view}
      count={counted ? `×${copies}` : undefined}
      testId={`${prefix}-select-${id}`}
      toggleTestId={open === undefined ? undefined : `${prefix}-toggle-${id}`}
      viewTestId={`${prefix}-visibility-${id}`}
      end={
        <>
          {someHidden > 0 ? <Word>{someHidden} hidden</Word> : null}
          {unmade === null ? null : <Word>{unmade}</Word>}
          {outOfDate === null ? null : (
            <Word>{outOfDate === "updating" ? "Updating" : "Out of date"}</Word>
          )}
          {clash === "measured" ? (
            <Stamp
              tone="flag"
              className="ml-2"
              title="Interferes with another part"
              data-testid={shared ? undefined : `instance-clash-${id}`}
            >
              Clash
            </Stamp>
          ) : clash === "unverified" ? (
            <Stamp
              indeterminate
              className="ml-2"
              title={UNVERIFIED}
              data-testid={shared ? undefined : `instance-unverified-${id}`}
            >
              Unverified
            </Stamp>
          ) : null}
          {failed ? <Mark icon={HazardIcon} title="Failed" bad /> : null}
          {loose === "none" ? null : (
            <Mark
              icon={MoveIcon}
              title={moves ?? "Under-constrained"}
              testId={shared ? undefined : `instance-loose-${id}`}
            />
          )}
          {linked ? (
            <Mark
              icon={LinkIcon}
              title="Linked: it has a file of its own"
              testId={shared ? undefined : `instance-linked-${id}`}
            />
          ) : null}
          {grounded === "none" ? null : (
            <Mark
              icon={PinIcon}
              title={grounded === "some" ? "Some are grounded" : "Grounded"}
              faint={grounded === "some"}
              testId={shared ? undefined : `instance-grounded-${id}`}
            />
          )}
        </>
      }
    />
  );
});

/** Small quiet words at the right of a row. */
function Word({ children }: { children: ReactNode }) {
  return <span className="ml-2 shrink-0 text-gauge">{children}</span>;
}

/** A state shown by its icon; the row's name says it to a screen reader. */
function Mark({
  icon: Icon,
  title,
  bad = false,
  faint = false,
  testId,
}: {
  icon: typeof PinIcon;
  title: string;
  bad?: boolean;
  faint?: boolean;
  testId?: string | undefined;
}) {
  return (
    <span
      title={title}
      data-testid={testId}
      className={cx(
        "ml-2 shrink-0",
        bad ? "text-flag" : faint ? "text-etch" : "text-gauge",
      )}
    >
      <Icon size={14} />
    </span>
  );
}

const MATE_ICON: Record<Mate["type"], ReactNode> = {
  joint: <JointIcon size={16} />,
  coincident: <CoincidentIcon size={16} />,
  concentric: <ConcentricIcon size={16} />,
  distance: <DistanceIcon size={16} />,
  angle: <AngleIcon size={16} />,
  lock: <FixedIcon size={16} />,
};

export const MateRow = memo(function MateRow({
  id,
  type,
  label,
  tag,
  joins,
  value,
  atLimit,
  fault,
  ...row
}: RowState & {
  id: string;
  type: Mate["type"];
  label: string;
  /** "J2" or "M2": the name the solver's messages use. */
  tag: string;
  /** The two components it holds together. */
  joins: string;
  value: string | null;
  atLimit: boolean;
  fault: "unresolved" | "conflict" | null;
}) {
  return (
    <BrowserRow
      {...row}
      name={label}
      said={[
        tag,
        `between ${joins}`,
        value ?? "",
        atLimit ? "at a limit" : "",
        fault ?? "",
      ]
        .filter(Boolean)
        .join(", ")}
      title={`${label}: ${joins}`}
      icon={MATE_ICON[type]}
      bad={fault !== null}
      count={value ?? undefined}
      countTestId="mate-value-echo"
      about={joins}
      testId={`mate-select-${id}`}
      end={
        <>
          {atLimit ? (
            <Stamp
              tone="brass"
              className="ml-2"
              data-testid="mate-at-limit"
              title={`${label} sits on one of its limits`}
            >
              at limit
            </Stamp>
          ) : null}
          {fault === null ? null : (
            <>
              <span className="ml-2 shrink-0 text-flag">{fault}</span>
              <Mark icon={HazardIcon} title={fault} bad />
            </>
          )}
          <span
            data-testid={`mate-tag-${id}`}
            className={cx(
              "ml-2 shrink-0 font-data text-2xs",
              fault === null ? "text-gauge" : "text-flag",
            )}
          >
            {tag}
          </span>
        </>
      }
    />
  );
});

/** A pattern or a mirror: what it repeats, and how many it placed. */
export const CopiesRow = memo(function CopiesRow({
  what,
  name,
  of,
  count,
  failed,
  ...row
}: RowState & {
  what: "pattern" | "mirror";
  name: string;
  /** The components it repeats. */
  of: string;
  count: number | null;
  failed: boolean;
}) {
  return (
    <BrowserRow
      {...row}
      name={name}
      said={[
        `of ${of}`,
        count === null ? "" : `${count} placed`,
        failed ? "failed" : "",
      ]
        .filter(Boolean)
        .join(", ")}
      title={`${name} of ${of}`}
      icon={
        what === "pattern" ? (
          <PatternIcon size={16} />
        ) : (
          <MirrorIcon size={16} />
        )
      }
      bad={failed}
      count={count === null ? undefined : `×${count}`}
      countTestId="pattern-count-echo"
      about={of}
      testId={`${what}-select`}
      end={failed ? <Mark icon={HazardIcon} title="Failed" bad /> : null}
    />
  );
});
