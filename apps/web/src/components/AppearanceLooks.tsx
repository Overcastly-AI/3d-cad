/**
 * The look library in the Appearance panel, by group, and the grain switch. The
 * realistic display style draws all of a look; the shaded one draws its color.
 */
import { cx, PanelSection } from "@loft/design";
import { type LookKey, looks, surfaces } from "@loft/design/looks";
import { useState } from "react";

import { type AppearanceChoice, lookChoice } from "../features/appearances";
import { type DrawnLook, lookOf } from "../viewport/looks/lookTypes";

const GROUPS: ReadonlyMap<string, readonly LookKey[]> = (() => {
  const groups = new Map<string, LookKey[]>();
  for (const key of Object.keys(looks) as LookKey[]) {
    if (key === "unassigned") continue;
    const { group } = looks[key];
    groups.set(group, [...(groups.get(group) ?? []), key]);
  }
  return groups;
})();

/** Whether a look has a direction to turn. */
export const hasGrain = (drawn: DrawnLook): boolean =>
  ["wood", "plies", "glued", "brushed"].includes(
    surfaces[lookOf(drawn).surface].kind,
  );

/** *drawn* with its grain turned a quarter, as something to store. */
export const turnedChoice = (drawn: DrawnLook): AppearanceChoice => ({
  ...lookChoice(drawn.look, drawn.color),
  ...(drawn.turned ? {} : { turned: true }),
});

const CELL =
  "flex min-h-target items-center gap-2 rounded-sm border px-2 py-1 text-left font-body text-xs text-mist outline-none transition-colors duration-fast hover:border-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:cursor-not-allowed disabled:opacity-50";

export function AppearanceLooks({
  current,
  disabled,
  onApply,
  grain,
}: {
  /** The look every target has now, if they share one. */
  current: string | null;
  disabled: boolean;
  onApply: (choice: AppearanceChoice) => void;
  /** The grain of the targeted bodies; null when they have none to turn. */
  grain: { turned: boolean; onTurn: () => void } | null;
}) {
  const [open, setOpen] = useState<string>("Metal");
  return (
    <PanelSection eyebrow="Looks">
      {[...GROUPS].map(([group, keys]) => (
        <div key={group} className="px-3">
          <button
            type="button"
            aria-expanded={open === group}
            data-testid={`appearance-group-${group.toLowerCase()}`}
            onClick={() => setOpen(open === group ? "" : group)}
            className={cx(CELL, "w-full border-transparent px-1")}
          >
            <span className="grow">{group}</span>
            <span className="text-gauge">{keys.length}</span>
          </button>
          {open === group ? (
            <div className="grid grid-cols-2 gap-1 pb-1.5">
              {keys.map((key) => (
                <button
                  key={key}
                  type="button"
                  data-testid={`appearance-look-${key}`}
                  aria-pressed={current === key}
                  disabled={disabled}
                  onClick={() => onApply(lookChoice(key))}
                  className={cx(
                    CELL,
                    current === key ? "border-brass" : "border-etch",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block h-4 w-4 shrink-0 rounded-sm border border-etch"
                    style={{ backgroundColor: looks[key].color }}
                  />
                  {looks[key].label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ))}
      {grain !== null ? (
        <div className="px-3 py-1.5">
          <button
            type="button"
            data-testid="appearance-turn-grain"
            aria-pressed={grain.turned}
            disabled={disabled}
            onClick={grain.onTurn}
            className={cx(
              CELL,
              "w-full justify-center",
              grain.turned ? "border-brass" : "border-etch",
            )}
          >
            Turn grain 90°
          </button>
        </div>
      ) : null}
    </PanelSection>
  );
}
