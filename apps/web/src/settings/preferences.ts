/**
 * YOUR SETTINGS: what belongs to the person at the keyboard rather than to a
 * document. They are kept on the account, so they follow you to another
 * computer; a DOCUMENT setting (`lib/documentSettings.ts`) is saved with the
 * file, for everyone who opens it.
 *
 * This store is what every surface reads. `accountSettings.ts` keeps it and
 * the account the same. A copy in this browser, one per account, spares a flash
 * of the defaults at the next start and holds a change until the account has it.
 *
 * A setting is only real if something reads it: one that nothing honors yet
 * has no row on the settings page.
 */
import {
  FRACTION_DENOMINATORS,
  LENGTH_UNITS,
  SIGNIFICANT_DIGITS,
} from "@loft/design";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";

import type { UserSettings } from "../api/userSettings";
import { type SessionStorageLike, useSessionStore } from "../auth/session";
import { defaultStorage } from "../auth/storage";

export type Preferences = Readonly<UserSettings>;

/**
 * The copy of an account's settings in this browser. Each account has its own:
 * a change waiting to be saved outlives someone else signing in here.
 */
export const settingsCacheKey = (owner: string) => `loft.settings.v2:${owner}`;
/** Where they were kept before they moved to the account. */
export const LEGACY_PREFERENCES_KEY = "loft.preferences.v1";

/**
 * How hard the pointer pushes the camera. Three named steps rather than a raw
 * multiplier: the useful range is small, and nobody can aim at 1.15.
 */
export type NavSensitivity = Preferences["orbit_speed"];

/** The multiplier each step hands the orbit rig. `standard` is three's own default. */
export const SENSITIVITY_FACTOR: Readonly<Record<NavSensitivity, number>> = {
  slow: 0.5,
  standard: 1,
  fast: 2,
};

/**
 * How the viewport draws bodies: as what they are made of, or plain shaded.
 * `auto` lets the graphics card decide (`viewport/looks/displayStyle.ts`).
 */
export type DisplayStylePreference = Preferences["display_style"];

export const DEFAULT_PREFERENCES: Preferences = {
  new_document_unit: "mm",
  new_document_size_display: "decimals",
  new_document_decimal_places: "auto",
  new_document_fraction_denominator: 16,
  new_document_significant_digits: 4,
  invert_zoom: false,
  orbit_speed: "standard",
  pan_speed: "standard",
  zoom_speed: "standard",
  projection: "perspective",
  display_style: "auto",
  group_components: true,
  show_timeline: true,
  show_step_shape: true,
};

export const PREFERENCE_KEYS = Object.keys(
  DEFAULT_PREFERENCES,
) as (keyof Preferences)[];

const oneOf =
  (...values: readonly unknown[]) =>
  (value: unknown) =>
    values.includes(value);
const SPEED = oneOf(...Object.keys(SENSITIVITY_FACTOR));
const SWITCH = oneOf(true, false);

const VALID: Readonly<Record<keyof Preferences, (value: unknown) => boolean>> =
  {
    new_document_unit: oneOf(...LENGTH_UNITS),
    new_document_size_display: oneOf(
      "decimals",
      "fractions",
      "feet_fractions",
      "significant",
    ),
    new_document_decimal_places: oneOf("auto", 0, 1, 2, 3, 4, 5, 6, 7, 8),
    new_document_fraction_denominator: oneOf(...FRACTION_DENOMINATORS),
    new_document_significant_digits: oneOf(...SIGNIFICANT_DIGITS),
    invert_zoom: SWITCH,
    orbit_speed: SPEED,
    pan_speed: SPEED,
    zoom_speed: SPEED,
    projection: oneOf("perspective", "orthographic"),
    display_style: oneOf("auto", "realistic", "shaded"),
    group_components: SWITCH,
    show_timeline: SWITCH,
    show_step_shape: SWITCH,
  };

/** What each setting was called in {@link LEGACY_PREFERENCES_KEY}. */
const LEGACY_NAMES: Partial<Record<keyof Preferences, string>> = {
  new_document_unit: "newDocumentUnit",
  invert_zoom: "invertZoom",
  orbit_speed: "orbitSensitivity",
  pan_speed: "panSensitivity",
  zoom_speed: "zoomSensitivity",
  display_style: "displayStyle",
};

const objectOf = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};

function parseObject(raw: string | null): Record<string, unknown> {
  try {
    return objectOf(JSON.parse(raw ?? "null"));
  } catch {
    return {};
  }
}

/** The settings in `from` that are ones; another build may have written it. */
function valid(
  from: Record<string, unknown>,
  nameOf: (key: keyof Preferences) => string | undefined = (key) => key,
): Partial<Preferences> {
  return Object.fromEntries(
    PREFERENCE_KEYS.flatMap((key) => {
      const name = nameOf(key);
      const value = name === undefined ? undefined : from[name];
      return VALID[key](value) ? [[key, value]] : [];
    }),
  );
}

/** What was chosen in this browser before settings moved to the account. */
export function parseLegacyPreferences(
  raw: string | null,
): Partial<Preferences> {
  const stored = valid(parseObject(raw), (key) => LEGACY_NAMES[key]);
  // The whole set was written at the first change, so a default is no choice.
  return Object.fromEntries(
    Object.entries(stored).filter(
      ([key, value]) => value !== DEFAULT_PREFERENCES[key as keyof Preferences],
    ),
  );
}

