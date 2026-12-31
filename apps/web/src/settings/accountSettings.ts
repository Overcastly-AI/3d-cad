/**
 * Keeps the settings store and the account the same: loaded at sign-in and
 * when the window comes back, saved as they are changed.
 *
 * Settings used to live in the browser. The first browser that finds the
 * account without any gives it its own; the server refuses that once anything
 * was chosen, so a browser that was not opened since never replaces them.
 */
import { useEffect } from "react";

import {
  adoptUserSettings,
  fetchUserSettings,
  updateUserSettings,
  type UserSettingsUpdate,
} from "../api/userSettings";
import type { SessionStorageLike } from "../auth/session";
import { defaultStorage } from "../auth/storage";
import {
  type createPreferencesStore,
  LEGACY_PREFERENCES_KEY,
  parseLegacyPreferences,
  type UnsavedChanges,
  usePreferencesStore,
} from "./preferences";

const API = {
  fetch: () => fetchUserSettings(),
  update: (body: UserSettingsUpdate) => updateUserSettings(body),
  adopt: (body: UserSettingsUpdate) => adoptUserSettings(body),
};

export function createAccountSync(
  store: ReturnType<typeof createPreferencesStore>,
  storage: SessionStorageLike,
  api: typeof API = API,
) {
  /** Whose settings were loaded since the last failure. */
  let loaded: string | null = null;
  let running: Promise<void> | null = null;
  let again = false;

  const load = async () => {
    let answer = await api.fetch();
    let legacy: string | null = null;
    try {
      legacy = storage.getItem(LEGACY_PREFERENCES_KEY);
    } catch {
      // No storage, so nothing to move.
    }
    if (legacy !== null) {
      const chosen = parseLegacyPreferences(legacy);
      if (!answer.stored && Object.keys(chosen).length > 0) {
        answer = await api.adopt(chosen);
      }
      // On the account now, or the account had its own.
      storage.removeItem(LEGACY_PREFERENCES_KEY);
    }
    return answer.settings;
  };

  const round = async (owner: string) => {
    const mine = () => store.getState().owner === owner;
    if (loaded !== owner) {
      const settings = await load();
      if (!mine()) return;
      loaded = owner;
      // A change made over a value that is no longer there gives way.
      const kept = Object.entries(store.getState().unsaved).filter(
        ([key, { value, was }]) => {
          const now = settings[key as keyof typeof settings];
          return now === was && now !== value;
        },
      );
      store.getState().received(settings, Object.fromEntries(kept));
    }
    const sent: UnsavedChanges = store.getState().unsaved;
    const entries = Object.entries(sent);
    if (entries.length === 0) return;
    const { settings } = await api.update(
      Object.fromEntries(entries.map(([key, { value }]) => [key, value])),
    );
    if (!mine()) return;
    const left = Object.entries(store.getState().unsaved).flatMap(
      ([key, change]) => {
        const saved = sent[key as keyof UnsavedChanges]?.value;
        if (saved === undefined) return [[key, change]];
        return saved === change.value
          ? []
          : [[key, { value: change.value, was: saved }]];
      },
    );
    store.getState().received(settings, Object.fromEntries(left));
    if (left.length > 0) again = true;
  };

  /** Load what is not loaded, then save what is not saved. One at a time. */
  const sync = (): Promise<void> => {
    if (running !== null) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        const { owner } = store.getState();
        if (owner === null) return;
        try {
          await round(owner);
        } catch (failure) {
          loaded = null;
          if (
            store.getState().owner === owner &&
            Object.keys(store.getState().unsaved).length > 0
          ) {
            const why =
              failure instanceof TypeError
                ? ""
                : ` ${(failure as Error).message}`;
            store
              .getState()
              .failed(
                `This change is not on your account yet. It is kept in this browser and tried again later.${why}`,
              );
          }
        }
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  };

  /** Load them again: another window may have changed them. */
  const refresh = (): Promise<void> => {
    loaded = null;
    return sync();
  };
  return { sync, refresh };
}

const account = createAccountSync(usePreferencesStore, defaultStorage());

/** Mounted while signed in. */
export function useAccountSettings(): void {
  const owner = usePreferencesStore((state) => state.owner);
  useEffect(() => {
    if (owner === null) return;
    void account.refresh();
    const stop = usePreferencesStore.subscribe((state, before) => {
      if (state.unsaved !== before.unsaved) void account.sync();
    });
    const onVisible = () => {
      if (document.visibilityState === "visible") void account.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [owner]);
}
