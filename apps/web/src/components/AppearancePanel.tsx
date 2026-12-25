/**
 * The APPEARANCE panel (benchmark 2026-12, item 11) — Fusion's Appearance
 * dialog, cut to what an engineer reaches for: choose what to colour (the
 * whole part, a body, or the faces picked in the viewport), then a finish
 * (Plastic, Aluminium, Steel, Rubber) or a custom colour. A face's colour wins
 * over its body's; Default clears a body back to the machined grey, and Body
 * colour clears a face back to its body's. Applied at once and stored on the
 * part (display metadata: no rebuild, no mass change), and written into STEP,
 * 3MF and GLB exports.
 */
import { isLookKey, looks as library } from "@loft/design/looks";
import { appearance, viewport } from "@loft/design/tokens";
import { cx, Panel, PanelSection } from "@loft/design";
import { useEffect, useState } from "react";

import type { BodyAppearance } from "../api/parts";
import type { FaceAppearances } from "../routes/part/useAppearances";
import {
  type AppearanceChoice,
  appearanceLabel,
  appearanceOf,
  customChoice,
  finishChoice,
  NAMED_FINISHES,
  sameChoice,
} from "../features/appearances";
import { faceAppearanceOf, winningEntries } from "../features/faceAppearances";
import { usePartLookStore } from "../viewport/looks/lookStore";
import { AppearanceLooks, hasGrain, turnedChoice } from "./AppearanceLooks";
import { AppearanceFaceTarget, FaceColourNotes } from "./AppearanceFaces";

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
  /** The picked faces and their colours. */
  faces: FaceAppearances;
}

const sameLook = (a: AppearanceChoice | null, b: AppearanceChoice | null) =>
  a === null || b === null ? a === b : sameChoice(a, b);

export function AppearancePanel({
  bodies,
  appearances,
  busy,
  error,
  onApply,
  onClose,
  faces,
}: AppearancePanelProps) {
  const onFaces = faces.scope === "faces";
  // Which bodies the next click colours: all of them until one is chosen.
  const [target, setTarget] = useState<string | null>(null);
  useEffect(() => {
    if (target !== null && !bodies.some((b) => b.id === target)) {
      setTarget(null);
    }
  }, [bodies, target]);
  const targetIds = target === null ? bodies.map((b) => b.id) : [target];
  // What the targets show now: the picked faces' own colours, or the bodies'.
  const winners = winningEntries(faces.entries);
  const looks = onFaces
    ? faces.picked.map((face) => faceAppearanceOf(faces.stored, winners, face))
    : targetIds.map((id) => appearanceOf(appearances, id));
  const current = looks[0] ?? null;
  const uniform =
    looks.length > 0 && looks.every((look) => sameLook(look, current));
  const [custom, setCustom] = useState<string>(
    current?.finish === "custom" ? current.color : appearance.customStart,
  );
  const disabled = busy || looks.length === 0 || (onFaces && !faces.ready);
  const apply = (choice: AppearanceChoice | null) => {
    if (disabled) return;
    if (onFaces) faces.apply(choice);
    else onApply(targetIds, choice);
  };
  const isCurrent = (choice: AppearanceChoice | null) =>
    uniform && sameLook(current, choice);

  // The grain is turned on what is drawn, which may be the material's own look.
  const drawn = usePartLookStore((state) => state.bodies);
  const grained = drawn.filter(
    (body) => targetIds.includes(body.id) && hasGrain(body.look),
  );
  // Bodies of different woods are turned one at a time: one look is stored.
  const oneLook = grained.every(
    ({ look }) =>
      look.look === grained[0]?.look.look &&
      look.color === grained[0]?.look.color,
  );
  const turned = grained.length > 0 && grained.every((b) => b.look.turned);
  const turnGrain = () => {
    if (disabled) return;
    const first = grained[0];
    if (first === undefined) return;
    onApply(
      grained.map((body) => body.id),
      turnedChoice({ ...first.look, turned }),
    );
  };
  // A coating or a plastic comes in any color; a color alone replaces a metal.
  const recolored = (color: string): AppearanceChoice | null => {
    const choice = customChoice(color);
    const look = uniform ? current?.look : undefined;
    return choice !== null &&
      isLookKey(look) &&
      library[look].any_color === true
      ? { ...choice, look }
      : choice;
  };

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
        <div
          className="grid grid-cols-2 gap-1 px-3 pt-1.5"
          role="group"
          aria-label="What to colour"
        >
          {(["bodies", "faces"] as const).map((scope) => (
            <button
              key={scope}
              type="button"
              aria-pressed={faces.scope === scope}
              data-testid={`appearance-scope-${scope}`}
              onClick={() => faces.setScope(scope)}
              className={cx(
                CELL,
                "justify-center",
                faces.scope === scope
                  ? "border-brass bg-carbide"
                  : "border-etch",
              )}
            >
              {scope === "bodies" ? "Bodies" : "Faces"}
            </button>
          ))}
        </div>
        {onFaces ? <AppearanceFaceTarget faces={faces} /> : null}
        <ul
          className={cx("flex flex-col px-1.5 py-1", onFaces && "hidden")}
          role="list"
        >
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
                Whole part ({bodies.length} bodies)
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
            {onFaces ? "Body colour" : "Default"}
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
      <AppearanceLooks
        current={uniform ? (current?.look ?? null) : null}
        disabled={disabled}
        onApply={apply}
        grain={
          onFaces || grained.length === 0 || !oneLook
            ? null
            : { turned, onTurn: turnGrain }
        }
      />
      <PanelSection eyebrow="Custom colour">
        <div className="flex flex-col gap-1.5 px-3 py-1.5">
          <div
            className="flex flex-wrap gap-1"
            role="group"
            aria-label="Quick colours"
          >
            {appearance.swatches.map((hex) => {
              const choice = recolored(hex);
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
                const choice = recolored(custom);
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
      <FaceColourNotes faces={faces} busy={busy} />
    </Panel>
  );
}
