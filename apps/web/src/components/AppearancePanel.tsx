/**
 * The APPEARANCE panel (benchmark 2026-12, item 11) — Fusion's Appearance
 * dialog, cut to what an engineer reaches for: pick the bodies, then a finish
 * (Plastic, Aluminium, Steel, Rubber) or a custom colour. Default clears the
 * appearance back to the machined grey. Applied at once and stored on the
 * part (display metadata: no rebuild, no mass change), and written into a
 * STEP export as the body's colour.
 */
import { appearance, viewport } from "@loft/design/tokens";
import { cx, Panel, PanelSection } from "@loft/design";
import { useEffect, useState } from "react";

import type { BodyAppearance } from "../api/parts";
import {
  type AppearanceChoice,
  appearanceLabel,
  appearanceOf,
  customChoice,
  finishChoice,
  NAMED_FINISHES,
} from "../features/appearances";

/** One body the panel can colour. */
export interface AppearanceBody {
  id: string;
  label: string;
}

const CHIP =
  "inline-flex min-h-target-dense items-center rounded-sm px-1 font-display text-2xs uppercase tracking-[0.14em] text-gauge outline-none transition-colors duration-fast hover:text-brass focus-visible:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass";

const CELL =
  "flex min-h-target items-center gap-2 rounded-sm border px-2 py-1 text-left font-body text-xs text-mist outline-none transition-colors duration-fast hover:border-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:cursor-not-allowed disabled:opacity-50";

/** A colour chip. The default appearance shows the model's own grey. */
function Swatch({ color }: { color: string | null }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-4 w-4 shrink-0 rounded-sm border border-etch"
      style={{ backgroundColor: color ?? viewport.modelSurface }}
    />
  );
}

export interface AppearancePanelProps {
  bodies: readonly AppearanceBody[];
  appearances: readonly BodyAppearance[];
  busy: boolean;
  error: string | null;
  /** Apply *choice* (null = Default) to *bodyIds*. */
  onApply: (
    bodyIds: readonly string[],
    choice: AppearanceChoice | null,
  ) => void;
  onClose: () => void;
}

