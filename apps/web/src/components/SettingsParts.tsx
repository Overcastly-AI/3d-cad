/**
 * What every page of your settings is made of: a ruled row per setting, the
 * control on the left and what it changes beside it, and a way back to how the
 * page shipped. Every row is wired to something that reads it; a setting
 * nothing honors yet has none.
 */
import { Button, Notice } from "@loft/design";
import type { ReactNode } from "react";

import {
  DEFAULT_PREFERENCES,
  type Preferences,
  usePreferences,
  usePreferencesStore,
} from "../settings/preferences";

export function PreferencesFrame({
  title,
  keys,
  children,
}: {
  title: string;
  /** The settings on this page, which are what it restores. */
  keys: readonly (keyof Preferences)[];
  children: ReactNode;
}) {
  const prefs = usePreferences();
  const reset = usePreferencesStore((state) => state.reset);
  const error = usePreferencesStore((state) => state.error);
  const changed = keys.some((key) => prefs[key] !== DEFAULT_PREFERENCES[key]);

  return (
    <section
      className="flex min-h-0 min-w-0 grow flex-col self-stretch border border-hairline bg-anvil text-mist"
      data-testid="settings-sheet"
    >
      <header className="flex shrink-0 items-baseline gap-3 border-b border-hairline px-3 py-3">
        <h2 className="font-display text-2xs uppercase tracking-[0.2em] text-gauge">
          {title}
        </h2>
        <span className="grow" />
        {/* Whose settings these are, and where they live. */}
        <span
          className="font-display text-2xs uppercase tracking-[0.14em] text-gauge"
          data-testid="settings-scope"
        >
          Yours, in every document · saved to your account
        </span>
      </header>
      {error === null ? null : (
        <Notice role="alert" label="Not saved" data-testid="settings-error">
          {error}
        </Notice>
      )}

      {children}

      <div className="flex shrink-0 items-center gap-3 border-b border-hairline px-3 py-3">
        <Button
          onClick={() => reset(keys)}
          disabled={!changed}
          data-testid="settings-reset"
          title={
            changed
              ? undefined
              : "Everything on this sheet is already at its default."
          }
        >
          Restore defaults
        </Button>
        <span className="font-body text-xs text-gauge">
          {changed
            ? "Puts every preference on this sheet back to how it shipped."
            : "Every preference is as it shipped."}
        </span>
      </div>

      <RuledRemainder />
    </section>
  );
}

/** A titled block of settings — the sheet's one structural division. */
export function SettingsGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="shrink-0 border-b border-hairline">
      <h3 className="border-b border-hairline bg-carbide px-3 py-1.5 font-display text-2xs uppercase tracking-[0.16em] text-gauge">
        {title}
      </h3>
      {children}
    </div>
  );
}

/**
 * One ruled line of the sheet: the control (a labeled title-block cell) and,
 * beside it, what changing it does. The note is the row's reason for existing —
 * a preference nobody can predict the effect of is a switch in the dark.
 */
export function SettingRow({
  control,
  note,
}: {
  control: ReactNode;
  note: string;
}) {
  return (
    <div className="flex flex-col gap-2 border-b border-hairline/60 px-3 py-3 last:border-b-0 sm:flex-row sm:items-start sm:gap-5">
      <div className="w-full shrink-0 sm:w-[17rem]">{control}</div>
      <p className="max-w-prose font-body text-xs text-gauge sm:pt-5">{note}</p>
    </div>
  );
}

/**
 * The sheet's unfilled lines, ruled at the row rhythm and running to the bottom
 * of the frame — the register's device, for the same reason: a sheet that stops
 * halfway down reads as a card on a web page. Ground, not a control.
 */
function RuledRemainder() {
  return (
    <div
      className="relative grow overflow-hidden"
      aria-hidden="true"
      data-testid="settings-ruled-remainder"
    >
      <div className="absolute inset-x-0 top-0">
        {Array.from({ length: 16 }, (_, index) => (
          <div key={index} className="h-10 border-b border-hairline/40" />
        ))}
      </div>
    </div>
  );
}
