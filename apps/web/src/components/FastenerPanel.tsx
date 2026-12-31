/**
 * The insert fastener dialog (FASTENER-LIBRARY): Fusion's Insert Fastener and
 * SolidWorks' Smart Fasteners in one card.
 *
 * Click the round rim of every hole that takes one. The size follows the hole
 * and the length follows the parts it goes through; either can be set from the
 * standard's own list, and "From the hole" gives it back. A screw may bring a
 * washer under its head and a nut for the far side (FASTENER-STACKS), and one
 * hole may stand for every hole like it. The preview seats all of it before
 * anything is stored.
 *
 * Keyboard: Enter inserts, Escape cancels.
 */
import {
  Button,
  Panel,
  PanelActionCell,
  ReverseIcon,
  SegmentedControl,
  SelectField,
} from "@loft/design";
import { formatLength, type LengthUnit } from "@loft/design";

import type {
  FastenerCatalog,
  FastenerKind,
  FastenerSize,
} from "../api/fasteners";
import {
  type FarStack,
  type FastenerForm,
  type FastenerPlan,
  holeKey,
  type HoleReading,
  type PickedHole,
} from "../assembly/fasteners";
import type { Misfit } from "../assembly/fastenerRecess";
import { useReadoutUnits } from "../units/documentUnit";
import { EditorCard } from "./EditorCard";
import { Section } from "./PatternPanel";

/** Which placed fasteners an edit changes: the user is asked. */
export interface FastenerEditing {
  scope: "this" | "identical";
  onScope: (scope: "this" | "identical") => void;
  /** Placed ones like it, itself included. */
  identical: number;
  /** Pattern copies that change with what is edited. */
  copies: number;
  /** The choices are what is placed already. */
  unchanged: boolean;
}

export interface FastenerPanelProps {
  catalog: FastenerCatalog | null;
  catalogError: string | null;
  form: FastenerForm;
  onChange: (form: FastenerForm) => void;
  /** The fastener as chosen, defaults filled in; null while the library loads. */
  plan: FastenerPlan | null;
  designation: string | null;
  /** The washers and nut that go with it, as the parts list prints them. */
  stackDesignations: readonly string[];
  /** Holes the insert fills, pattern copies included. */
  filled: number;
  nameOf: (instanceId: string) => string;
  onRemoveHole?: (hole: PickedHole) => void;
  /** Set when the card changes a placed fastener instead of adding some. */
  editing?: FastenerEditing;
  previewing: boolean;
  /** Fasteners drawn in the viewport right now. */
  previewCount: number;
  /** Why the preview could not seat a fastener, or null. */
  problem: string | null;
  /** Names of the parts the previewed fasteners run into. */
  clashesWith: readonly string[];
  canInsert: boolean;
  submitting: boolean;
  error: string | null;
  onSubmit: () => void;
  onCancel: () => void;
}

const AUTO = "auto";

/** What a hole's row says about its size. */
export function holeNote(reading: HoleReading, size: FastenerSize): string {
  const chosen = size.toUpperCase();
  if (reading.takes === "tight") return `too small for ${chosen}`;
  if (reading.takes === "loose") return `loose for ${chosen}`;
  if (reading.fit?.size === size) {
    return `${chosen} ${reading.fit.kind === "tapped" ? "tapped" : "clearance"}`;
  }
  return `takes ${chosen}`;
}

/** Lengths closer than this are the same (mm). */
const SAME_MM = 1e-3;

/** Where the length came from, or what is wrong with the chosen one. */
export function lengthNote(
  plan: FastenerPlan,
  unit: LengthUnit,
  /** The fastener is being changed, not inserted. */
  placed = false,
): { text: string; short: boolean } {
  const { stack, needed, spec } = plan;
  const say = (text: string, short = false) => ({ text, short });
  const show = (mm: number) => formatLength(mm, unit);
  if (plan.readings.length === 0) {
    return say(
      placed
        ? "It is not seated in a hole that can be read, so choose a length."
        : "Set from the parts once you pick.",
    );
  }
  if (stack === null || needed === null) {
    return say("The clamped thickness is not known here.");
  }
  const length = spec.length_mm ?? 0;
  if (length > needed.limit + SAME_MM) {
    return say(
      `Too long: it meets the bottom of the hole at ${show(needed.limit)}.`,
      true,
    );
  }
  const washer = stackWasher(plan);
  if (stack.thread !== null) {
    const { start, depth } = stack.thread;
    const engaged = Math.min(length - washer - start, depth);
    return engaged <= 0
      ? say(`Too short: the thread starts ${show(washer + start)} down.`, true)
      : say(
          `Clamps ${show(start)}, then ${show(engaged)} of a ${show(depth)} thread. No nut needed.`,
        );
  }
  if (plan.proud !== null) {
    const pitchShort = length < needed.reach - SAME_MM;
    return pitchShort
      ? say(
          `Too short: with this nut it needs ${show(needed.reach)} or more.`,
          true,
        )
      : say(
          `Clamps ${show(stack.grip)}. ${show(plan.proud)} of thread stands past the nut.`,
        );
  }
  return say(
    stack.through
      ? `Clamps ${show(stack.grip)}, with room for a nut.`
      : `The hole is ${show(stack.grip)} deep.`,
  );
}

