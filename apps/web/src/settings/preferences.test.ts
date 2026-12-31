/**
 * Your settings: what this browser knows before the account answers, the move
 * to the account, and the three numbers the orbit rig takes, where the SIGN of
 * the zoom speed is the inverted scroll.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { UserSettings, UserSettingsUpdate } from "../api/userSettings";
import type { SessionStorageLike } from "../auth/session";
import { createAccountSync } from "./accountSettings";
import {
  createPreferencesStore,
  DEFAULT_PREFERENCES,
  LEGACY_PREFERENCES_KEY,
  navigationControls,
  parseLegacyPreferences,
  preferencesOf,
  SENSITIVITY_FACTOR,
  settingsCacheKey,
} from "./preferences";

const OLD = JSON.stringify({
  newDocumentUnit: "in",
  invertZoom: false,
  orbitSensitivity: "fast",
  displayStyle: "shaded",
});

function fakeStorage(data: Record<string, string> = {}): SessionStorageLike & {
  data: Record<string, string>;
} {
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

/** The account, as the server keeps it. */
let chosen: Partial<UserSettings> | null;
let offline: boolean;
const answer = () => {
  if (offline) throw new TypeError("Failed to fetch");
  return {
    settings: { ...DEFAULT_PREFERENCES, ...chosen },
    stored: chosen !== null,
  };
};
const change = (body: UserSettingsUpdate) => {
  chosen = { ...chosen, ...(body as Partial<UserSettings>) };
};
const update = vi.fn((body: UserSettingsUpdate) => {
  if (!offline) change(body);
  return Promise.resolve().then(answer);
});
const adopt = vi.fn((body: UserSettingsUpdate) => {
  if (!offline && chosen === null) change(body);
  return Promise.resolve().then(answer);
});
const api = { fetch: () => Promise.resolve().then(answer), update, adopt };

beforeEach(() => {
  chosen = null;
  offline = false;
  vi.clearAllMocks();
});

/** A browser with the app open in it. */
function browser(data: Record<string, string> = {}, owner = "ann") {
  const storage = fakeStorage(data);
  const store = createPreferencesStore(storage, owner);
  const { sync, refresh } = createAccountSync(store, storage, api);
  const now = () => preferencesOf(store.getState());
  return { storage, store, sync, refresh, now, set: store.getState().set };
}

describe("what an older version kept in the browser", () => {
  it("is read field by field, and a default is no choice", () => {
    expect(parseLegacyPreferences(OLD)).toEqual({
      new_document_unit: "in",
      orbit_speed: "fast",
      display_style: "shaded",
    });
    for (const junk of [null, "{not json", "[]", "null"]) {
      expect(parseLegacyPreferences(junk)).toEqual({});
    }
    expect(
      parseLegacyPreferences(
        '{"newDocumentUnit":"furlong","invertZoom":true,"later":1}',
      ),
    ).toEqual({ invert_zoom: true });
  });

  it("moves to the account once", async () => {
    const first = browser({ [LEGACY_PREFERENCES_KEY]: OLD });
    // In force before the account answers.
    expect(first.now().new_document_unit).toBe("in");
    await first.refresh();
    expect(chosen).toEqual(parseLegacyPreferences(OLD));
    expect(first.now().orbit_speed).toBe("fast");
    expect(first.storage.data[LEGACY_PREFERENCES_KEY]).toBeUndefined();
    await first.refresh();
    expect(adopt).toHaveBeenCalledTimes(1);
  });

  it("never replaces the account's from a browser opened later", async () => {
    chosen = { new_document_unit: "cm" };
    const late = browser({ [LEGACY_PREFERENCES_KEY]: OLD });
    await late.refresh();
    expect(chosen).toEqual({ new_document_unit: "cm" });
    expect(late.now()).toEqual({
      ...DEFAULT_PREFERENCES,
      new_document_unit: "cm",
    });
  });

  it("stays until it has moved, under a change made meanwhile", async () => {
    offline = true;
    const { storage, set, sync, refresh, now } = browser({
      [LEGACY_PREFERENCES_KEY]: OLD,
    });
    await refresh();
    set("invert_zoom", true);
    await sync();
    expect(storage.data[LEGACY_PREFERENCES_KEY]).toBe(OLD);
    offline = false;
    await sync();
    expect(chosen).toEqual({
      ...parseLegacyPreferences(OLD),
      invert_zoom: true,
    });
    expect(now()).toEqual({ ...DEFAULT_PREFERENCES, ...chosen });
  });
});