export function AppearancePanel({
  bodies,
  appearances,
  busy,
  error,
  onApply,
  onClose,
}: AppearancePanelProps) {
  // Which bodies the next click colours: all of them until one is chosen.
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    if (target !== null && !bodies.some((b) => b.id === target)) {
      setTarget(null);
    }
  }, [bodies, target]);
  const targetIds = target === null ? bodies.map((b) => b.id) : [target];
  const current =
    targetIds.length === 0
      ? null
      : appearanceOf(appearances, targetIds[0] as string);
  const uniform = targetIds.every((id) => {
    const look = appearanceOf(appearances, id);
    return (
      (look === null && current === null) ||
      (look !== null &&
        current !== null &&
        look.finish === current.finish &&
        look.color === current.color)
    );
  });
  const [custom, setCustom] = useState<string>(
    current?.finish === "custom" ? current.color : appearance.customStart,
  );
  const disabled = busy || targetIds.length === 0;
  const apply = (choice: AppearanceChoice | null) => {
    if (!disabled) onApply(targetIds, choice);
  };
  const isCurrent = (choice: AppearanceChoice | null) =>
    uniform &&
    (choice === null
      ? current === null
      : current !== null &&
        current.finish === choice.finish &&
        current.color === choice.color);

  return (
    <Panel
      aria-label="Appearance"
      data-testid="appearance-panel"
      aria-busy={busy || undefined}
      className="border-0"
    >
      <header className="flex min-h-target-dense items-center gap-2 border-b border-hairline py-1 pl-3 pr-8">
        <h2 className="grow font-display text-2xs uppercase tracking-[0.18em] text-mist">
          Appearance
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close appearance"
          data-testid="appearance-close"
          className={CHIP}
        >
          Close
        </button>
      </header>
      <PanelSection eyebrow="Apply to">
        <ul className="flex flex-col px-1.5 py-1" role="list">
          {bodies.length > 1 ? (
            <li>
              <button
                type="button"
                aria-pressed={target === null}
                data-testid="appearance-target-all"
                onClick={() => setTarget(null)}
                className={cx(
                  CELL,
                  "w-full border-transparent",
                  target === null && "border-brass/60 bg-carbide",
                )}
              >
                All bodies ({bodies.length})
              </button>
            </li>
          ) : null}
          {bodies.map((body) => {
            const look = appearanceOf(appearances, body.id);
            const chosen =
              target === body.id || (bodies.length === 1 && target === null);
            return (
              <li key={body.id}>
                <button
                  type="button"
                  aria-pressed={chosen}
                  data-testid={`appearance-target-${body.id}`}
                  data-appearance={look === null ? "default" : look.color}
                  onClick={() => setTarget(body.id)}
                  className={cx(
                    CELL,
                    "w-full border-transparent",
                    chosen && "border-brass/60 bg-carbide",
                  )}
                >
                  <Swatch color={look?.color ?? null} />
                  <span className="grow truncate">{body.label}</span>
                  <span className="text-gauge">{appearanceLabel(look)}</span>
                </button>
              </li>
            );
          })}
          {bodies.length === 0 ? (
            <li className="px-1.5 py-1 font-body text-xs text-gauge">
              Create a body first.
            </li>
          ) : null}
        </ul>
      </PanelSection>
      <PanelSection eyebrow="Finish">
        <div className="grid grid-cols-2 gap-1 px-3 py-1.5">
          <button
            type="button"
            data-testid="appearance-finish-default"
            aria-pressed={isCurrent(null)}
            disabled={disabled}
            onClick={() => apply(null)}
            className={cx(
              CELL,
              isCurrent(null) ? "border-brass" : "border-etch",
            )}
          >
            <Swatch color={null} />
            Default
          </button>
          {NAMED_FINISHES.map((finish) => {
            const choice = finishChoice(finish);
            return (
              <button
                key={finish}
                type="button"
                data-testid={`appearance-finish-${finish}`}
                aria-pressed={isCurrent(choice)}
                disabled={disabled}
                onClick={() => apply(choice)}
                className={cx(
                  CELL,
                  isCurrent(choice) ? "border-brass" : "border-etch",
                )}
              >
                <Swatch color={choice.color} />
                {appearance.finishes[finish].label}
              </button>
            );
          })}
        </div>
      </PanelSection>
      <PanelSection eyebrow="Custom colour">
        <div className="flex flex-col gap-1.5 px-3 py-1.5">
          <div
            className="flex flex-wrap gap-1"
            role="group"
            aria-label="Quick colours"
          >
            {appearance.swatches.map((hex) => {
              const choice = customChoice(hex);
              if (choice === null) return null;
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Custom colour ${choice.color}`}
                  aria-pressed={isCurrent(choice)}
                  data-testid={`appearance-swatch-${choice.color.slice(1)}`}
                  disabled={disabled}
                  onClick={() => {
                    setCustom(choice.color);
                    apply(choice);
                  }}
                  className={cx(
                    "flex min-h-target-dense min-w-[24px] items-center justify-center rounded-sm border p-0.5 outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:opacity-50",
                    isCurrent(choice) ? "border-brass" : "border-transparent",
                  )}
                >
                  <Swatch color={choice.color} />
                </button>
              );
            })}
          </div>
          <label className="flex items-center gap-2 font-body text-xs text-gauge">
            <input
              type="color"
              data-testid="appearance-custom-color"
              aria-label="Pick a custom colour"
              value={custom}
              disabled={disabled}
              onChange={(event) => setCustom(event.target.value)}
              className="h-6 w-8 cursor-pointer rounded-sm border border-etch bg-carbide"
            />
            <span className="font-data text-mist">{custom}</span>
            <button
              type="button"
              data-testid="appearance-custom-apply"
              disabled={disabled}
              onClick={() => {
                const choice = customChoice(custom);
                if (choice !== null) apply(choice);
              }}
              className={cx(CHIP, "ml-auto disabled:opacity-50")}
            >
              Apply
            </button>
          </label>
          {error !== null ? (
            <p role="alert" className="font-body text-xs text-flag">
              {error}
            </p>
          ) : null}
        </div>
      </PanelSection>
    </Panel>
  );
}