/** Why a head, washer or nut does not sit right in the hole's recess. */
export function misfitNote(misfit: Misfit, unit: LengthUnit): string {
  const show = (mm: number) => formatLength(mm, unit);
  switch (misfit.why) {
    case "no_countersink":
      return `This hole has no countersink: the head stands ${show(misfit.proud)} above the face.`;
    case "angle":
      return `The countersink is ${Math.round(misfit.angle)}° and the head ${misfit.head}°, so it touches along one edge only.`;
    case "proud":
      return `The countersink is too narrow: the head stands ${show(misfit.proud)} above the face.`;
    case "falls_in":
      return `The ${misfit.part} is ${show(misfit.width)} wide and the countersink ${show(misfit.rim)}, so it has no face to sit on.`;
    case "recess":
      return `The ${misfit.part} is ${show(misfit.width)} wide and does not fit in the ${show(misfit.recess)} counterbore.`;
  }
}

/** Which of the holes "every hole like it" would fill are not like it. */
export function unevenNote(
  plan: Pick<FastenerPlan, "uneven" | "withStack">,
  unit: LengthUnit,
  nameOf: (instanceId: string) => string,
): string | null {
  const [first] = plan.uneven;
  if (first === undefined) return null;
  const shown = plan.uneven.slice(0, 4).map(({ centre: { x, y, z } }) => {
    const [a, b, c] = [x, y, z].map((mm) =>
      formatLength(mm, unit, { unitSuffix: false, maxFractionDigits: 2 }),
    );
    return `(${a}, ${b}, ${c})`;
  });
  const more = plan.uneven.length - shown.length;
  const where = `${shown.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
  const part = plan.withStack?.nut ? "nut" : "length";
  return `The parts are not the same under every hole: the ${part} will not suit ${nameOf(first.instanceId)} at ${where} ${unit}. Clear this and click those holes in a pick of their own.`;
}

/** The washer under the head, or how far a countersunk head stands off (mm). */
const stackWasher = (plan: FastenerPlan) =>
  plan.members.find((m) => m.role === "screw")?.offset ?? 0;

const NO_NUT = {
  tapped: "The far part is tapped, so it needs no nut.",
  blind: "The hole does not come out, so there is no place for a nut.",
} as const;

/** "ISO 7089 M6" twice reads "2 × ISO 7089 M6". */
function tally(names: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, n]) => (n > 1 ? `${n} × ${name}` : name));
}

export function FastenerPanel({
  catalog,
  catalogError,
  form,
  onChange,
  plan,
  designation,
  stackDesignations,
  filled,
  nameOf,
  onRemoveHole,
  editing,
  previewing,
  previewCount,
  problem,
  clashesWith,
  canInsert,
  submitting,
  error,
  onSubmit,
  onCancel,
}: FastenerPanelProps) {
  const { unit, places } = useReadoutUnits();
  const set = (patch: Partial<FastenerForm>) => onChange({ ...form, ...patch });
  const kind = plan?.spec.kind ?? form.kind;
  const type = catalog?.types.find((t) => t.kind === kind);
  const countersunk = type?.countersunk_angle_deg != null;
  const holes = plan?.readings ?? [];
  const note =
    plan === null ? null : lengthNote(plan, unit, editing !== undefined);
  const isScrew = (type?.sizes[0]?.lengths_mm.length ?? 0) > 0;
  const title = editing === undefined ? "Insert fastener" : "Edit fastener";
  const uneven = plan === null ? null : unevenNote(plan, unit, nameOf);
  const alert = error ?? catalogError ?? problem;

  const flip = (
    <Button
      variant={form.flip ? "solid" : "ghost"}
      aria-pressed={form.flip}
      data-testid="fastener-flip"
      onClick={() => set({ flip: !form.flip })}
    >
      <ReverseIcon size={14} /> Flip
    </Button>
  );

  return (
    <EditorCard
      seat="right"
      header={
        <div className="border border-b-0 border-hairline bg-anvil px-3 pb-2 pt-3">
          <h2 className="font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            {title}
          </h2>
          <p
            data-testid="fastener-designation"
            className="mt-1 font-data text-sm text-mist"
          >
            {filled > 1 ? (
              <span className="text-gauge">{filled} × </span>
            ) : null}
            {designation ?? "…"}
          </p>
          {stackDesignations.length > 0 ? (
            <p
              data-testid="fastener-stack-designations"
              className="mt-0.5 font-data text-2xs text-gauge"
            >
              {filled > 1 ? "each with" : "with"}{" "}
              {tally(stackDesignations).join(", ")}
            </p>
          ) : null}
        </div>
      }
      footer={
        <div className="border border-t-0 border-hairline bg-anvil">
          {alert !== null ? (
            <p
              role="alert"
              data-testid="fastener-error"
              className="border-b border-hairline px-3 py-2 font-body text-xs text-flag"
            >
              {alert}
            </p>
          ) : clashesWith.length > 0 ? (
            <p
              role="status"
              data-testid="fastener-clash"
              className="border-b border-hairline px-3 py-2 font-body text-xs text-flag"
            >
              Runs into {clashesWith.join(", ")}.
            </p>
          ) : null}
          <div className="grid grid-cols-2 divide-x divide-hairline">
            <PanelActionCell
              label="Cancel"
              caption="Esc"
              data-testid="fastener-cancel"
              disabled={submitting}
              onClick={onCancel}
            />
            <PanelActionCell
              label={
                submitting
                  ? editing === undefined
                    ? "Inserting…"
                    : "Changing…"
                  : "OK"
              }
              caption="Enter"
              data-testid="fastener-ok"
              aria-busy={submitting}
              disabled={!canInsert || submitting}
              disabledReason={
                editing?.unchanged
                  ? "Nothing has changed yet"
                  : editing === undefined && holes.length === 0
                    ? "Click the rim of a hole"
                    : previewing
                      ? "Seating the preview…"
                      : undefined
              }
              onClick={onSubmit}
            />
          </div>
        </div>
      }
    >
      <Panel
        aria-label={title}
        data-testid="fastener-dialog"
        data-previewing={previewing ? "true" : "false"}
        data-preview-count={previewCount}
      >
        {editing !== undefined && editing.identical > 1 ? (
          <Section title="Change">
            <SegmentedControl<FastenerEditing["scope"]>
              label="Change"
              value={editing.scope}
              options={[
                {
                  value: "this",
                  label: "This one",
                  "data-testid": "fastener-scope-this",
                },
                {
                  value: "identical",
                  label: `All ${editing.identical} like it`,
                  "data-testid": "fastener-scope-identical",
                },
              ]}
              onChange={editing.onScope}
            />
          </Section>
        ) : null}
        <Section title="Type">
          <div
            role="radiogroup"
            aria-label="Type"
            className="grid grid-cols-2 gap-1"
          >
            {(catalog?.types ?? []).map((t) => {
              const checked = t.kind === kind;
              return (
                <button
                  key={t.kind}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  data-testid={`fastener-kind-${t.kind}`}
                  onClick={() =>
                    set({ kind: t.kind as FastenerKind, length: null })
                  }
                  className={[
                    "flex flex-col items-start rounded-sm border px-2 py-1 text-left",
                    "outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass",
                    checked
                      ? "border-brass text-brass"
                      : "border-etch text-mist hover:border-brass",
                  ].join(" ")}
                >
                  <span className="font-body text-xs">{t.title}</span>
                  <span className="font-data text-2xs text-gauge">
                    {t.standard}
                  </span>
                </button>
              );
            })}
          </div>
          {form.kind === null && countersunk ? (
            <p
              data-testid="fastener-kind-note"
              className="mt-1 font-body text-2xs text-gauge"
            >
              Countersunk, as the hole is.
            </p>
          ) : null}
          {(plan?.misfits ?? []).map((misfit) => (
            <p
              key={JSON.stringify(misfit)}
              role="status"
              data-testid="fastener-misfit"
              data-why={misfit.why}
              className="mt-1 font-body text-2xs text-flag"
            >
              {misfitNote(misfit, unit)}
            </p>
          ))}
        </Section>
        <Section title="Size">
          <SelectField
            label="Thread"
            layout="inline"
            data-testid="fastener-size"
            value={form.size ?? AUTO}
            options={[
              {
                value: AUTO,
                label:
                  plan === null || plan.sizeGuessed
                    ? "From the hole"
                    : `From the hole (${plan.spec.size.toUpperCase()})`,
              },
              ...(type?.sizes ?? []).map((s) => ({
                value: s.size,
                label: s.label,
              })),
            ]}
            onChange={(event) =>
              set({
                size:
                  event.target.value === AUTO
                    ? null
                    : (event.target.value as FastenerSize),
                length: null,
              })
            }
          />
          {plan !== null && plan.sizeGuessed && holes.length > 0 ? (
            <p
              data-testid="fastener-size-note"
              className="mt-1 font-body text-2xs text-flag"
            >
              No library size is made for this hole. Choose one.
            </p>
          ) : null}
          {plan !== null && plan.lengths.length > 0 ? (
            <>
              <SelectField
                label="Length"
                layout="inline"
                data-testid="fastener-length"
                value={form.length === null ? AUTO : String(form.length)}
                options={[
                  {
                    value: AUTO,
                    label: `From the parts (${plan.spec.length_mm ?? "…"} mm)`,
                  },
                  ...plan.lengths.map((n) => ({
                    value: String(n),
                    label: `${n} mm`,
                  })),
                ]}
                onChange={(event) =>
                  set({
                    length:
                      event.target.value === AUTO
                        ? null
                        : Number(event.target.value),
                  })
                }
              />
              <p
                data-testid="fastener-length-note"
                data-short={note?.short ? "true" : undefined}
                className={`mt-1 font-body text-2xs ${note?.short ? "text-flag" : "text-gauge"}`}
              >
                {note?.text}
              </p>
            </>
          ) : null}
        </Section>
        {isScrew ? (
          <Section title="Stack">
            {countersunk ? null : (
              <SelectField
                label="Under head"
                layout="inline"
                data-testid="fastener-head-washer"
                value={form.headWasher ? "washer" : "none"}
                options={[
                  { value: "none", label: "Nothing" },
                  { value: "washer", label: "Plain washer" },
                ]}
                onChange={(event) =>
                  set({ headWasher: event.target.value === "washer" })
                }
              />
            )}
            <SelectField
              label="Far side"
              layout="inline"
              data-testid="fastener-far-stack"
              value={form.far}
              options={[
                { value: "none", label: "Nothing" },
                { value: "nut", label: "Hex nut" },
                { value: "washer_nut", label: "Washer and nut" },
              ]}
              onChange={(event) => set({ far: event.target.value as FarStack })}
            />
            {plan !== null && plan.noNut !== null ? (
              <p
                data-testid="fastener-no-nut"
                className="mt-1 font-body text-2xs text-gauge"
              >
                {NO_NUT[plan.noNut]}
              </p>
            ) : null}
          </Section>
        ) : null}
        {editing === undefined ? (
          <Section title="Holes">
            {holes.length === 0 ? (
              <p
                data-testid="fastener-pick-hint"
                className="font-body text-xs text-gauge"
              >
                Click the rim of each hole, on the side the head goes.
              </p>
            ) : (
              <ul
                className="max-h-[9rem] overflow-y-auto"
                data-testid="fastener-holes"
              >
                {holes.map((reading) => (
                  <li
                    key={holeKey(reading.hole)}
                    data-testid="fastener-hole"
                    data-takes={reading.takes}
                    className="flex items-center gap-2 py-0.5"
                  >
                    <span className="min-w-0 grow">
                      <span className="block truncate font-body text-xs text-mist">
                        {nameOf(reading.hole.instanceId)}
                      </span>
                      <span
                        className={`block font-data text-2xs ${
                          reading.takes === "tight" ? "text-flag" : "text-gauge"
                        }`}
                      >
                        Ø
                        {formatLength(reading.bore, unit, {
                          decimalPlaces: places,
                        })}{" "}
                        ·{" "}
                        {plan === null ? "" : holeNote(reading, plan.spec.size)}
                      </span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove the hole on ${nameOf(reading.hole.instanceId)}`}
                      data-testid="fastener-hole-remove"
                      onClick={() => onRemoveHole?.(reading.hole)}
                      className="min-h-target-dense shrink-0 px-1 font-body text-xs text-gauge outline-none hover:text-mist focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <label className="mt-2 flex min-h-target-dense cursor-pointer items-center gap-2 font-body text-xs text-mist">
              <input
                type="checkbox"
                className="accent-brass"
                data-testid="fastener-every-hole"
                checked={form.everyHole}
                onChange={(event) => set({ everyHole: event.target.checked })}
              />
              Every hole like it on the same face
            </label>
            {uneven !== null ? (
              <p
                role="status"
                data-testid="fastener-uneven"
                className="mt-1 font-body text-2xs text-flag"
              >
                {uneven}
              </p>
            ) : null}
            <div className="mt-2">{flip}</div>
          </Section>
        ) : (
          <Section title="Hole">
            {editing.copies > 0 ? (
              <p
                data-testid="fastener-copies-note"
                className="mb-2 font-body text-2xs text-gauge"
              >
                Its pattern copies change with it.
              </p>
            ) : null}
            {flip}
          </Section>
        )}
      </Panel>
    </EditorCard>
  );
}