/**
 * The three numbers the orbit rig actually takes — the ONE place a preference
 * becomes a control parameter.
 *
 * The zoom sign is the whole inversion mechanism and is worth stating: the rig
 * scales the orbit radius by `0.95 ** zoomSpeed` per notch, so a NEGATIVE speed
 * makes each notch scale by the reciprocal — the same magnitude, the opposite
 * direction — and pinch-dolly (which shares the exponent) inverts with it. No
 * event interception, no second code path for inverted users.
 */
export interface NavigationControls {
  readonly rotateSpeed: number;
  readonly panSpeed: number;
  readonly zoomSpeed: number;
}

export function navigationControls(prefs: Preferences): NavigationControls {
  const zoom = SENSITIVITY_FACTOR[prefs.zoom_speed];
  return {
    rotateSpeed: SENSITIVITY_FACTOR[prefs.orbit_speed],
    panSpeed: SENSITIVITY_FACTOR[prefs.pan_speed],
    zoomSpeed: prefs.invert_zoom ? -zoom : zoom,
  };
}

/** A change the account does not have yet, and what it was made over: it is
 * saved only where the account still has that. */
export interface Unsaved {
  readonly value: unknown;
  readonly was: unknown;
}
export type UnsavedChanges = Partial<Record<keyof Preferences, Unsaved>>;

interface Known {
  /** Whose settings these are; null while signed out. */
  owner: string | null;
  /** The account's settings, as last heard. */
  account: Preferences;
  unsaved: UnsavedChanges;
}

export interface PreferencesState extends Preferences, Known {
  /** Why the last change is not on the account. */
  error: string | null;
  /** Change one setting. It applies at once and is saved by `accountSettings`. */
  set: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
  /** Back to the shipped defaults: these, or all of them. */
  reset: (keys?: readonly (keyof Preferences)[]) => void;
  /** Show the settings of another user, as far as this browser knows them. */
  open: (owner: string | null) => void;
  /** What the account has now. A change it does not have yet stays on top. */
  received: (settings: Preferences, unsaved: UnsavedChanges) => void;
  failed: (error: string) => void;
}

/** The settings without the actions. */
export function preferencesOf(state: Preferences): Preferences {
  return Object.fromEntries(
    PREFERENCE_KEYS.map((key) => [key, state[key]]),
  ) as unknown as Preferences;
}

const valuesOf = (unsaved: UnsavedChanges): Partial<Preferences> =>
  Object.fromEntries(
    Object.entries(unsaved).map(([key, change]) => [key, change.value]),
  );

function unsavedIn(from: Record<string, unknown>): UnsavedChanges {
  return Object.fromEntries(
    PREFERENCE_KEYS.flatMap((key) => {
      const { value, was } = objectOf(from[key]);
      return VALID[key](value) && VALID[key](was)
        ? [[key, { value, was }]]
        : [];
    }),
  );
}

/** Build a store over *storage* (tests inject a fake). */
export function createPreferencesStore(
  storage: SessionStorageLike,
  owner: string | null = null,
) {
  const read = (key: string): string | null => {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  };
  const write = ({ owner, account, unsaved }: Known) => {
    if (owner === null) return;
    try {
      storage.setItem(
        settingsCacheKey(owner),
        JSON.stringify({ settings: account, unsaved }),
      );
    } catch {
      // Quota or private mode: the change still applies and is sent.
    }
  };
  const known = (who: string | null) => {
    const copy = who === null ? null : read(settingsCacheKey(who));
    const mine = copy !== null;
    const cached = parseObject(copy);
    const account: Preferences = {
      ...DEFAULT_PREFERENCES,
      ...(mine
        ? valid(objectOf(cached["settings"]))
        : parseLegacyPreferences(read(LEGACY_PREFERENCES_KEY))),
    };
    const unsaved = mine ? unsavedIn(objectOf(cached["unsaved"])) : {};
    return {
      ...account,
      ...valuesOf(unsaved),
      account,
      owner: who,
      unsaved,
      error: null,
    };
  };
  return create<PreferencesState>()((set, get) => {
    const change = (next: Partial<Preferences>) => {
      const state = get();
      const unsaved: Record<string, Unsaved> = { ...state.unsaved };
      for (const [key, value] of Object.entries(next)) {
        const now = state[key as keyof Preferences];
        if (value === now) continue;
        unsaved[key] = { value, was: unsaved[key]?.was ?? now };
      }
      set({ ...next, unsaved });
      write(get());
    };
    return {
      ...known(owner),
      set: (key, value) => change({ [key]: value }),
      reset: (keys = PREFERENCE_KEYS) =>
        change(
          Object.fromEntries(
            keys.map((key) => [key, DEFAULT_PREFERENCES[key]]),
          ) as Partial<Preferences>,
        ),
      open: (who) => {
        if (who !== get().owner) set(known(who));
      },
      received: (settings, unsaved) => {
        set({
          ...settings,
          ...valuesOf(unsaved),
          account: settings,
          unsaved,
          error: null,
        });
        write(get());
      },
      failed: (error) => set({ error }),
    };
  });
}

/** THE settings of the signed-in user. */
export const usePreferencesStore = createPreferencesStore(
  defaultStorage(),
  useSessionStore.getState().user?.id ?? null,
);
useSessionStore.subscribe((session) =>
  usePreferencesStore.getState().open(session.user?.id ?? null),
);

/**
 * Every setting, re-rendering only when one of them changes. The projection
 * allocates a new object, so a bare `usePreferencesStore(preferencesOf)` would
 * render forever.
 */
export function usePreferences(): Preferences {
  return usePreferencesStore(useShallow(preferencesOf));
}