describe("settings on the account", () => {
  it("saves only what was changed", async () => {
    const one = browser();
    const two = browser();
    await Promise.all([one.refresh(), two.refresh()]);
    one.set("new_document_unit", "in");
    await one.sync();
    two.set("pan_speed", "slow");
    await two.sync();
    expect(chosen).toEqual({ new_document_unit: "in", pan_speed: "slow" });
    expect(two.now().new_document_unit).toBe("in");
  });

  it("saves the last of several quick changes", async () => {
    const { set, sync, refresh, now, store } = browser();
    await refresh();
    set("zoom_speed", "slow");
    const first = sync();
    set("zoom_speed", "fast");
    void sync();
    await first;
    expect(chosen).toEqual({ zoom_speed: "fast" });
    expect(now().zoom_speed).toBe("fast");
    expect(store.getState().unsaved).toEqual({});
  });

  it("keeps a change it could not save, says so, and saves it later", async () => {
    const { set, sync, refresh, store, storage } = browser();
    await refresh();
    offline = true;
    set("invert_zoom", true);
    await sync();
    expect(store.getState().error).toMatch(/not on your account yet/);
    // The page is closed and opened again.
    offline = false;
    const again = browser(storage.data);
    expect(again.now().invert_zoom).toBe(true);
    await again.refresh();
    expect(chosen).toEqual({ invert_zoom: true });
    expect(again.store.getState().error).toBeNull();
  });

  it("keeps it while another account uses this browser", async () => {
    const { set, sync, refresh, store, now } = browser();
    await refresh();
    offline = true;
    set("invert_zoom", true);
    await sync();
    store.getState().open(null);
    // Ben signs in, on an account with settings of its own.
    offline = false;
    chosen = { projection: "orthographic" };
    store.getState().open("ben");
    await refresh();
    expect(chosen).toEqual({ projection: "orthographic" });
    expect(now().invert_zoom).toBe(false);
    // Ann is back.
    chosen = null;
    store.getState().open("ann");
    expect(now().invert_zoom).toBe(true);
    await refresh();
    expect(chosen).toEqual({ invert_zoom: true });
  });

  it("drops that change when the setting was changed elsewhere since", async () => {
    const { set, sync, refresh, now } = browser();
    await refresh();
    offline = true;
    set("new_document_unit", "in");
    await sync();
    offline = false;
    chosen = { new_document_unit: "cm" };
    await refresh();
    expect(chosen).toEqual({ new_document_unit: "cm" });
    expect(now().new_document_unit).toBe("cm");
    // Sent once, while offline.
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("starts from this browser's copy, for its owner only", async () => {
    chosen = { projection: "orthographic" };
    const mine = browser();
    await mine.refresh();
    const { data } = mine.storage;
    expect(browser(data).now().projection).toBe("orthographic");
    expect(browser(data, "ben").now()).toEqual(DEFAULT_PREFERENCES);
    mine.store.getState().open("ben");
    expect(mine.now()).toEqual(DEFAULT_PREFERENCES);
  });

  it("ignores junk in that copy", () => {
    const settings = { projection: "fisheye", invert_zoom: true };
    const copy = JSON.stringify({ settings, unsaved: 3 });
    expect(browser({ [settingsCacheKey("ann")]: copy }).now()).toEqual({
      ...DEFAULT_PREFERENCES,
      invert_zoom: true,
    });
  });

  it("does not take an answer meant for the user before", async () => {
    chosen = { invert_zoom: true };
    const { refresh, store, now } = browser();
    const asked = refresh();
    store.getState().open("ben");
    chosen = null;
    await asked;
    expect(now().invert_zoom).toBe(false);
  });

  it("goes back to the defaults, and works where nothing can be stored", async () => {
    const storage: SessionStorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => undefined,
    };
    const store = createPreferencesStore(storage, "ann");
    const { sync } = createAccountSync(store, storage, api);
    store.getState().set("invert_zoom", true);
    await sync();
    store.getState().reset();
    await sync();
    expect(chosen).toEqual({ invert_zoom: false });
  });
});

describe("navigationControls", () => {
  it("hands the rig three ones at the shipped defaults", () => {
    expect(navigationControls(DEFAULT_PREFERENCES)).toEqual({
      rotateSpeed: 1,
      panSpeed: 1,
      zoomSpeed: 1,
    });
  });

  it("inverts the SIGN of the zoom speed and nothing else", () => {
    const inverted = navigationControls({
      ...DEFAULT_PREFERENCES,
      invert_zoom: true,
    });
    expect(inverted.zoomSpeed).toBe(-1);
    expect(inverted.rotateSpeed).toBe(1);
    expect(inverted.panSpeed).toBe(1);
  });

  it("keeps the inversion at every sensitivity, magnitude intact", () => {
    for (const step of ["slow", "standard", "fast"] as const) {
      const base = { ...DEFAULT_PREFERENCES, zoom_speed: step };
      expect(navigationControls(base).zoomSpeed).toBe(SENSITIVITY_FACTOR[step]);
      expect(navigationControls({ ...base, invert_zoom: true }).zoomSpeed).toBe(
        -SENSITIVITY_FACTOR[step],
      );
    }
  });

  it("routes each sensitivity to its own axis", () => {
    const controls = navigationControls({
      ...DEFAULT_PREFERENCES,
      orbit_speed: "slow",
      pan_speed: "fast",
      zoom_speed: "standard",
    });
    expect(controls).toEqual({ rotateSpeed: 0.5, panSpeed: 2, zoomSpeed: 1 });
  });
});
