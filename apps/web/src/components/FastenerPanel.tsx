/**
 * The insert fastener dialog (FASTENER-LIBRARY): Fusion's Insert Fastener and
 * SolidWorks' Smart Fasteners in one card.
 *
 * Click the round rim of every hole that takes one. The size follows the hole
 * and the length follows the parts it goes through; either can be set from the
 * standard's own list, and "From the hole" gives it back. The preview seats a
 * fastener in every hole before anything is stored.
 *
 * Keyboard: Enter inserts, Escape cancels.
 */
import {
  Button,
  Panel,
  PanelActionCell,
  ReverseIcon,
  SelectField,
} from "@loft/design";
import { formatLength, type LengthUnit } from "@loft/design";
import type { KeyboardEvent } from "react";

import type {
  FastenerCatalog,
  FastenerKind,
  FastenerSize,
} from "../api/fasteners";
import {
  type FastenerForm,
  type FastenerPlan,
  holeKey,
  type HoleReading,
  type PickedHole,
} from "../assembly/fasteners";
import { useDocumentLengthUnit } from "../units/documentUnit";
import { EditorCard } from "./EditorCard";
import { Section } from "./PatternPanel";

export interface FastenerPanelProps {
  catalog: FastenerCatalog | null;
  catalogError: string | null;
  form: FastenerForm;
  onChange: (form: FastenerForm) => void;
  /** The fastener as chosen, defaults filled in; null while the library loads. */
  plan: FastenerPlan | null;
  designation: string | null;
  nameOf: (instanceId: string) => string;
  onRemoveHole: (hole: PickedHole) => void;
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

/** Where the length came from. */
export function lengthNote(plan: FastenerPlan, unit: LengthUnit): string {
  const { stack } = plan;
  if (plan.readings.length === 0) return "Set from the parts once you pick.";
  if (stack === null) return "The clamped thickness is not known here.";
  if (stack.thread !== null) {
    return `Threads into ${formatLength(stack.thread.depth, unit)} after ${formatLength(stack.thread.start, unit)}.`;
  }
  return stack.through
    ? `Clamps ${formatLength(stack.grip, unit)}, with room for a nut.`
    : `The hole is ${formatLength(stack.grip, unit)} deep.`;
}

export function FastenerPanel({
  catalog,
  catalogError,
  form,
  onChange,
  plan,
  designation,
  nameOf,
  onRemoveHole,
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
  const unit = useDocumentLengthUnit();
  const set = (patch: Partial<FastenerForm>) => onChange({ ...form, ...patch });
  const type = catalog?.types.find((t) => t.kind === form.kind);
  const holes = plan?.readings ?? [];
  const alert = error ?? catalogError ?? problem;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (!submitting) onCancel();
    } else if (
      event.key === "Enter" &&
      canInsert &&
      !(event.target instanceof HTMLButtonElement)
    ) {
      event.preventDefault();
      onSubmit();
    }
  };

  return (
    <EditorCard
      seat="right"
      onKeyDown={onKeyDown}
      header={
        <div className="border border-b-0 border-hairline bg-anvil px-3 pb-2 pt-3">
          <h2 className="font-display text-2xs uppercase tracking-[0.18em] text-gauge">
            Insert fastener
          </h2>
          <p
            data-testid="fastener-designation"
            className="mt-1 font-data text-sm text-mist"
          >
            {designation ?? "…"}
            {holes.length > 1 ? (
              <span className="text-gauge"> × {holes.length}</span>
            ) : null}
          </p>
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
              label={submitting ? "Inserting…" : "OK"}
              caption="Enter"
              data-testid="fastener-ok"
              aria-busy={submitting}
              disabled={!canInsert || submitting}
              disabledReason={
                holes.length === 0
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
        aria-label="Insert fastener"
        data-testid="fastener-dialog"
        data-previewing={previewing ? "true" : "false"}
        data-preview-count={previewCount}
      >
        <Section title="Type">
          <div
            role="radiogroup"
            aria-label="Type"
            className="grid grid-cols-2 gap-1"
          >
            {(catalog?.types ?? []).map((t) => {
              const checked = t.kind === form.kind;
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
                className="mt-1 font-body text-2xs text-gauge"
              >
                {lengthNote(plan, unit)}
              </p>
            </>
          ) : null}
        </Section>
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
                      Ø{formatLength(reading.seat.diameter, unit)} ·{" "}
                      {plan === null ? "" : holeNote(reading, plan.spec.size)}
                    </span>
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove the hole on ${nameOf(reading.hole.instanceId)}`}
                    data-testid="fastener-hole-remove"
                    onClick={() => onRemoveHole(reading.hole)}
                    className="min-h-target-dense shrink-0 px-1 font-body text-xs text-gauge outline-none hover:text-mist focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass"
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="mt-2">
            <Button
              variant={form.flip ? "solid" : "ghost"}
              aria-pressed={form.flip}
              data-testid="fastener-flip"
              onClick={() => set({ flip: !form.flip })}
            >
              <ReverseIcon size={14} /> Flip
            </Button>
          </div>
        </Section>
      </Panel>
    </EditorCard>
  );
}
