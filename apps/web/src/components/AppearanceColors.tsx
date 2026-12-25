/** A color of the user's own: a set for color-coding, or any other. */
import { cx } from "@loft/design";
import { appearance } from "@loft/design/tokens";
import { useState } from "react";

import type { AppearanceChoice } from "../features/appearances";

export function AppearanceColors({
  initial,
  disabled,
  busy,
  choiceFor,
  isCurrent,
  onTry,
  onPutBack,
  onPick,
}: {
  initial: string;
  disabled: boolean;
  busy: boolean;
  choiceFor: (color: string) => AppearanceChoice | null;
  isCurrent: (choice: AppearanceChoice) => boolean;
  onTry: (choice: AppearanceChoice) => void;
  onPutBack: () => void;
  onPick: (choice: AppearanceChoice) => void;
}) {
  const [custom, setCustom] = useState(initial);
  const pick = (color: string) => {
    const choice = choiceFor(color);
    if (choice !== null && !busy) onPick(choice);
  };
  return (
    <section
      aria-label="Color"
      className="border-t border-hairline px-3 py-2"
      onPointerLeave={onPutBack}
    >
      <h3 className="pb-1 font-body text-xs text-gauge">Color</h3>
      <div className="flex flex-wrap items-center gap-1">
        {appearance.swatches.map((hex) => {
          const choice = choiceFor(hex);
          if (choice === null) return null;
          return (
            <button
              key={hex}
              type="button"
              aria-label={`Color ${choice.color}`}
              aria-pressed={isCurrent(choice)}
              aria-disabled={busy || undefined}
              data-testid={`appearance-swatch-${choice.color.slice(1)}`}
              disabled={disabled}
              onPointerEnter={() => onTry(choice)}
              onFocus={(event) => {
                if (event.currentTarget.matches(":focus-visible")) {
                  onTry(choice);
                }
              }}
              onBlur={onPutBack}
              onClick={() => {
                setCustom(choice.color);
                pick(choice.color);
              }}
              className={cx(
                "flex h-6 w-6 items-center justify-center rounded-full border outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:opacity-40",
                isCurrent(choice) ? "border-brass" : "border-transparent",
              )}
            >
              <span
                aria-hidden="true"
                className="h-4 w-4 rounded-full border border-etch"
                style={{ backgroundColor: choice.color }}
              />
            </button>
          );
        })}
        <input
          type="color"
          data-testid="appearance-custom-color"
          aria-label="Pick another color"
          title="Another color"
          value={custom}
          disabled={disabled}
          onChange={(event) => {
            setCustom(event.target.value);
            const choice = choiceFor(event.target.value);
            if (choice !== null) onTry(choice);
          }}
          className="ml-1 h-6 w-8 cursor-pointer rounded-sm border border-etch bg-carbide disabled:opacity-40"
        />
        <button
          type="button"
          data-testid="appearance-custom-apply"
          disabled={disabled}
          aria-disabled={busy || undefined}
          onClick={() => pick(custom)}
          className="min-h-target-dense rounded-sm px-1.5 font-body text-xs text-mist outline-none hover:text-brass focus-visible:outline focus-visible:outline-2 focus-visible:outline-brass disabled:opacity-40"
        >
          Apply {custom}
        </button>
      </div>
    </section>
  );
}
